const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execSync } = require('child_process');

const rootDir = __dirname;
const releaseDir = path.join(rootDir, 'RELEASE_DEMO');
// License signing secret — provided via env only (must match backend's LICENSE_SECRET). Never hardcode.
const MASTER_SECRET = process.env.LICENSE_SECRET;
if (!MASTER_SECRET) {
  console.error('❌ LICENSE_SECRET tidak diset. Set environment variable LICENSE_SECRET (sama dengan backend/.env) sebelum menjalankan build.');
  console.error('   Contoh PowerShell:  $env:LICENSE_SECRET = "<secret>"; node build-demo-package.js');
  process.exit(1);
}

console.log('');
console.log('╔═══════════════════════════════════════════════════════════╗');
console.log('║  🚀  SMART ATTENDANCE PRO — DEMO PACKAGE BUILDER        ║');
console.log('║      Automated Demo Package Packager & Installer         ║');
console.log('╚═══════════════════════════════════════════════════════════╝');
console.log('');

(async () => {
  try {
    const clientName = 'PT. Demo Sejahtera';
    const maxEmployees = '50';
    
    const expiryDate = new Date();
    expiryDate.setDate(expiryDate.getDate() + 30);
    const licenseExpiry = expiryDate.toISOString().split('T')[0];

    console.log(`   🔸 Target: ${clientName} | ${maxEmployees} Karyawan | Expiry: ${licenseExpiry}`);
    console.log('');

    // ─── STEP 1: BUILD FRONTEND (demo env baked in at build time) ───
    console.log('── [1/6] Building Frontend ─────────────────────────────');
    // Vite inlines VITE_* variables at BUILD time — so the demo flags (watermark, API URL,
    // demo restrictions) MUST exist before building, otherwise the shipped dist won't have them.
    // Use .env.production.local (highest precedence for `vite build`) and remove it afterward so
    // the developer's normal production builds are never polluted with demo values.
    const feDir = path.join(rootDir, 'frontend');
    const feEnvLocal = path.join(feDir, '.env.production.local');
    const demoBuildEnv = [
      'VITE_PORT=5173',
      'VITE_API_URL=http://localhost:5050',
      'VITE_DEMO_MODE=true',
      'VITE_DEMO_CONTACT=082124130065',
    ].join('\n');
    fs.writeFileSync(feEnvLocal, demoBuildEnv);
    try {
      execSync('npm run build', { cwd: feDir, stdio: 'inherit' });
    } finally {
      if (fs.existsSync(feEnvLocal)) fs.rmSync(feEnvLocal);
    }

    // ─── STEP 2: BUILD BACKEND ───
    console.log('\n── [2/6] Building Backend (Obfuscation) ────────────────');
    execSync('npm run build', { cwd: path.join(rootDir, 'backend'), stdio: 'inherit' });

    // ─── STEP 3: PACKAGE FILES ───
    console.log('\n── [3/6] Packaging Files to RELEASE_DEMO/ ──────────────');
    if (fs.existsSync(releaseDir)) fs.rmSync(releaseDir, { recursive: true, force: true });
    fs.mkdirSync(releaseDir);
    fs.mkdirSync(path.join(releaseDir, 'backend'));
    fs.mkdirSync(path.join(releaseDir, 'frontend'));

    // Copy Backend files
    fs.cpSync(path.join(rootDir, 'backend', 'dist'), path.join(releaseDir, 'backend', 'dist'), { recursive: true });
    fs.cpSync(path.join(rootDir, 'backend', 'prisma'), path.join(releaseDir, 'backend', 'prisma'), { recursive: true });
    fs.copyFileSync(path.join(rootDir, 'backend', 'package.json'), path.join(releaseDir, 'backend', 'package.json'));

    // Copy Frontend files
    fs.cpSync(path.join(rootDir, 'frontend', 'dist'), path.join(releaseDir, 'frontend', 'dist'), { recursive: true });
    const fpkg = { name: "smart-attendance-demo-frontend", version: "1.0.0", scripts: { start: "npx -y serve -s dist -l 5173" } };
    fs.writeFileSync(path.join(releaseDir, 'frontend', 'package.json'), JSON.stringify(fpkg, null, 2));

    // Copy PDF Guides if any
    const pdfFiles = fs.readdirSync(rootDir).filter(f => f.toLowerCase().includes('panduan') && f.endsWith('.pdf'));
    pdfFiles.forEach(f => {
      fs.copyFileSync(path.join(rootDir, f), path.join(releaseDir, f));
      console.log(`   📄 PDF Guide: ${f} included!`);
    });

    console.log('   ✅ All files packaged successfully.');

    // ─── STEP 4: GENERATE LICENSE ───
    console.log('\n── [4/6] Generating Demo License Key ───────────────────');
    const payload = { client: clientName, expiry: expiryDate.toISOString(), limit: parseInt(maxEmployees), features: ['all'] };
    const payloadB64 = Buffer.from(JSON.stringify(payload)).toString('base64');
    const hmac = crypto.createHmac('sha256', MASTER_SECRET);
    hmac.update(payloadB64);
    const signature = hmac.digest('hex');
    const licenseKey = `${payloadB64}.${signature}`;

    const licenseContent = [
      `═══════════════════════════════════════════════════`,
      `SMART ATTENDANCE PRO — DEMO LICENSE KEY`,
      `═══════════════════════════════════════════════════`,
      `Client        : ${clientName}`,
      `Max Employees : ${maxEmployees} Karyawan`,
      `Expiry Date   : ${licenseExpiry} (30 Hari Trial)`,
      `Generated     : ${new Date().toLocaleString('id-ID')}`,
      `═══════════════════════════════════════════════════`, ``,
      `LICENSE KEY:`, licenseKey, ``,
      `═══════════════════════════════════════════════════`,
      `License ini dikonfigurasi otomatis saat pertama kali`,
      `menjalankan START_DEMO.bat.`,
      `═══════════════════════════════════════════════════`,
      ``, `© 2026 Adam Rizky — Smart Attendance Pro`
    ].join('\n');

    fs.writeFileSync(path.join(releaseDir, 'LICENSE_DEMO.txt'), licenseContent);
    console.log(`   🔑 LICENSE_DEMO.txt created`);

    // ─── STEP 5: GENERATE PRE-CONFIGURED .ENV FILES ───
    console.log('\n── [5/6] Generating Pre-configured .env Files ──────────');
    const backendEnv = [
      `# Smart Attendance Pro — DEMO CONFIGURATION`,
      `# Database: smart_attendance_demo (TERPISAH dari database utama)`,
      ``,
      `DATABASE_URL="postgresql://postgres:postgres@localhost:5432/smart_attendance_demo"`,
      `PORT=5050`,
      `CORS_ORIGINS="http://localhost:5173,http://localhost:5174"`,
      `JWT_SECRET="demo-jwt-secret-smartattendance-2026"`,
      `JWT_REFRESH_SECRET="demo-refresh-secret-smartattendance-2026"`,
      `LICENSE_SECRET="${MASTER_SECRET}"`,
      `INITIAL_LICENSE_KEY="${licenseKey}"`,
      `CHATBOT_MODE="local"`,
      `DEMO_MODE="true"`
    ].join('\n');

    fs.writeFileSync(path.join(releaseDir, 'backend', '.env'), backendEnv);
    console.log('   📝 Pre-configured backend .env generated');

    const frontendEnv = [
      `VITE_PORT=5173`,
      `VITE_API_URL=http://localhost:5050`,
      `VITE_DEMO_MODE=true`,
      `VITE_DEMO_CONTACT=082124130065`
    ].join('\n');

    fs.writeFileSync(path.join(releaseDir, 'frontend', '.env'), frontendEnv);
    console.log('   📝 Pre-configured frontend .env generated');

    // ─── STEP 6: CREATE START, RESET BAT & PANDUAN ───
    console.log('\n── [6/6] Creating Launchers & Guides ───────────────────');
    
    // START_DEMO.bat
    const startBat = `@echo off
chcp 65001 >nul
title Smart Attendance Pro - DEMO LAUNCHER
color 0E
echo.
echo  ╔═══════════════════════════════════════════════════╗
echo  ║   🔶  SMART ATTENDANCE PRO — DEMO MODE           ║
echo  ║   Sistem Presensi, HRIS, Face Recognition ^& Payroll ║
echo  ╚═══════════════════════════════════════════════════╝
echo.

:: Check Node.js
node -v >nul 2>&1
if %errorlevel% neq 0 (
    echo  [ERROR] Node.js belum terinstall di komputer ini!
    echo          Download ^& Install Node.js dari: https://nodejs.org/
    echo          ^(Gunakan versi LTS direkomendasikan^)
    echo.
    pause
    exit /b
)

:: Ask PostgreSQL password only
echo  Sistem akan menggunakan database PostgreSQL local Anda.
set /p PGPASSWORD="  Masukkan password PostgreSQL Anda: "
echo.

:: Check and detect PostgreSQL psql.exe path
set "PG_BIN="
where psql >nul 2>&1
if %errorlevel% neq 0 (
    for /d %%D in ("%ProgramFiles%\PostgreSQL\*") do (
        if exist "%%D\bin\psql.exe" (
            set "PG_BIN=%%D\bin"
        )
    )
)
if not "%PG_BIN%"=="" (
    set "PATH=%PG_BIN%;%PATH%"
)

:: Update .env with provided password
cd /d "%~dp0backend"
powershell -Command "(Get-Content .env) | ForEach-Object { if ($_ -match '^DATABASE_URL=') { 'DATABASE_URL=\\"postgresql://postgres:' + $env:PGPASSWORD + '@localhost:5432/smart_attendance_demo\\"' } else { $_ } } | Set-Content .env"

:: Auto create demo database
echo  [1/5] Menyiapkan database demo...
set PGPASSWORD=%PGPASSWORD%
:: Check if db exists
psql -U postgres -tc "SELECT 1 FROM pg_database WHERE datname='smart_attendance_demo'" 2>nul | findstr "1" >nul
if %errorlevel% neq 0 (
    echo        Database tidak ditemukan. Membuat database baru...
    psql -U postgres -c "CREATE DATABASE smart_attendance_demo" || (
        echo  [ERROR] Gagal membuat database! Pastikan PostgreSQL menyala dan password benar.
        pause
        exit /b
    )
) else (
    echo        Database smart_attendance_demo terdeteksi.
)

:: Install & setup dependencies
echo  [2/5] Menginstall modul backend...
call npm install --production --quiet

echo  [3/5] Menyiapkan skema database...
call npx prisma generate
call npx prisma db push

echo  [4/5] Mengisi data simulasi (50 karyawan, 30 hari data absensi)...
node prisma/seed-demo.js

echo  [5/5] Memulai sistem...
cd /d "%~dp0"
start "Backend - Smart Attendance DEMO" cmd /k "cd backend && npm run start:prod"
ping 127.0.0.1 -n 4 >nul
start "Frontend - Smart Attendance DEMO" cmd /k "cd frontend && npx -y serve -s dist -l 5173"

echo.
echo  ╔═══════════════════════════════════════════════════╗
echo  ║   ✅  DEMO BERHASIL DIJALANKAN!                   ║
echo  ╠═══════════════════════════════════════════════════╣
echo  ║   🌐 Buka Browser: http://localhost:5173          ║
echo  ║                                                   ║
echo  ║   👤 Akun Uji Coba (Login):                       ║
echo  ║   - Super Admin : admin / admin123                ║
echo  ║   - HR Admin    : hrd / hrd123                    ║
echo  ║   - Accounting  : acc / acc123                    ║
echo  ║   - Manager     : manager / mgr123                ║
echo  ║   - Direktur    : direktur / dir123               ║
echo  ║   - Karyawan    : karyawan / emp123               ║
echo  ║                                                   ║
echo  ║   📞 Hubungi: 082124130065 (WhatsApp)             ║
echo  ╚═══════════════════════════════════════════════════╝
echo.
pause
`;
    fs.writeFileSync(path.join(releaseDir, 'START_DEMO.bat'), startBat.replace(/\r?\n/g, '\r\n'));
    console.log('   ✅ START_DEMO.bat created');

    // RESET_DEMO.bat
    const resetBat = `@echo off
chcp 65001 >nul
title Smart Attendance Pro - RESET DEMO
color 0C
echo.
echo  ⚠️ RESET DATABASE DEMO
echo  Tindakan ini akan menghapus database 'smart_attendance_demo'
echo  dan mengisinya kembali dengan data simulasi awal.
echo.
set /p confirm="  Lanjutkan proses reset? (y/n): "
if /i not "%confirm%"=="y" (
    echo  Dibatalkan.
    pause
    exit /b
)
echo.

set /p PGPASSWORD="  Masukkan password PostgreSQL Anda: "
set PGPASSWORD=%PGPASSWORD%
echo.

:: Check and detect PostgreSQL psql.exe path
set "PG_BIN="
where psql >nul 2>&1
if %errorlevel% neq 0 (
    for /d %%D in ("%ProgramFiles%\PostgreSQL\*") do (
        if exist "%%D\bin\psql.exe" (
            set "PG_BIN=%%D\bin"
        )
    )
)
if not "%PG_BIN%"=="" (
    set "PATH=%PG_BIN%;%PATH%"
)

echo  🔄 Menghentikan database lama...
psql -U postgres -c "DROP DATABASE IF EXISTS smart_attendance_demo"
if %errorlevel% neq 0 (
    echo  [ERROR] Gagal menghapus database. Pastikan tidak ada aplikasi yang sedang terhubung ke database.
    pause
    exit /b
)

echo  🔄 Membuat ulang database...
psql -U postgres -c "CREATE DATABASE smart_attendance_demo"

cd /d "%~dp0backend"
echo  🔄 Sinkronisasi skema...
call npx prisma generate
call npx prisma db push
echo  🔄 Memuat data simulasi baru...
node prisma/seed-demo.js

echo.
echo  ✅ Demo berhasil di-reset ke kondisi awal!
echo  Jalankan START_DEMO.bat untuk memulai aplikasi kembali.
pause
`;
    fs.writeFileSync(path.join(releaseDir, 'RESET_DEMO.bat'), resetBat.replace(/\r?\n/g, '\r\n'));
    console.log('   ✅ RESET_DEMO.bat created');

    // PANDUAN_DEMO.txt
    const panduanDemo = `======================================================================
     🔶 SMART ATTENDANCE PRO — PANDUAN APLIKASI VERSI DEMO / TRIAL
======================================================================

Selamat mencoba aplikasi Smart Attendance Pro!
Versi demo ini dilengkapi dengan 50 data karyawan simulasi, data absensi
selama 30 hari terakhir, pengaturan shift, cuti, serta rekapitulasi penggajian.

======================================================================
 1. CARA MENJALANKAN APLIKASI
======================================================================
- Pastikan komputer Anda telah terinstall Node.js (versi 18+) dan PostgreSQL.
- Jalankan file "START_DEMO.bat" (Klik dua kali).
- Masukkan password PostgreSQL local Anda saat diminta.
- Program akan otomatis menyiapkan database "smart_attendance_demo",
  menginstal dependency, melakukan migrasi skema, memuat data awal,
  serta membuka server backend (port 5050) dan frontend (port 5173).
- Buka browser Anda dan akses ke alamat:
  🌐 http://localhost:5173

======================================================================
 2. AKUN LOGIN DEMO (6 Role Berbeda)
======================================================================
Anda dapat masuk menggunakan salah satu dari 6 akun dengan hak akses berbeda:

a. Role: SUPER ADMIN (Akses Penuh ^& Manajemen Lisensi)
   - Username : admin
   - Password : admin123
   - Akses    : Seluruh modul, pengaturan lisensi, audit log, hak akses

b. Role: HR ADMIN (Manajemen Karyawan, Shift, Libur ^& Cuti)
   - Username : hrd
   - Password : hrd123
   - Akses    : Sama seperti Super Admin kecuali lisensi, audit, dan hak akses

c. Role: ACCOUNTING (Manajemen Komponen Gaji, Lembur ^& Payroll)
   - Username : acc
   - Password : acc123
   - Akses    : Dashboard, Payroll, Pengaturan Gaji, Klaim, Data Absensi

d. Role: MANAGER (Supervisor Departemen Produksi)
   - Username : manager
   - Password : mgr123
   - Akses    : Dashboard departemen, absensi staff, KPI, data karyawan (read-only)

e. Role: DIREKTUR (Executive Overview)
   - Username : direktur
   - Password : dir123
   - Akses    : Dashboard eksekutif, data karyawan (read-only), audit log

f. Role: EMPLOYEE (Karyawan Biasa — UI Mobile-First)
   - Username : karyawan
   - Password : emp123
   - Akses    : Absen webcam, riwayat, cuti, koreksi, slip gaji, profil

======================================================================
 3. DAFTAR FITUR ^& PENJELASAN MENU
======================================================================
Berikut adalah penjelasan setiap menu yang tersedia di aplikasi ini.
Menu yang tampil akan berbeda sesuai role akun yang digunakan.

----------------------------------------------------------------------
 3A. PANEL ADMIN / HRD / SUPER ADMIN (Desktop Sidebar)
----------------------------------------------------------------------
Login sebagai: admin, hrd, atau acc

┌─────────────────────────────────────────────────────────────────────┐
│ GRUP: UTAMA                                                       │
├─────────────────────────────────────────────────────────────────────┤
│ • Dashboard                                                       │
│   Ringkasan realtime: total karyawan aktif, kehadiran hari ini,   │
│   jumlah keterlambatan, grafik statistik absensi bulanan, ^&       │
│   notifikasi penting (kontrak expired, pengajuan pending, dsb).   │
│                                                                   │
│ • Pengumuman                                                      │
│   Buat, edit, dan hapus pengumuman perusahaan. Pengumuman akan    │
│   muncul di halaman beranda karyawan ^& panel notifikasi.          │
├─────────────────────────────────────────────────────────────────────┤
│ GRUP: MANAJEMEN SDM                                               │
├─────────────────────────────────────────────────────────────────────┤
│ • Karyawan                                                        │
│   Database karyawan lengkap. Tambah, edit, hapus data karyawan.   │
│   Filter berdasarkan departemen, status, tipe kontrak. Export     │
│   data ke Excel. Upload foto karyawan. Demo sudah berisi 50 data  │
│   karyawan simulasi di 3 departemen.                              │
│                                                                   │
│ • Kontrak Kerja                                                   │
│   Kelola riwayat kontrak kerja, perpanjangan kontrak, reminder    │
│   kontrak yang akan expired. Catat tanggal mulai, berakhir, ^&     │
│   tipe kontrak (PKWT/PKWTT).                                     │
│                                                                   │
│ • Pelatihan                                                       │
│   Catat dan kelola program pelatihan karyawan. Sertakan judul,    │
│   tanggal, instruktur, peserta, ^& status kelulusan.               │
│                                                                   │
│ • Karyawan Resign / Terminasi                                     │
│   Daftar karyawan yang sudah non-aktif (resign, PHK, pensiun).    │
│   Lihat riwayat kerja dan alasan pemutusan hubungan kerja.        │
│                                                                   │
│ • Roster Shift                                                    │
│   Atur jadwal shift per karyawan atau per departemen untuk        │
│   periode tertentu. Drag ^& drop untuk pindah shift. Demo sudah    │
│   berisi 2 shift (Pagi ^& Siang) dengan karyawan yang sudah       │
│   di-assign.                                                      │
│                                                                   │
│ • Pengajuan Cuti                                                  │
│   Approve atau reject permohonan cuti, izin, ^& sakit dari        │
│   karyawan. Lihat sisa kuota cuti tiap karyawan. Demo sudah      │
│   berisi contoh pengajuan cuti dengan berbagai status.            │
│                                                                   │
│ • Request Perubahan Profil                                        │
│   Kelola permintaan perubahan data pribadi dari karyawan          │
│   (alamat, nomor telepon, rekening bank, dsb). Approve/reject.    │
│                                                                   │
│ • Evaluasi KPI                                                    │
│   Penilaian kinerja karyawan berbasis target. Atur indikator,     │
│   beri skor, dan generate laporan performa.                       │
├─────────────────────────────────────────────────────────────────────┤
│ GRUP: PRESENSI                                                    │
├─────────────────────────────────────────────────────────────────────┤
│ • Data Absensi                                                    │
│   Rekap absensi harian ^& bulanan seluruh karyawan. Filter per     │
│   departemen, status (Hadir/Terlambat/Sakit/Absen), tanggal.     │
│   Export ke Excel. Cetak laporan. Demo berisi 30 hari data        │
│   absensi simulasi untuk semua karyawan aktif.                    │
│                                                                   │
│ • Lembur ^& SPL                                                    │
│   Kelola Surat Perintah Lembur (SPL) dan perhitungan jam lembur. │
│   Catat jam mulai, selesai, alasan lembur, ^& status approval.    │
│                                                                   │
│ • Absensi Harian Lepas (BHL)                                      │
│   Modul khusus karyawan harian lepas. Catat kehadiran per hari   │
│   dengan tarif harian. Generate laporan upah harian.              │
│                                                                   │
│ • Koreksi Manual (HRD)                                            │
│   Admin/HRD langsung mengoreksi data check-in atau check-out     │
│   karyawan tanpa perlu melalui request dari karyawan.             │
│                                                                   │
│ • Approval Koreksi                                                │
│   Approve atau reject permohonan koreksi absen yang diajukan     │
│   oleh karyawan (lupa scan, mesin error, dsb). Demo berisi       │
│   contoh pengajuan koreksi.                                       │
├─────────────────────────────────────────────────────────────────────┤
│ GRUP: PENGGAJIAN                                                  │
├─────────────────────────────────────────────────────────────────────┤
│ • Proses Payroll                                                  │
│   Generate slip gaji bulanan untuk seluruh karyawan. Rekap gaji   │
│   per departemen, export ke Excel, approve payroll. Demo berisi   │
│   data payroll lengkap bulan Mei 2026 (COMPLETED) sebagai contoh. │
│                                                                   │
│ • Pengaturan Gaji                                                 │
│   Setting komponen gaji: tunjangan (makan, transport, jabatan),   │
│   potongan (BPJS, pajak), aturan lembur, dan konfigurasi         │
│   perhitungan payroll. Demo sudah berisi 3 komponen tunjangan.    │
│                                                                   │
│ • Klaim ^& Reimbursement                                           │
│   Approve/reject pengajuan reimbursement dari karyawan            │
│   (transport, makan, medis, dsb).                                 │
├─────────────────────────────────────────────────────────────────────┤
│ GRUP: PERANGKAT ^& BIOMETRIK                                       │
├─────────────────────────────────────────────────────────────────────┤
│ • Mesin Fingerprint                                               │
│   Kelola koneksi mesin absensi (ZKTeco/ZK series). Tambah mesin,  │
│   sinkronisasi data, jadwalkan auto-sync. Demo berisi 2 dummy    │
│   device terdaftar.                                               │
│                                                                   │
│ • Data Sidik Jari                                                 │
│   Lihat, download, dan sinkronisasi data fingerprint karyawan    │
│   antara server dan mesin fingerprint.                            │
│                                                                   │
│ • Face Recognition (Verifikasi Wajah)                             │
│   Audit dan verifikasi hasil absensi yang menggunakan face        │
│   recognition. Lihat skor kecocokan wajah, foto bukti scan.      │
│                                                                   │
│ • Enrollment Wajah                                                │
│   Daftarkan foto wajah karyawan untuk sistem face recognition.    │
│   Foto akan digunakan sebagai referensi pencocokan saat scan.    │
│                                                                   │
│ • Monitor CCTV / Kamera                                           │
│   Live monitoring feed kamera keamanan yang terintegrasi dengan   │
│   sistem face recognition.                                        │
│                                                                   │
│ • Alert Wajah Asing                                               │
│   Notifikasi otomatis ketika wajah tidak dikenal terdeteksi oleh │
│   kamera. Lihat foto, timestamp, dan lokasi kamera.              │
├─────────────────────────────────────────────────────────────────────┤
│ GRUP: SISTEM                                                      │
├─────────────────────────────────────────────────────────────────────┤
│ • Manajemen User                                                  │
│   Buat akun login baru, atur role (Admin/Accounting/Manager/      │
│   Employee/Direktur), dan konfigurasi permission per user.        │
│                                                                   │
│ • Backup ^& Restore                                                │
│   Backup dan restore database. 🔒 DIBLOKIR di versi demo untuk   │
│   mencegah penyalinan data.                                       │
│                                                                   │
│ • Pengaturan Umum                                                 │
│   Setting identitas perusahaan (nama, alamat, kontak), konfigurasi│
│   geofencing, threshold face match, liveness detection, auto      │
│   checkout, dan pengaturan hari Sabtu.                            │
│                                                                   │
│ • Hak Akses Admin (Super Admin Only)                              │
│   Atur permission per-menu untuk setiap user admin. Tentukan     │
│   menu mana yang bisa diakses oleh admin tertentu.                │
│                                                                   │
│ • Lisensi Sistem (Super Admin Only)                               │
│   Informasi lisensi aktif, tanggal expired, ^& aktivasi lisensi    │
│   baru. Input license key untuk upgrade ke versi penuh.           │
│                                                                   │
│ • Audit Log (Super Admin Only)                                    │
│   Catatan lengkap semua aktivitas sistem: siapa melakukan apa,    │
│   kapan, dan dari mana. Untuk keamanan dan audit trail.           │
│                                                                   │
│ 🤖 AI Assistant (Chatbot)                                         │
│   Asisten AI terintegrasi di pojok kanan bawah. Tanya tentang     │
│   data karyawan, absensi, atau cara menggunakan fitur tertentu.   │
└─────────────────────────────────────────────────────────────────────┘

----------------------------------------------------------------------
 3B. PANEL DIREKTUR (Executive Overview)
----------------------------------------------------------------------
Login sebagai: direktur / dir123
Semua data bersifat READ-ONLY (hanya lihat, tidak bisa edit).

 • Dashboard         — Overview eksekutif: statistik perusahaan,
                       grafik tren kehadiran dan karyawan.
 • Karyawan          — Lihat seluruh data karyawan perusahaan.
 • Data Absensi      — Lihat rekap absensi seluruh perusahaan.
 • Kontrak Kerja     — Lihat status kontrak karyawan.
 • Pelatihan         — Lihat program pelatihan yang berlangsung.
 • Karyawan Resign   — Lihat riwayat karyawan non-aktif.
 • Audit Log         — Lihat log aktivitas sistem.
 • Evaluasi KPI      — Lihat penilaian kinerja seluruh karyawan.

----------------------------------------------------------------------
 3C. PANEL MANAGER (Scope: Departemen Sendiri)
----------------------------------------------------------------------
Login sebagai: manager / mgr123
Data yang tampil hanya karyawan di departemen yang dikelola
(demo: Departemen Produksi / Sewing).

 • Dashboard         — Ringkasan departemen: kehadiran hari ini,
                       jumlah staff, chart performa.
 • Karyawan          — Lihat karyawan di departemen (read-only).
 • Data Absensi      — Monitor absensi harian staff departemen.
 • Kontrak Kerja     — Lihat kontrak staff departemen.
 • Pelatihan         — Lihat pelatihan staff departemen.
 • Karyawan Resign   — Lihat staff yang sudah resign.
 • Audit Log         — Lihat log aktivitas.
 • Evaluasi KPI      — Beri penilaian kinerja bawahan langsung.

----------------------------------------------------------------------
 3D. PANEL KARYAWAN (Mobile-First UI)
----------------------------------------------------------------------
Login sebagai: karyawan / emp123
Tampilan dioptimalkan untuk layar HP (responsive mobile-first).

 • Beranda           — Status presensi hari ini (sudah check-in/belum),
                       jam masuk/pulang, informasi shift aktif.
 • Riwayat           — Histori presensi: tanggal, jam masuk-pulang,
                       status (Hadir/Telat/Sakit/Absen), filter bulan.
 • Scan Presensi     — Absensi via webcam dengan face recognition
                       + liveness detection. Tombol berubah otomatis:
                       Check-In (biru) → Check-Out (oranye) → Selesai.
 • Pengajuan Cuti    — Ajukan cuti, izin, atau sakit. Lihat sisa
                       kuota cuti dan status approval.
 • Profil            — Lihat data pribadi. Ajukan perubahan data
                       (alamat, no. HP, rekening) ke HRD.
 • Notifikasi        — Push notification: approval cuti, pengumuman
                       perusahaan, dan informasi slip gaji.
 • Koreksi Absen     — Ajukan koreksi jam masuk/pulang jika lupa scan
                       atau mesin fingerprint bermasalah.
 • Jadwal Shift      — Lihat jadwal shift minggu ini dan bulan ini.
 • Slip Gaji         — Download slip gaji bulanan (format PDF).
 • Kalender          — Kalender perusahaan: hari libur nasional,
                       cuti bersama, dan event perusahaan.
 • Klaim Reimburse   — Ajukan reimbursement (transport, makan, medis).

======================================================================
 4. BATASAN VERSI DEMO (DEMO MODE RESTRICTIONS)
======================================================================
Untuk melindungi penyebaran versi tidak resmi:
- Fitur Backup ^& Restore dinonaktifkan (di-block).
- Setiap halaman web menampilkan Watermark "DEMO".
- Setiap hasil ekspor laporan Excel menyertakan watermark baris atas
  dan tab khusus "DEMO_NOTICE".
- Masa aktif demo ini adalah 30 hari sejak paket ini dibuat.

======================================================================
 5. CARA ME-RESET DATA DEMO
======================================================================
Jika data demo sudah banyak dimodifikasi dan Anda ingin mengembalikannya
ke data simulasi awal:
- Klik dua kali file "RESET_DEMO.bat".
- Masukkan password PostgreSQL Anda saat diminta.
- Semua data akan dikembalikan ke kondisi default awal.

======================================================================
 6. DATA SIMULASI YANG TERMASUK
======================================================================
- 50 Karyawan di 3 departemen (Office/HRD, Produksi, Warehouse)
- 2 Shift kerja (Pagi 08:00-17:00, Siang 14:00-22:00)
- 2 Lokasi kantor (HQ Jakarta, Pabrik Bandung)
- 30 hari data absensi (auto-generated, variasi hadir/telat/sakit/absen)
- Payroll lengkap bulan Mei 2026 (status COMPLETED)
- 3 komponen tunjangan (Makan, Transport, Jabatan)
- Contoh pengajuan cuti (Approved, Pending, Rejected)
- Contoh koreksi absen (Approved, Pending)
- 3 pengumuman perusahaan
- 2 mesin fingerprint dummy (terdaftar)

======================================================================
 7. KONTAK LISENSI PENUH
======================================================================
Untuk pemesanan lisensi penuh tanpa batasan, hubungi:
📞 WhatsApp: 082124130065
📧 Email   : info@smartattendance.co.id

======================================================================
© 2026 Adam Rizky — Smart Attendance Pro
======================================================================
`;
    fs.writeFileSync(path.join(releaseDir, 'PANDUAN_DEMO.txt'), panduanDemo);
    console.log('   ✅ PANDUAN_DEMO.txt created');

    console.log('');
    console.log('╔═══════════════════════════════════════════════════════════╗');
    console.log('║           ✅  DEMO PACKAGE CREATED SUCCESSFULLY!          ║');
    console.log('╠═══════════════════════════════════════════════════════════╣');
    console.log('║  Output Folder : RELEASE_DEMO                             ║');
    console.log('║                                                           ║');
    console.log('║  Isi Paket:                                               ║');
    console.log('║  📁 backend/        (server API ter-obfuscate)            ║');
    console.log('║  📁 frontend/       (web app production build)            ║');
    console.log('║  📄 START_DEMO.bat  (launcher one-click)                  ║');
    console.log('║  📄 RESET_DEMO.bat  (reset database demo)                 ║');
    console.log('║  📄 PANDUAN_DEMO.txt(panduan dan akun login)             ║');
    console.log('║  📄 LICENSE_DEMO.txt(informasi lisensi trial 30 hari)     ║');
    console.log('╚═══════════════════════════════════════════════════════════╝');
    console.log('');

  } catch (err) {
    console.error('❌ Build error:', err.message);
  }
})();
