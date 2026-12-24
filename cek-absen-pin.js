/**
 * DIAGNOSA ABSEN PER KARYAWAN (READ-ONLY — TIDAK MENGUBAH DATA APAPUN)
 *
 * Membandingkan 3 sumber sekaligus untuk 1 karyawan:
 *   [1] Data karyawan di database (PIN, NIK, status, BHL, duplikat PIN)
 *   [2] Data absensi yang sudah tersimpan di database (+ apakah terkunci/proteksi)
 *   [3] Log MENTAH langsung dari setiap mesin fingerprint (scan per scan)
 *
 * Cara menjalankan di Server (CMD di folder utama aplikasi):
 *   node cek-absen-pin.js 15683
 *   node cek-absen-pin.js 15683 2026-12-19 2026-12-24
 *   node cek-absen-pin.js 2609102135 2026-12-19 2026-12-24            (boleh pakai NIK)
 *   node cek-absen-pin.js 15683 2026-12-19 2026-12-24 --ip=192.168.11.201   (1 mesin saja)
 *
 * Hasil juga disimpan ke file: cek-absen-<PIN>.txt (kirimkan file ini untuk dianalisa).
 */

const fs = require('fs');
const path = require('path');

// ─── 0. Output ganda: layar + file ───────────────────────────────────────
const outLines = [];
const log = (...a) => { const s = a.join(' '); outLines.push(s); console.log(s); };

// ─── 1. Muat DATABASE_URL dari backend/.env ──────────────────────────────
const envCandidates = [
  path.join(__dirname, 'backend', '.env'),
  path.join(__dirname, '.env'),
  path.join(process.cwd(), 'backend', '.env'),
  path.join(process.cwd(), '.env'),
];
for (const envPath of envCandidates) {
  if (!process.env.DATABASE_URL && fs.existsSync(envPath)) {
    const m = fs.readFileSync(envPath, 'utf8').match(/^DATABASE_URL=["']?([^"'\r\n]+)["']?/m);
    if (m) { process.env.DATABASE_URL = m[1].trim(); break; }
  }
}

// ─── 2. Muat modul dari backend/node_modules ─────────────────────────────
const modRoots = [
  path.join(__dirname, 'backend', 'node_modules'),
  path.join(process.cwd(), 'backend', 'node_modules'),
  path.join(process.cwd(), 'node_modules'),
];
function loadMod(name) {
  for (const root of modRoots) {
    try { return require(path.join(root, name)); } catch (_) { /* next */ }
  }
  try { return require(name); } catch (_) { return null; }
}
const prismaMod = loadMod('@prisma/client');
const ZKLib = loadMod('node-zklib');
const zkConst = loadMod('node-zklib/constants');
const zkUtils = loadMod('node-zklib/utils');
if (!prismaMod || !ZKLib || !zkConst || !zkUtils) {
  console.error('❌ Modul @prisma/client / node-zklib tidak ditemukan. Jalankan dari folder utama aplikasi (yang berisi folder backend).');
  process.exit(1);
}
const prisma = new prismaMod.PrismaClient();
const { COMMANDS, REQUEST_DATA } = zkConst;
const { createTCPHeader, decodeRecordData40, decodeUserData72 } = zkUtils;

const BHL_TOKENS = ['HARIAN', 'BHL', 'DAILY'];
const LEAVE_STATUSES = ['CUTI', 'IZIN', 'SAKIT', 'HOLIDAY', 'HALF_DAY'];
const TCP_MAGIC = Buffer.from([0x50, 0x50, 0x82, 0x7d]);

const pad = (n) => String(n).padStart(2, '0');
const wallDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const wallTime = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
const wib = (d) => d ? new Date(d).toLocaleTimeString('en-GB', { timeZone: 'Asia/Jakarta', hour12: false }) : '--:--:--';
const isBhl = (e) => BHL_TOKENS.includes(String(e.employmentStatus || '').trim().toUpperCase())
  || BHL_TOKENS.includes(String(e.salaryCategory || '').trim().toUpperCase());

