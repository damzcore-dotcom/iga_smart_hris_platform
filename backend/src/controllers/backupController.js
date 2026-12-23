const fs = require('fs');
const path = require('path');
const prisma = require('../prismaClient');
const { recordAuditLog } = require('./auditLogController');

const { handleControllerError } = require('../middleware/validate');
const backupService = require('../utils/backupService');
const { getJakartaTodayString } = require('../utils/timezoneHelper');
const { initializeFaceCache } = require('../utils/faceCache');
// Daftar model (terurut dependensi) dipusatkan di backupService agar export, restore, dan jadwal konsisten.
const { models } = backupService;

// Peta tipe kolom & relasi Foreign Key per model (dari skema Prisma) untuk konversi tipe & validasi FK saat restore.
const { Prisma } = require('@prisma/client');
const modelFieldTypes = {};
const modelRelations = {};
try {
  for (const m of Prisma.dmmf.datamodel.models) {
    const delegate = m.name.charAt(0).toLowerCase() + m.name.slice(1);
    modelFieldTypes[delegate] = Object.fromEntries(
      m.fields.filter(f => f.kind === 'scalar' || f.kind === 'enum').map(f => [f.name, f.type])
    );
    modelRelations[delegate] = m.fields
      .filter(f => f.kind === 'object' && f.relationFromFields && f.relationFromFields.length === 1)
      .map(f => ({
        fkField: f.relationFromFields[0],
        targetModel: f.type.charAt(0).toLowerCase() + f.type.slice(1),
        isRequired: f.isRequired,
      }));
  }
} catch (_) { /* fallback ke heuristik lama */ }
const getFieldTypes = (model) => modelFieldTypes[model] || null;
const getRelations = (model) => modelRelations[model] || [];

/**
 * Eksekusi inti restore database dari objek backup JSON.
 * Mencakup penghapusan terurut, sanitasi kolom/FK yatim, batch insert, reset sequence PG, & refresh face cache.
 */
