const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const rootDir = __dirname;
const patchDir = path.join(rootDir, 'PATCH_TEMP_NEW');
const patchZipPath = path.join(rootDir, 'Patch_Update.zip');

console.log('');
console.log('╔═══════════════════════════════════════════════════════════╗');
console.log('║  📦  SMART HRIS PLATFORM — PATCH BUILDER                 ║');
console.log('║      Membuat file ZIP ringan untuk update ke client       ║');
console.log('╚═══════════════════════════════════════════════════════════╝');
console.log('');

(async () => {
  try {
    const { Archiver: ArchiverClass, ZipArchive } = await import('archiver');

    // 1. BUILD FRONTEND & BACKEND
    console.log('── [1/4] Building Frontend ─────────────────────────────');
    execSync('npm run build', { cwd: path.join(rootDir, 'frontend'), stdio: 'inherit' });

    console.log('\n── [2/4] Building Backend (Obfuscation) ────────────────');
    execSync('npm run build', { cwd: path.join(rootDir, 'backend'), stdio: 'inherit' });

    // 2. PREPARE TEMP FOLDER
    console.log('\n── [3/4] Menyiapkan File Patch ─────────────────────────');
    if (fs.existsSync(patchDir)) fs.rmSync(patchDir, { recursive: true, force: true });
    fs.mkdirSync(patchDir);
    fs.mkdirSync(path.join(patchDir, 'backend'));
    fs.mkdirSync(path.join(patchDir, 'frontend'));

    // Copy only compiled files and schema (no node_modules, no raw src)
    fs.cpSync(path.join(rootDir, 'backend', 'dist'), path.join(patchDir, 'backend', 'dist'), { recursive: true });
    fs.cpSync(path.join(rootDir, 'backend', 'prisma'), path.join(patchDir, 'backend', 'prisma'), { recursive: true });
    fs.cpSync(path.join(rootDir, 'backend', 'package.json'), path.join(patchDir, 'backend', 'package.json'));
    
    fs.cpSync(path.join(rootDir, 'frontend', 'dist'), path.join(patchDir, 'frontend', 'dist'), { recursive: true });

    // Pastikan app-config.js di dalam Patch_Update.zip untuk client default ke :5000
    // (dan backend/dist/index.js juga otomatis menyinkronkannya dengan PORT di backend/.env saat nyala)
    const patchAppCfgPath = path.join(patchDir, 'frontend', 'dist', 'app-config.js');
    if (fs.existsSync(patchAppCfgPath)) {
      const patchCfg = fs.readFileSync(patchAppCfgPath, 'utf8').replace(/(window\.location\.hostname\s*\+\s*":)\d+(")/, '$15000$2');
      fs.writeFileSync(patchAppCfgPath, patchCfg, 'utf8');
    }

    // Create frontend/package.json so `npm start` works on client side (listening on all LAN/Local IPs 0.0.0.0:5173)
    const frontendPkg = { name: "smart-attendance-client", version: "1.0.0", scripts: { start: "npx serve -s dist -l tcp://0.0.0.0:5173" } };
    fs.writeFileSync(path.join(patchDir, 'frontend', 'package.json'), JSON.stringify(frontendPkg, null, 2));

    // Copy GUI Launcher files (optional — for clients that prefer GUI mode)
    fs.copyFileSync(path.join(rootDir, 'app-launcher.js'), path.join(patchDir, 'app-launcher.js'));
    fs.copyFileSync(path.join(rootDir, 'launcher-ui.html'), path.join(patchDir, 'launcher-ui.html'));

    // Create START_APP.bat inside patch — MUST match client release pattern!
    // Uses direct backend+frontend start (not GUI launcher) for compatibility.
    const clientBatContent = `@echo off
title Smart Attendance Pro - Launcher
color 0A
echo ===================================================
echo    Smart Attendance Pro - Launcher
echo ===================================================
echo.

REM Check if .env exists
if not exist "backend\\.env" (
  echo [!] Konfigurasi belum dibuat!
  echo     Jalankan dulu: node setup-client.js
  echo.
  pause
  exit /b
)

cd backend
echo [1/4] Menginstall modul backend...
call npm install --production --quiet
echo [2/4] Menyiapkan database...
call npx prisma generate
call npx prisma db push
call node prisma/seed.js

cd ../frontend
echo [3/4] Menginstall modul frontend...
call npm install serve --quiet

cd ..
echo [4/4] Memulai sistem...
start "Backend - Smart Attendance Pro" cmd /k "cd backend && npm run start:prod"
start "Frontend - Smart Attendance Pro" cmd /k "cd frontend && npm start"

echo.
echo ===================================================
echo   Sistem berhasil dijalankan!
echo   Buka browser: http://localhost:5173
echo ===================================================
pause
`;
    fs.writeFileSync(path.join(patchDir, 'START_APP.bat'), clientBatContent);

    // Create optional START_GUI_LAUNCHER.bat (for clients who prefer GUI dashboard)
    const guiLauncherBat = `@echo off
title Smart Attendance Pro - GUI Launcher
color 0B
echo ===================================================
echo    Smart Attendance Pro - GUI Launcher
echo ===================================================
echo.

REM Check if .env exists
if not exist "backend\\.env" (
  echo [!] Konfigurasi belum dibuat!
  echo     Jalankan dulu: node setup-client.js
  echo.
  pause
  exit /b
)

cd backend
echo [1/3] Menginstall modul backend...
call npm install --production --quiet
echo [2/3] Menyiapkan database...
call npx prisma generate
call npx prisma db push
call node prisma/seed.js

cd ..
echo [3/3] Memulai GUI Launcher...
start "Smart Attendance Pro - GUI Launcher" /min cmd /c "node app-launcher.js"

echo.
echo ===================================================
echo   GUI Launcher berhasil dijalankan!
echo   Buka browser: http://localhost:8000
echo   Layanan dapat dikontrol dari jendela Launcher.
echo ===================================================
timeout /t 5 >nul
`;
    fs.writeFileSync(path.join(patchDir, 'START_GUI_LAUNCHER.bat'), guiLauncherBat);

    // Include AI Engine & Docker Compose for Face Recognition
    if (fs.existsSync(path.join(rootDir, 'ai_bridge'))) {
      fs.cpSync(path.join(rootDir, 'ai_bridge'), path.join(patchDir, 'ai_bridge'), { 
        recursive: true, 
        filter: (src) => !src.includes('__pycache__') && !src.includes('.git') && !src.includes('models') // Jangan bawa bobot model dalam patch
      });
    }
    if (fs.existsSync(path.join(rootDir, 'docker-compose.yml'))) {
      fs.cpSync(path.join(rootDir, 'docker-compose.yml'), path.join(patchDir, 'docker-compose.yml'));
    }

    // Create START_AI_ENGINE.bat in patch
    const aiBatContent = `@echo off
title Smart HRIS Platform - AI Engine Launcher
color 0E
echo ===================================================
echo    Smart HRIS Platform - AI Engine Launcher
echo ===================================================
echo.

docker -v >nul 2>&1
if %errorlevel% neq 0 (
  echo [ERROR] Docker tidak terdeteksi!
  echo         Silakan instal Docker Desktop terlebih dahulu untuk menggunakan AI.
  echo         Unduh: https://www.docker.com/products/docker-desktop/
  echo.
  pause
  exit /b
)

echo [✓] Docker terdeteksi. Menyalakan AI Face Recognition Engine...
echo     (Redis, MinIO, dan AI Engine akan berjalan di latar belakang)
echo.

docker-compose up -d --build ai-engine redis minio

echo.
echo ===================================================
echo   AI Face Recognition Engine berhasil dinyalakan!
echo   - AI Service   : http://localhost:8001/health
echo   - MinIO Console: http://localhost:9001 (user: minioadmin / pass: minioadmin123)
echo ===================================================
echo.
pause
`;
    fs.writeFileSync(path.join(patchDir, 'START_AI_ENGINE.bat'), aiBatContent);

    // Create STOP_AI_ENGINE.bat in patch
    const aiStopBatContent = `@echo off
title Smart HRIS Platform - AI Engine Stopper
color 0C
echo ===================================================
echo    Smart HRIS Platform - AI Engine Stopper
echo ===================================================
echo.
echo Menghentikan semua kontainer AI Face Recognition...
echo.
docker-compose down
echo.
echo ===================================================
echo   AI Face Recognition Engine berhasil dimatikan.
echo ===================================================
echo.
pause
`;
    fs.writeFileSync(path.join(patchDir, 'STOP_AI_ENGINE.bat'), aiStopBatContent);

    // Create PANDUAN_AKTIVASI_AI_CCTV.txt in patch
    const aiGuideContent = `══════════════════════════════════════════════════════════════════════
  🏢 SMART HRIS PLATFORM — PANDUAN AKTIVASI AI CCTV FACE RECOGNITION
══════════════════════════════════════════════════════════════════════

Fitur AI Face Recognition (pengenalan wajah melalui kamera CCTV) adalah
modul opsional yang membutuhkan spesifikasi hardware khusus dan Docker.

Langkah-langkah untuk mengaktifkannya di server klien:

1. PRASYARAT HARDWARE & SOFTWARE
   - Sistem Operasi: Windows 10/11 64-bit (Pro/Enterprise direkomendasikan).
   - RAM: Minimum 8 GB (16 GB direkomendasikan).
   - Processor: Intel Core i5/i7 Generasi 8 ke atas.
   - Perangkat Lunak: Wajib menginstal DOCKER DESKTOP.
     Unduh di: https://www.docker.com/products/docker-desktop/

2. MENYIAPKAN FILE MODEL (WEIGHTS)
   - Modul AI membutuhkan file bobot model pengenal wajah agar dapat mendeteksi wajah.
   - Masukkan file weights model Anda ke dalam folder:
     [direktori_aplikasi]/ai_bridge/models/
   - Pastikan model-model pendeteksi wajah (seperti FaceNet/Dlib weights) telah diletakkan di sana sebelum memulai service.

3. MENYALAKAN SERVICE AI
   - Pastikan aplikasi Docker Desktop sudah terbuka dan berjalan (indikator berwarna hijau).
   - Double-klik berkas "START_AI_ENGINE.bat" di folder utama aplikasi.
   - Program akan mengunduh dan membangun kontainer Docker (ai-engine, redis, dan minio).
   - Proses pertama kali membutuhkan koneksi internet untuk mengunduh base image Docker.

4. MENGHUBUNGKAN DENGAN APLIKASI UTAMA
   - Buka browser dan login ke web Smart HRIS Platform (http://localhost:5173).
   - Masuk ke menu Settings -> CCTV & Cameras.
   - Tambahkan IP kamera CCTV dan tentukan arah deteksi (Masuk/Keluar).
   - Indikator "AI Engine" di header dashboard Command Center akan otomatis berubah menjadi "Online".

══════════════════════════════════════════════════════════════════════
© 2026 Adam Rizky — Smart HRIS Platform
`;
    fs.writeFileSync(path.join(patchDir, 'PANDUAN_AKTIVASI_AI_CCTV.txt'), aiGuideContent);

    if (fs.existsSync(path.join(rootDir, 'reset-client-data.js'))) {
      fs.cpSync(path.join(rootDir, 'reset-client-data.js'), path.join(patchDir, 'reset-client-data.js'));
    }
    if (fs.existsSync(path.join(rootDir, 'Caddyfile.hris.example'))) {
      fs.cpSync(path.join(rootDir, 'Caddyfile.hris.example'), path.join(patchDir, 'Caddyfile.hris.example'));
    }
    if (fs.existsSync(path.join(rootDir, 'set-all-fingered.js'))) {
      fs.cpSync(path.join(rootDir, 'set-all-fingered.js'), path.join(patchDir, 'set-all-fingered.js'));
    }
    if (fs.existsSync(path.join(rootDir, 'cek-absen-pin.js'))) {
      fs.cpSync(path.join(rootDir, 'cek-absen-pin.js'), path.join(patchDir, 'cek-absen-pin.js'));
    }

    // 3. ZIP THE PATCH
    console.log('\n── [4/4] Membuat File ZIP (Patch_Update.zip) ───────────');
    const output = fs.createWriteStream(patchZipPath);
    const archive = new ZipArchive({ zlib: { level: 9 } });

    output.on('close', () => {
      // CLEANUP TEMP FOLDER
      if (fs.existsSync(patchDir)) fs.rmSync(patchDir, { recursive: true, force: true });
      
      const sizeMB = (archive.pointer() / 1024 / 1024).toFixed(2);
      console.log(`\n✅ Patch Berhasil Dibuat!`);
      console.log(`   File : Patch_Update.zip`);
      console.log(`   Size : ${sizeMB} MB`);
      console.log(`\n💡 CARA UPDATE KE CLIENT:`);
      console.log(`   1. Kirim file Patch_Update.zip ke komputer client.`);
      console.log(`   2. Matikan aplikasi di komputer client.`);
      console.log(`   3. Ekstrak ZIP tersebut, dan copy-paste menimpa folder instalasi lama.`);
      console.log(`   4. Jalankan aplikasi seperti biasa. Update selesai!\n`);
    });

    archive.on('error', (err) => { throw err; });
    archive.pipe(output);
    archive.directory(patchDir, false);
    archive.finalize();

  } catch (err) {
    console.error('\n❌ BUILD PATCH GAGAL:', err.message);
    if (fs.existsSync(patchDir)) fs.rmSync(patchDir, { recursive: true, force: true });
  }
})();