function protectReason(a) {
  if (!a) return null;
  if (['Manual', 'Manual (BHL)', 'Koreksi HRD'].includes(a.mode)) return `mode "${a.mode}"`;
  if (a.notes) {
    const n = String(a.notes).trim();
    if (!n.startsWith('ANOMALI:') && n.includes('HRD')) return `catatan berisi "HRD" (${n.slice(0, 60)})`;
    if (n.startsWith('ANOMALI:') && n.includes('HRD')) return `catatan ANOMALI lama berisi "HRD" — TERKUNCI jika server BELUM pakai patch terbaru`;
  }
  if (LEAVE_STATUSES.includes(a.status)) return `status ${a.status}`;
  return null;
}

// ─── 3. Pembaca TCP sekuensial (identik dengan zkHelper.readWithBufferSequential) ─
async function readSequential(tcp, reqData, chunkSize = 16384) {
  let streamBuf = Buffer.alloc(0);
  const queue = [];
  let waiter = null;
  let closedErr = null;
  const emit = (f) => { if (waiter) { const r = waiter.resolve; clearTimeout(waiter.timer); waiter = null; r(f); } else queue.push(f); };
  const fail = (e) => { closedErr = e; if (waiter) { const r = waiter.reject; clearTimeout(waiter.timer); waiter = null; r(e); } };
  const onData = (chunk) => {
    streamBuf = streamBuf.length ? Buffer.concat([streamBuf, chunk]) : chunk;
    while (streamBuf.length >= 16) {
      if (streamBuf.compare(TCP_MAGIC, 0, 4, 0, 4) !== 0) {
        const i = streamBuf.indexOf(TCP_MAGIC);
        if (i === -1) { streamBuf = streamBuf.subarray(Math.max(0, streamBuf.length - 3)); break; }
        streamBuf = streamBuf.subarray(i);
        if (streamBuf.length < 16) break;
      }
      const len = streamBuf.readUInt32LE(4);
      if (len < 8 || len > 4 * 1024 * 1024) { streamBuf = streamBuf.subarray(4); continue; }
      if (streamBuf.length < 8 + len) break;
      const raw = streamBuf.subarray(0, 8 + len);
      streamBuf = streamBuf.subarray(8 + len);
      const commandId = raw.readUInt16LE(8);
      if (commandId === COMMANDS.CMD_REG_EVENT) continue;
      emit({ commandId, payload: raw.subarray(16) });
    }
  };
  const onClose = () => fail(new Error('socket closed'));
  const onErr = (e) => fail(e || new Error('socket error'));
  const next = (ms) => {
    if (queue.length) return Promise.resolve(queue.shift());
    if (closedErr) return Promise.reject(closedErr);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { waiter = null; reject(new Error('TIMEOUT')); }, ms);
      waiter = { resolve, reject, timer };
    });
  };
  const write = (cmd, data) => new Promise((resolve, reject) => {
    tcp.replyId = (tcp.replyId + 1) % 65535;
    tcp.socket.write(createTCPHeader(cmd, tcp.sessionId, tcp.replyId, data), null, (e) => (e ? reject(e) : resolve()));
  });

  tcp.socket.on('data', onData);
  tcp.socket.once('close', onClose);
  tcp.socket.once('error', onErr);
  try {
    await write(COMMANDS.CMD_DATA_WRRQ, reqData);
    let init = null;
    for (let s = 0; s < 5; s++) {
      const f = await next(30000);
      if (f.commandId === COMMANDS.CMD_ACK_OK && f.payload.length < 4) continue;
      init = f; break;
    }
    if (!init) throw new Error('Tidak ada balasan data dari mesin');
    if (init.commandId === COMMANDS.CMD_DATA) return { data: init.payload, expected: init.payload.length };
    let total = 0;
    if (init.payload.length >= 5 && (init.commandId === COMMANDS.CMD_ACK_OK || init.payload[0] === 0x01)) total = init.payload.readUInt32LE(1);
    else if (init.payload.length >= 4) total = init.payload.readUInt32LE(0);
    if (!total) return { data: Buffer.alloc(0), expected: 0 };

    const chunks = [];
    for (let off = 0; off < total; off += chunkSize) {
      const req = Math.min(chunkSize, total - off);
      let got = null; let lastErr = null;
      for (let attempt = 1; attempt <= 3 && !got; attempt++) {
        try {
          queue.length = 0;
          const rb = Buffer.alloc(8); rb.writeUInt32LE(off, 0); rb.writeUInt32LE(req, 4);
          await write(COMMANDS.CMD_DATA_RDY, rb);
          const parts = []; let bytes = 0;
          while (true) {
            let f;
            try { f = await next(bytes >= req ? 40 : 20000); } catch (e) { if (e.message === 'TIMEOUT' && bytes >= req) break; throw e; }
            if (f.commandId === COMMANDS.CMD_DATA) { if (f.payload.length) { parts.push(f.payload); bytes += f.payload.length; } continue; }
            if (f.commandId === COMMANDS.CMD_ACK_OK) { if (bytes > 0) break; continue; }
            if (f.commandId === COMMANDS.CMD_PREPARE_DATA) continue;
            if (f.commandId === COMMANDS.CMD_ACK_ERROR || f.commandId === COMMANDS.CMD_ACK_ERROR_DATA) throw new Error('mesin menolak chunk');
          }
          const asm = Buffer.concat(parts);
          if (asm.length < req) throw new Error(`chunk pendek ${asm.length}/${req}`);
          got = asm.subarray(0, req);
        } catch (e) { lastErr = e; if (closedErr) throw e; await new Promise(r => setTimeout(r, 250 * attempt)); }
      }
      if (!got) return { data: Buffer.concat(chunks), expected: total, err: lastErr };
      chunks.push(got);
    }
    return { data: Buffer.concat(chunks), expected: total };
  } finally {
    tcp.socket && tcp.socket.removeListener('data', onData);
    tcp.socket && tcp.socket.removeListener('close', onClose);
    tcp.socket && tcp.socket.removeListener('error', onErr);
    if (waiter) clearTimeout(waiter.timer);
  }
}