async function executeRestore(backup) {
  if (!backup || !backup.data || typeof backup.data !== 'object') {
    const err = new Error('Format file backup tidak valid.');
    err.statusCode = 400;
    throw err;
  }

  const skippedColumns = {};
  const skippedOrphans = {};
  const nulledOptionalFks = {};

  // Wrap everything in a transaction with extended timeouts for safety
  await prisma.$transaction(async (tx) => {
    // 1. Delete all existing data in REVERSE order of dependencies
    const modelsToDelete = [...models].reverse();
    console.log('Clearing database tables...');
    for (const model of modelsToDelete) {
      if (tx[model]) {
        await tx[model].deleteMany();
      }
    }

    // Lacak himpunan ID yang berhasil dipulihkan per model induk untuk mencegah error Foreign Key yatim
    const restoredIds = {};

    // 2. Restore data in original topological order
    for (const model of models) {
      restoredIds[model] = new Set();
      const records = backup.data[model];
      if (records && Array.isArray(records) && records.length > 0) {
        console.log(`Restoring ${records.length} records for model: ${model}`);
        const fieldTypes = getFieldTypes(model);
        const relations = getRelations(model);

        const processedRecords = [];
        for (const r of records) {
          const newRec = { ...r };

          // Remove legacy fields that might exist in old backups
          if (model === 'user' && 'managedDeptId' in newRec) {
            delete newRec.managedDeptId;
          }

          // Buang kolom yang tidak ada di skema server (backup dari versi lebih baru/lama) agar restore tidak gagal
          if (fieldTypes) {
            for (const key of Object.keys(newRec)) {
              if (!(key in fieldTypes)) {
                skippedColumns[model] = skippedColumns[model] || new Set();
                skippedColumns[model].add(key);
                delete newRec[key];
              }
            }
          }

          // Convert ISO strings back to Date objects, Buffer objects back to Buffers, and null Json to Prisma.DbNull
          Object.keys(newRec).forEach(key => {
            const val = newRec[key];
            if (fieldTypes) {
              const t = fieldTypes[key];
              if (t === 'DateTime') {
                if (typeof val === 'string') {
                  const d = new Date(val);
                  if (!isNaN(d.getTime())) newRec[key] = d;
                }
              } else if (t === 'Bytes') {
                if (val && typeof val === 'object') {
                  if (val.type === 'Buffer' && Array.isArray(val.data)) newRec[key] = Buffer.from(val.data);
                  else if (Array.isArray(val)) newRec[key] = Buffer.from(val);
                  else newRec[key] = Buffer.from(Object.values(val));
                } else if (typeof val === 'string') {
                  newRec[key] = Buffer.from(val, 'base64');
                }
              } else if (t === 'Json') {
                if (val === null) {
                  newRec[key] = Prisma.DbNull;
                }
              }
              return;
            }
            if (val && typeof val === 'object') {
              if (val.type === 'Buffer' && Array.isArray(val.data)) {
                newRec[key] = Buffer.from(val.data);
              } else if (Array.isArray(val)) {
                if (key === 'templateData' || (val.length > 0 && typeof val[0] === 'number')) {
                  newRec[key] = Buffer.from(val);
                }
              } else {
                const keys = Object.keys(val);
                const isNum = keys.length > 0 && keys.every(k => !isNaN(k));
                if (isNum || key === 'templateData') {
                  newRec[key] = Buffer.from(Object.values(val));
                }
              }
            } else if (val && typeof val === 'string' && key === 'templateData') {
              newRec[key] = Buffer.from(val, 'base64');
            } else if (val && typeof val === 'string') {
              const lowerKey = key.toLowerCase();
              if (lowerKey.includes('date') || lowerKey.endsWith('at') || lowerKey.includes('check') || lowerKey.endsWith('end')) {
                const d = new Date(val);
                if (!isNaN(d.getTime())) {
                  newRec[key] = d;
                }
              }
            }
          });

          // Validasi Foreign Key terhadap ID induk yang sudah dipulihkan
          let skipOrphan = false;
          for (const rel of relations) {
            const fkVal = newRec[rel.fkField];
            if (fkVal !== null && fkVal !== undefined && restoredIds[rel.targetModel]) {
              if (!restoredIds[rel.targetModel].has(fkVal)) {
                if (rel.isRequired) {
                  skipOrphan = true;
                  skippedOrphans[model] = (skippedOrphans[model] || 0) + 1;
                  break;
                } else {
                  newRec[rel.fkField] = null;
                  nulledOptionalFks[`${model}.${rel.fkField}`] = (nulledOptionalFks[`${model}.${rel.fkField}`] || 0) + 1;
                }
              }
            }
          }
          if (skipOrphan) continue;

          processedRecords.push(newRec);
          if (newRec.id !== undefined && newRec.id !== null) {
            restoredIds[model].add(newRec.id);
          }
        }

        if (processedRecords.length > 0) {
          try {
            // Write records in batches of 1000 to prevent parameter limit issues in PostgreSQL
            const BATCH_SIZE = 1000;
            for (let i = 0; i < processedRecords.length; i += BATCH_SIZE) {
              const batch = processedRecords.slice(i, i + BATCH_SIZE);
              await tx[model].createMany({ data: batch, skipDuplicates: true });
            }
          } catch (createErr) {
            console.error(`Error creating records in ${model}:`, createErr.message);
            throw new Error(`Failed to restore ${model}: ${createErr.message}`);
          }
        }
      }
    }
  }, {
    maxWait: 60000, // 60 seconds to acquire transaction
    timeout: 900000 // 15 minutes timeout for large restores
  });

  Object.entries(skippedColumns).forEach(([m, s]) => console.warn(`[Restore] Kolom diabaikan di ${m} (tidak ada di skema server): ${[...s].join(', ')}`));
  Object.entries(skippedOrphans).forEach(([m, c]) => console.warn(`[Restore] ${c} baris yatim diabaikan di ${m} (ID induk tidak ditemukan)`));
  Object.entries(nulledOptionalFks).forEach(([k, c]) => console.warn(`[Restore] ${c} FK opsional di-set NULL pada ${k} (ID induk tidak ditemukan)`));

  // 3. Reset PostgreSQL sequences to avoid ID collision (run OUTSIDE transaction to prevent transaction poisoning)
  const isPg = process.env.DATABASE_URL?.startsWith('postgres') || process.env.DATABASE_URL?.startsWith('postgresql');
  if (isPg) {
    console.log('Resetting PostgreSQL sequences outside transaction...');
    const tablesWithSequences = models.filter(m => m !== 'camera');
    const getPascalCase = (name) => name.charAt(0).toUpperCase() + name.slice(1);

    for (const model of tablesWithSequences) {
      const tableName = getPascalCase(model);
      try {
        await prisma.$executeRawUnsafe(`
          DO $$
          DECLARE
              seq_name text;
          BEGIN
              seq_name := pg_get_serial_sequence('"${tableName}"', 'id');
              IF seq_name IS NOT NULL THEN
                  EXECUTE format('SELECT setval(%L, coalesce((SELECT max(id) FROM "${tableName}"), 0) + 1, false)', seq_name);
              END IF;
          END $$;
        `);
      } catch (seqErr) {
        console.warn(`Could not reset sequence for table ${tableName}:`, seqErr.message);
      }
    }
  }

  // 4. Refresh Web Face Verification Cache in RAM so restored employees are immediately active
  try {
    await initializeFaceCache();
  } catch (faceErr) {
    console.warn('[Restore] Could not refresh face cache:', faceErr.message);
  }
}

