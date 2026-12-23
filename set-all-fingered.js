/**
 * Script Server: Mengubah seluruh metode absensi (mode & source) menjadi "Fingered" / "fingerprint"
 *
 * Cara menjalankan di Server (via CMD di folder utama aplikasi atau folder backend):
 *   node set-all-fingered.js
 *
 * Opsional (jika ingin membatasi tanggal tertentu saja):
 *   node set-all-fingered.js 2026-10-01 2026-10-31
 */

const fs = require('fs');
const path = require('path');

// 1. Muat DATABASE_URL otomatis dari backend/.env atau .env jika belum ada di environment
const envCandidates = [
  path.join(__dirname, 'backend', '.env'),
  path.join(__dirname, '.env'),
  path.join(process.cwd(), 'backend', '.env'),
  path.join(process.cwd(), '.env'),
];

for (const envPath of envCandidates) {
  if (!process.env.DATABASE_URL && fs.existsSync(envPath)) {
    const content = fs.readFileSync(envPath, 'utf8');
    const match = content.match(/^DATABASE_URL=["']?([^"'\r\n]+)["']?/m);
    if (match) {
      process.env.DATABASE_URL = match[1].trim();
      break;
    }
  }
}

// 2. Muat PrismaClient dari backend/node_modules atau node_modules lokal
let PrismaClient;
const prismaCandidates = [
  path.join(__dirname, 'backend', 'node_modules', '@prisma', 'client'),
  path.join(process.cwd(), 'backend', 'node_modules', '@prisma', 'client'),
  '@prisma/client',
];

for (const modPath of prismaCandidates) {
  try {
    ({ PrismaClient } = require(modPath));
    if (PrismaClient) break;
  } catch (_) {
    // lanjutkan ke kandidat berikutnya
  }
}

if (!PrismaClient) {
  console.error('❌ PrismaClient tidak ditemukan! Jalankan script ini dari folder utama aplikasi atau folder backend.');
  process.exit(1);
}

const prisma = new PrismaClient();

(async () => {
  try {
    console.log('==============================================================');
    console.log('  🔧 SMART ATTENDANCE PRO — SET ALL METHOD TO FINGERED');
    console.log('==============================================================');

    const args = process.argv.slice(2);
    const isCheckOnly = args.includes('--check') || args.includes('-c') || args.includes('check');
    const dateArgs = args.filter(a => !a.startsWith('-') && a !== 'check');
    const startArg = dateArgs[0]; // opsional: YYYY-MM-DD
    const endArg = dateArgs[1];   // opsional: YYYY-MM-DD

    const where = {};
    if (startArg && endArg) {
      where.date = {
        gte: new Date(`${startArg}T00:00:00.000Z`),
        lte: new Date(`${endArg}T23:59:59.999Z`),
      };
      console.log(`📅 Filter Rentang Tanggal : ${startArg} s/d ${endArg}`);
    } else {
      console.log('📅 Target Data           : SELURUH DATA ABSENSI DI DATABASE');
    }

    const beforeGroups = await prisma.attendance.groupBy({
      by: ['mode', 'source'],
      where,
      _count: true,
    });

    if (isCheckOnly) {
      console.log('\n🔍 Hasil Pengecekan Metode di Database:');
      let nonFingered = 0;
      let totalRows = 0;
      for (const g of beforeGroups) {
        totalRows += g._count;
        const isFp = (g.mode === 'Fingered' || g.mode === 'Fingerprint') && g.source === 'fingerprint';
        if (!isFp) nonFingered += g._count;
        console.log(`   - mode: ${String(g.mode).padEnd(14)} | source: ${String(g.source).padEnd(14)} | jumlah: ${g._count} baris ${isFp ? '✅' : '⚠️ (Belum Fingered)'}`);
      }
      console.log(`\n📌 Total Baris: ${totalRows} | Belum Fingered: ${nonFingered}`);
      if (nonFingered === 0 && totalRows > 0) {
        console.log('✅ STATUS: 100% SUDAH FINGERED SEMUA!');
      } else if (nonFingered > 0) {
        console.log('⚠️ STATUS: Masih ada baris yang belum Fingered. Jalankan: node set-all-fingered.js');
      }
      console.log('==============================================================\n');
      await prisma.$disconnect();
      process.exit(0);
    }

    console.log('\n📊 Ringkasan Metode Sebelum Update:');
    for (const g of beforeGroups) {
      console.log(`   - mode: ${String(g.mode).padEnd(14)} | source: ${String(g.source).padEnd(14)} | jumlah: ${g._count} baris`);
    }

    const result = await prisma.attendance.updateMany({
      where,
      data: {
        mode: 'Fingered',
        source: 'fingerprint',
      },
    });

    const afterGroups = await prisma.attendance.groupBy({
      by: ['mode', 'source'],
      where,
      _count: true,
    });

    console.log('\n✅ Update Selesai!');
    console.log(`   Total baris diperbarui : ${result.count} baris`);
    console.log('\n📊 Ringkasan Metode Sesudah Update:');
    for (const g of afterGroups) {
      console.log(`   - mode: ${String(g.mode).padEnd(14)} | source: ${String(g.source).padEnd(14)} | jumlah: ${g._count} baris`);
    }
    console.log('==============================================================\n');

    await prisma.$disconnect();
    process.exit(0);
  } catch (err) {
    console.error('\n❌ Gagal memperbarui metode absensi:', err.message);
    try { await prisma.$disconnect(); } catch (_) {}
    process.exit(1);
  }
})();