async function readDevice(ip, port) {
  const zk = new ZKLib(ip, port || 4370, 60000, 5000);
  await zk.createSocket();
  const res = { protocol: zk.connectionType, reported: null, logs: [], users: [], err: null };
  try {
    try { const info = await zk.getInfo(); res.reported = info?.logCounts ?? null; } catch (_) {}
    if (zk.connectionType === 'tcp' && zk.zklibTcp?.socket) {
      const tcp = zk.zklibTcp;
      try { await tcp.freeData(); } catch (_) {}
      const u = await readSequential(tcp, REQUEST_DATA.GET_USERS);
      try { await tcp.freeData(); } catch (_) {}
      const ub = u.data.length >= 4 ? u.data.subarray(4) : Buffer.alloc(0);
      for (let o = 0; o + 72 <= ub.length; o += 72) res.users.push(decodeUserData72(ub.subarray(o, o + 72)));
      const a = await readSequential(tcp, REQUEST_DATA.GET_ATTENDANCE_LOGS);
      try { await tcp.freeData(); } catch (_) {}
      if (a.err) res.err = a.err.message;
      const ab = a.data.length >= 4 ? a.data.subarray(4) : Buffer.alloc(0);
      for (let o = 0; o + 40 <= ab.length; o += 40) {
        const rec = ab.subarray(o, o + 40);
        res.logs.push({ ...decodeRecordData40(rec), verifyMode: rec.readUInt8(26) });
      }
    } else {
      const u = await zk.getUsers(); res.users = u?.data || [];
      const a = await zk.getAttendances(() => {}); res.logs = a?.data || []; if (a?.err) res.err = String(a.err.message || a.err);
    }
  } finally {
    try { await zk.disconnect(); } catch (_) {}
  }
  return res;
}