/**
 * GET /api/backup/export
 * Export all database data to JSON
 */
const exportData = async (req, res) => {
  try {
    // Block in demo mode
    if (process.env.DEMO_MODE === 'true') {
      return res.status(403).json({
        success: false,
        message: '⚠️ Fitur Backup tidak tersedia di versi Demo. Hubungi 082124130065 untuk lisensi penuh.',
        code: 'DEMO_RESTRICTED'
      });
    }
    const backup = await backupService.createBackupObject();

    // Record Audit Log
    if (req.user) {
      await recordAuditLog({
        userId: req.user.id,
        username: req.user.username,
        role: req.user.role,
        action: 'EXPORT',
        entity: 'Database',
        details: `Database backup exported with ${models.length} tables`
      });
    }

    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename=backup_${getJakartaTodayString()}.json`);
    res.send(JSON.stringify(backup, null, 2));
  } catch (err) {
    handleControllerError(res, err, 'backupController');
  }
};

/**
 * POST /api/backup/restore
 * Restore database from JSON body
 */
const restoreData = async (req, res) => {
  try {
    // Block in demo mode
    if (process.env.DEMO_MODE === 'true') {
      return res.status(403).json({
        success: false,
        message: '⚠️ Fitur Restore tidak tersedia di versi Demo. Hubungi 082124130065 untuk lisensi penuh.',
        code: 'DEMO_RESTRICTED'
      });
    }
    const { backup } = req.body;

    if (!backup || !backup.data) {
      return res.status(400).json({ success: false, message: 'Invalid backup file' });
    }

    await executeRestore(backup);

    // Record Audit Log
    if (req.user) {
      await recordAuditLog({
        userId: req.user.id,
        username: req.user.username,
        role: req.user.role,
        action: 'RESTORE',
        entity: 'Database',
        details: 'Database successfully restored from backup file'
      });
    }

    res.json({ success: true, message: 'Database restored successfully' });
  } catch (err) {
    console.error('Restore Error:', err);
    handleControllerError(res, err, 'backupController');
  }
};

/**
 * POST /api/backup/files/:name/restore
 * Restore database directly from a backup file saved on the server
 */
const restoreFromServerFile = async (req, res) => {
  try {
    if (process.env.DEMO_MODE === 'true') {
      return res.status(403).json({
        success: false,
        message: '⚠️ Fitur Restore tidak tersedia di versi Demo. Hubungi 082124130065 untuk lisensi penuh.',
        code: 'DEMO_RESTRICTED'
      });
    }
    const dir = await backupService.getBackupDir();
    const full = backupService.resolveBackupFile(dir, req.params.name);
    if (!full) {
      return res.status(404).json({ success: false, message: 'File backup tidak ditemukan di server.' });
    }

    const raw = fs.readFileSync(full, 'utf8');
    const backup = JSON.parse(raw);

    await executeRestore(backup);

    if (req.user) {
      await recordAuditLog({
        userId: req.user.id,
        username: req.user.username,
        role: req.user.role,
        action: 'RESTORE',
        entity: 'Database',
        details: `Restore database dari file server: ${path.basename(full)}`
      });
    }

    res.json({ success: true, message: `Database berhasil dipulihkan dari ${path.basename(full)}.` });
  } catch (err) {
    console.error('Restore Server File Error:', err);
    handleControllerError(res, err, 'backupController.restoreFromServerFile');
  }
};

/**
 * GET /api/backup/schedule
 * Konfigurasi jadwal + lokasi + daftar file backup di server
 */
const getSchedule = async (req, res) => {
  try {
    const config = await backupService.getBackupConfig();
    const location = await backupService.getBackupDir();
    const files = backupService.listBackupFiles(location);
    res.json({
      success: true,
      data: { config, location, files }
    });
  } catch (err) {
    handleControllerError(res, err, 'backupController.getSchedule');
  }
};

/**
 * PUT /api/backup/schedule
 * Simpan konfigurasi jadwal backup otomatis
 */
const updateSchedule = async (req, res) => {
  try {
    if (process.env.DEMO_MODE === 'true') {
      return res.status(403).json({ success: false, message: '⚠️ Tidak tersedia di versi Demo.', code: 'DEMO_RESTRICTED' });
    }
    let config;
    try {
      config = await backupService.saveBackupConfig(req.body || {});
    } catch (e) {
      // Validasi lokasi gagal (mis. path tidak bisa ditulis) → bad request, bukan 500.
      return res.status(400).json({ success: false, message: e.message });
    }
    if (req.user) {
      await recordAuditLog({
        userId: req.user.id, username: req.user.username, role: req.user.role,
        action: 'UPDATE', entity: 'BackupSchedule',
        details: `Jadwal backup: ${config.enabled ? 'AKTIF' : 'NONAKTIF'}, ${config.frequency} @ ${config.time}, retensi ${config.retention}`
      });
    }
    res.json({ success: true, message: 'Jadwal backup tersimpan.', data: config });
  } catch (err) {
    handleControllerError(res, err, 'backupController.updateSchedule');
  }
};

/**
 * POST /api/backup/run-now
 * Buat backup ke server (disk) sekarang juga
 */
const runBackupNow = async (req, res) => {
  try {
    if (process.env.DEMO_MODE === 'true') {
      return res.status(403).json({ success: false, message: '⚠️ Tidak tersedia di versi Demo.', code: 'DEMO_RESTRICTED' });
    }
    const result = await backupService.writeBackupToDisk('manual');
    if (req.user) {
      await recordAuditLog({
        userId: req.user.id, username: req.user.username, role: req.user.role,
        action: 'EXPORT', entity: 'Database',
        details: `Backup manual ke server: ${result.fileName}`
      });
    }
    res.json({ success: true, message: 'Backup berhasil dibuat di server.', data: result });
  } catch (err) {
    handleControllerError(res, err, 'backupController.runBackupNow');
  }
};

/**
 * GET /api/backup/files/:name
 * Unduh file backup yang tersimpan di server
 */
const downloadBackupFile = async (req, res) => {
  try {
    const dir = await backupService.getBackupDir();
    const full = backupService.resolveBackupFile(dir, req.params.name);
    if (!full) return res.status(404).json({ success: false, message: 'File backup tidak ditemukan.' });
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename=${path.basename(full)}`);
    fs.createReadStream(full).pipe(res);
  } catch (err) {
    handleControllerError(res, err, 'backupController.downloadBackupFile');
  }
};

