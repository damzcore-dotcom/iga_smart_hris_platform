const prisma = require('../prismaClient');
const { handleControllerError } = require('../middleware/validate');
const { recordAuditLog } = require('./auditLogController');

/**
 * GET /api/bhl-schedule/rules
 * Mengambil daftar jadwal jam kerja default BHL per bagian / departemen
 */
const getScheduleRules = async (req, res) => {
  try {
    const rules = await prisma.bhlShiftSchedule.findMany({
      orderBy: [{ deptName: 'asc' }, { sectionName: 'asc' }],
    });
    res.json({ success: true, data: rules });
  } catch (err) {
    handleControllerError(res, err, 'bhlScheduleController.getScheduleRules');
  }
};

/**
 * POST /api/bhl-schedule/rules
 * Simpan atau perbarui aturan jadwal jam kerja BHL
 */
const upsertScheduleRule = async (req, res) => {
  try {
    const { id, deptName, sectionName, startTime, endTime, notes } = req.body;

    if (!deptName || !startTime || !endTime) {
      return res.status(400).json({
        success: false,
        message: 'Nama departemen, jam masuk, dan jam keluar wajib diisi.',
      });
    }

    const cleanSection = sectionName?.trim() || null;

    let result;
    if (id) {
      result = await prisma.bhlShiftSchedule.update({
        where: { id: Number(id) },
        data: {
          deptName: deptName.trim(),
          sectionName: cleanSection,
          startTime: startTime.trim(),
          endTime: endTime.trim(),
          notes: notes?.trim() || null,
        },
      });
    } else {
      result = await prisma.bhlShiftSchedule.upsert({
        where: {
          deptName_sectionName: {
            deptName: deptName.trim(),
            sectionName: cleanSection,
          },
        },
        update: {
          startTime: startTime.trim(),
          endTime: endTime.trim(),
          notes: notes?.trim() || null,
        },
        create: {
          deptName: deptName.trim(),
          sectionName: cleanSection,
          startTime: startTime.trim(),
          endTime: endTime.trim(),
          notes: notes?.trim() || null,
        },
      });
    }

    if (req.user) {
      try {
        await recordAuditLog({
          userId: req.user.id,
          username: req.user.username,
          role: req.user.role,
          action: id ? 'UPDATE' : 'CREATE',
          entity: 'BhlShiftSchedule',
          entityId: result.id,
          details: JSON.stringify(result),
          ipAddress: req.ip,
        });
      } catch (e) {}
    }

    res.json({
      success: true,
      message: 'Jadwal jam kerja default BHL berhasil disimpan.',
      data: result,
    });
  } catch (err) {
    handleControllerError(res, err, 'bhlScheduleController.upsertScheduleRule');
  }
};

/**
 * DELETE /api/bhl-schedule/rules/:id
 */
const deleteScheduleRule = async (req, res) => {
  try {
    const id = Number(req.params.id);
    await prisma.bhlShiftSchedule.delete({ where: { id } });

    if (req.user) {
      try {
        await recordAuditLog({
          userId: req.user.id,
          username: req.user.username,
          role: req.user.role,
          action: 'DELETE',
          entity: 'BhlShiftSchedule',
          entityId: id,
          details: JSON.stringify({ deletedId: id }),
          ipAddress: req.ip,
        });
      } catch (e) {}
    }

    res.json({ success: true, message: 'Jadwal BHL berhasil dihapus.' });
  } catch (err) {
    handleControllerError(res, err, 'bhlScheduleController.deleteScheduleRule');
  }
};

module.exports = {
  getScheduleRules,
  upsertScheduleRule,
  deleteScheduleRule,
};