(async () => {
  try {
    const args = process.argv.slice(2);
    const key = (args.find(a => !a.startsWith('--') && !/^\d{4}-\d{2}-\d{2}$/.test(a)) || '').trim();
    const dates = args.filter(a => /^\d{4}-\d{2}-\d{2}$/.test(a));
    const ipArg = (args.find(a => a.startsWith('--ip=')) || '').slice(5).trim();
    const portArg = parseInt((args.find(a => a.startsWith('--port=')) || '').slice(7), 10) || 4370;
    if (!key) {
      console.log('Pemakaian: node cek-absen-pin.js <PIN/NIK> [YYYY-MM-DD awal] [YYYY-MM-DD akhir] [--ip=IP_MESIN]');
      process.exit(1);
    }
    const today = new Date();
    const endStr = dates[1] || dates[0] || wallDate(today);
    const startStr = dates[0] || wallDate(new Date(today.getTime() - 6 * 86400000));

    log('==============================================================');
    log('  🔍 DIAGNOSA ABSEN KARYAWAN (READ-ONLY)');
    log(`  Kunci: ${key} | Rentang: ${startStr} s/d ${endStr} | Waktu server: ${today.toString()}`);
    log('==============================================================');

    // ── [1] KARYAWAN ──
    const emps = await prisma.employee.findMany({
      where: { OR: [{ fingerPrintId: key }, { employeeCode: key }, { idNumber: key }, { cardNo: key }] },
      include: { shift: true, department: true, deviceUsers: { include: { device: true } } },
    });
    log(`\n[1] DATA KARYAWAN (ditemukan ${emps.length})`);
    if (emps.length === 0) log('   ⛔ Tidak ada karyawan dengan PIN/NIK ini di database!');
    for (const e of emps) {
      log(`   • id=${e.id} | ${e.name} | NIK=${e.employeeCode} | PIN(fingerPrintId)=${e.fingerPrintId || '(KOSONG)'} | status=${e.status}`);
      log(`     dept=${e.department?.name || '-'} | employmentStatus=${e.employmentStatus || '-'} | salaryCategory=${e.salaryCategory || '-'} | shift=${e.shift ? `${e.shift.name} ${e.shift.startTime}-${e.shift.endTime}` : '(TANPA SHIFT → default 08:00-17:00)'}`);
      if (isBhl(e)) log('     ⛔ KARYAWAN INI TERDETEKSI BHL/HARIAN → DIKECUALIKAN dari Tarik Absensi Mesin!');
      if (e.status === 'TERMINATED') log('     ⚠️ Status TERMINATED.');
      for (const du of e.deviceUsers) log(`     DeviceUser: mesin "${du.device?.name}" (${du.device?.ipAddress}) uid=${du.uid} acNo=${du.acNo}`);
    }

    const pin = String(emps.find(e => e.fingerPrintId)?.fingerPrintId || key).trim();
    const target = emps.find(e => String(e.fingerPrintId || '').trim() === pin) || emps[0] || null;

    // Simulasi: karyawan mana yang AKAN dipilih sistem saat tarik mesin untuk PIN ini (aturan 2-pass: fingerPrintId utama > DeviceUser fallback)
    const allEmp = await prisma.employee.findMany({
      select: { id: true, name: true, status: true, employeeCode: true, idNumber: true, cardNo: true, fingerPrintId: true, employmentStatus: true, salaryCategory: true, deviceUsers: { select: { acNo: true, deviceId: true } } },
    });
    const pool = allEmp.filter(e => !isBhl(e));
    const directFpCands = pool.filter(e => String(e.fingerPrintId || '').trim() === pin);
    const staleDuCands = pool.filter(e => String(e.fingerPrintId || '').trim() !== pin && e.deviceUsers.some(d => String(d.acNo || '').trim() === pin));
    const codeCands = pool.filter(e => [e.employeeCode, e.idNumber, e.cardNo].some(v => String(v || '').trim() === pin));
    const prefer = (a, b) => { if (!a) return b; const aa = a.status === 'ACTIVE', ba = b.status === 'ACTIVE'; if (aa !== ba) return aa ? a : b; return a.id <= b.id ? a : b; };
    const chosenNew = directFpCands.reduce((acc, e) => prefer(acc, e), null)
      || staleDuCands.reduce((acc, e) => prefer(acc, e), null)
      || codeCands.reduce((acc, e) => prefer(acc, e), null);
    const chosenOld = [...directFpCands, ...staleDuCands].reduce((acc, e) => prefer(acc, e), null)
      || codeCands.reduce((acc, e) => prefer(acc, e), null);
    log(`\n   ▶ Saat tarik mesin (patch terbaru), log PIN ${pin} masuk ke: ${chosenNew ? `id=${chosenNew.id} ${chosenNew.name} (NIK ${chosenNew.employeeCode})` : '⛔ TIDAK ADA (PIN tidak cocok → log dilewati)'}`);
    if (directFpCands.length > 1) log(`   ⚠️ PIN ${pin} DIPAKAI ${directFpCands.length} karyawan (duplikat fingerPrintId): ${directFpCands.map(e => `${e.name}(id ${e.id}, ${e.status})`).join(', ')}`);
    if (staleDuCands.length > 0) {
      log(`   🚨 DITEMUKAN LINK DeviceUser BASI untuk PIN ${pin} pada karyawan lain: ${staleDuCands.map(e => `${e.name}(id ${e.id}, NIK ${e.employeeCode}, FP=${e.fingerPrintId || '-'})`).join(', ')}`);
      if (chosenOld && chosenNew && chosenOld.id !== chosenNew.id) {
        log(`      → SEBELUM patch terbaru, seluruh scan PIN ${pin} DIBAJAK ke ${chosenOld.name} (id=${chosenOld.id})!`);
      }
    }
    if (target && chosenNew && chosenNew.id !== target.id) log(`   ⛔ MASALAH: log akan masuk ke karyawan LAIN, bukan ${target.name}!`);

    // ── [2] ABSENSI DI DATABASE ──
    log(`\n[2] ABSENSI TERSIMPAN DI DATABASE (${startStr} s/d ${endStr})`);
    const ids = emps.map(e => e.id);
    if (ids.length) {
      const atts = await prisma.attendance.findMany({
        where: { employeeId: { in: ids }, date: { gte: new Date(`${startStr}T00:00:00.000Z`), lte: new Date(`${endStr}T23:59:59.999Z`) } },
        orderBy: [{ employeeId: 'asc' }, { date: 'asc' }],
      });
      if (atts.length === 0) log('   (tidak ada baris absensi tersimpan di rentang ini)');
      for (const a of atts) {
        const pr = protectReason(a);
        log(`   • emp ${a.employeeId} | ${a.date.toISOString().slice(0, 10)} | masuk ${wib(a.checkIn)} | pulang ${wib(a.checkOut)} | ${a.status} | mode=${a.mode} | source=${a.source} | update=${a.updatedAt.toISOString()}${a.notes ? ` | notes="${String(a.notes).slice(0, 70)}"` : ''}${pr ? `\n     🔒 TERKUNCI (tidak akan ditimpa mesin): ${pr}` : ''}`);
      }
    }

    // ── [3] LOG MENTAH DARI MESIN ──
    const devices = await prisma.device.findMany({ orderBy: { id: 'asc' } });
    const targets = ipArg ? [{ id: 0, name: ipArg, ipAddress: ipArg, port: portArg }, ...devices.filter(d => d.ipAddress === ipArg)].slice(-1) : devices;
    log(`\n[3] LOG MENTAH DARI MESIN (${targets.length} mesin terdaftar${ipArg ? ', filter --ip' : ''})`);
    const found = [];
    const failedDevices = [];
    for (const d of targets) {
      const t0 = Date.now();
      try {
        const r = await readDevice(d.ipAddress, d.port);
        let latest = null;
        for (const l of r.logs) { const t = new Date(l.recordTime); if (!isNaN(t) && (!latest || t > latest)) latest = t; }
        const userRow = r.users.find(u => String(u.userId).trim() === pin);
        const mine = r.logs.filter(l => String(l.deviceUserId).trim() === pin).map(l => new Date(l.recordTime)).sort((a, b) => a - b);
        const inRange = mine.filter(t => { const s = wallDate(t); return s >= startStr && s <= endStr; });
        log(`\n   ■ ${d.name} (${d.ipAddress}) [${r.protocol}] ${((Date.now() - t0) / 1000).toFixed(1)}s`);
        log(`     Log terbaca: ${r.logs.length}${r.reported != null ? ` / dilaporkan mesin ${r.reported}` : ''}${r.err ? ` ⚠️ ERROR: ${r.err}` : ''} | Log terakhir di mesin: ${latest ? `${wallDate(latest)} ${wallTime(latest)}` : '-'}`);
        log(`     User PIN ${pin} di mesin ini: ${userRow ? `ADA (uid ${userRow.uid}, nama "${userRow.name}")` : 'tidak ada'}`);
        log(`     Total scan PIN ${pin}: ${mine.length} | dalam rentang: ${inRange.length}${mine.length ? ` | scan terakhir: ${wallDate(mine[mine.length - 1])} ${wallTime(mine[mine.length - 1])}` : ''}`);
        for (const t of inRange) { log(`       - ${wallDate(t)} ${wallTime(t)}`); found.push({ dev: d.name, t }); }
      } catch (err) {
        const msg = err?.message || err?.err?.message || (typeof err === 'object' ? JSON.stringify(err) : String(err));
        failedDevices.push(d.name);
        log(`\n   ■ ${d.name} (${d.ipAddress}) ⛔ GAGAL TERHUBUNG: ${msg}`);
      }
    }

    // ── [4] KESIMPULAN ──
    log('\n[4] KESIMPULAN OTOMATIS');
    if (failedDevices.length) log(`   ⚠️ ${failedDevices.length} mesin gagal dihubungi (hasil belum lengkap): ${failedDevices.join(', ')}`);
    if (found.length === 0) {
      log(`   ⛔ Scan PIN ${pin} pada ${startStr} s/d ${endStr} TIDAK ADA di mesin manapun yang terdaftar di HRIS.`);
      log('      → Kemungkinan karyawan absen di mesin yang BELUM didaftarkan di menu Mesin HRIS (cek "Machine No./Location ID" di aplikasi Att Solution),');
      log('        atau log sudah terhapus dari mesin, atau mesin offline.');
    } else {
      const byDev = {};
      for (const f of found) byDev[f.dev] = (byDev[f.dev] || 0) + 1;
      log(`   ✅ Scan ditemukan di mesin: ${Object.entries(byDev).map(([k, v]) => `${k} (${v} scan)`).join(', ')}`);
      log('      → Jika scan ada di mesin tetapi tidak ada / tidak lengkap di [2], lihat tanda 🔒 / ⛔ di atas, lalu tarik ulang dari mesin tersebut dan klik SIMPAN.');
    }
    log('==============================================================');

    const outFile = path.join(process.cwd(), `cek-absen-${pin}.txt`);
    fs.writeFileSync(outFile, outLines.join('\r\n'), 'utf8');
    console.log(`\n📄 Hasil disimpan ke: ${outFile}`);
    await prisma.$disconnect();
    process.exit(0);
  } catch (err) {
    console.error('\n❌ Gagal:', err.message);
    try { await prisma.$disconnect(); } catch (_) {}
    process.exit(1);
  }
})();