/**
 * DELETE /api/backup/files/:name
 * Hapus file backup di server
 */
const deleteBackupFile = async (req, res) => {
  try {
    if (process.env.DEMO_MODE === 'true') {
      return res.status(403).json({ success: false, message: '⚠️ Tidak tersedia di versi Demo.', code: 'DEMO_RESTRICTED' });
    }
    const dir = await backupService.getBackupDir();
    const full = backupService.resolveBackupFile(dir, req.params.name);
    if (!full) return res.status(404).json({ success: false, message: 'File backup tidak ditemukan.' });
    fs.unlinkSync(full);
    if (req.user) {
      await recordAuditLog({
        userId: req.user.id, username: req.user.username, role: req.user.role,
        action: 'DELETE', entity: 'Database', details: `Hapus file backup: ${path.basename(full)}`
      });
    }
    res.json({ success: true, message: 'File backup dihapus.' });
  } catch (err) {
    handleControllerError(res, err, 'backupController.deleteBackupFile');
  }
};

/**
 * GET /api/backup/browse?path=...
 * Menjelajah folder di server untuk folder picker
 */
const browseDirectories = async (req, res) => {
  try {
    const data = backupService.listDirectories(req.query.path);
    res.json({ success: true, data });
  } catch (err) {
    res.status(400).json({ success: false, message: `Tidak dapat membuka folder: ${err.message}` });
  }
};

/**
 * POST /api/backup/browse-create
 * Membuat folder baru di server (dari dalam folder picker)
 */
const createFolder = async (req, res) => {
  try {
    if (process.env.DEMO_MODE === 'true') {
      return res.status(403).json({ success: false, message: '⚠️ Tidak tersedia di versi Demo.', code: 'DEMO_RESTRICTED' });
    }
    const { parent, name } = req.body || {};
    const full = backupService.createDirectory(parent, name);
    res.json({ success: true, data: { path: full } });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

module.exports = {
  exportData,
  restoreData,
  restoreFromServerFile,
  executeRestore,
  getSchedule,
  updateSchedule,
  runBackupNow,
  downloadBackupFile,
  deleteBackupFile,
  browseDirectories,
  createFolder
};
