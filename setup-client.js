const readline = require('readline');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout
});

const ask = (question) => new Promise(resolve => rl.question(question, resolve));

const generateSecret = (length = 64) => crypto.randomBytes(length).toString('hex');

console.log('');
console.log('╔═══════════════════════════════════════════════════════╗');
console.log('║   🏢  SMART ATTENDANCE PRO — CLIENT SETUP WIZARD    ║');
console.log('║       Automated Deployment Configuration Tool        ║');
console.log('╚═══════════════════════════════════════════════════════╝');
console.log('');

(async () => {
  try {
    // ─── Step 1: Client Info ───
    console.log('── STEP 1: Informasi Klien ──────────────────────────────');
    const clientName = await ask('   Nama perusahaan klien : ');
    if (!clientName.trim()) { console.error('❌ Nama perusahaan wajib diisi!'); process.exit(1); }

    // ─── Step 2: Database ───
    console.log('\n── STEP 2: Konfigurasi Database ─────────────────────────');
    const dbHost = await ask('   Database host [localhost]  : ') || 'localhost';
    const dbPort = await ask('   Database port [5432]       : ') || '5432';
    const dbUser = await ask('   Database user [postgres]   : ') || 'postgres';
    const dbPass = await ask('   Database password          : ');
    const dbName = await ask('   Database name [smart_attendance] : ') || 'smart_attendance';

    if (!dbPass.trim()) { console.error('❌ Password database wajib diisi!'); process.exit(1); }

    const databaseUrl = `postgresql://${dbUser}:${dbPass}@${dbHost}:${dbPort}/${dbName}`;

    // ─── Step 3: Server ───
    console.log('\n── STEP 3: Konfigurasi Server ───────────────────────────');
    const serverPort = await ask('   Backend port [5050]        : ') || '5050';
    const corsOrigins = await ask('   Frontend URL(s) [http://localhost:5173] : ') || 'http://localhost:5173';
    console.log('   (Pisahkan dengan koma jika lebih dari satu, contoh: http://192.168.1.10:5173,https://app.client.com)');
    
    const frontendPort = await ask('   Frontend port [5173]       : ') || '5173';
    const apiUrl = await ask(`   Backend API URL [http://localhost:${serverPort}] : `) || `http://localhost:${serverPort}`;

    // ─── Read INITIAL_LICENSE_KEY from backend/.env.example ───
    let initialLicenseKey = '';
    let maxEmployees = '100';
    let licenseExpiry = '2027-12-31';

    const envExamplePath = path.join(__dirname, 'backend', '.env.example');
    if (fs.existsSync(envExamplePath)) {
      const exampleContent = fs.readFileSync(envExamplePath, 'utf8');
      const match = exampleContent.match(/^INITIAL_LICENSE_KEY="?([^"\r\n]+)"?/m);
      if (match) {
        initialLicenseKey = match[1];
        try {
          const [payloadB64] = initialLicenseKey.split('.');
          const payload = JSON.parse(Buffer.from(payloadB64, 'base64').toString('utf8'));
          if (payload.limit) maxEmployees = String(payload.limit);
          if (payload.expiry) licenseExpiry = payload.expiry;
        } catch (e) {
          // Fallback parsing error
        }
      }
    }

    // ─── Generate Secrets ───
    console.log('\n⏳ Generating unique security keys...');
    const jwtSecret = generateSecret(48);
    const jwtRefreshSecret = generateSecret(48);
    // Kunci bridge AI Engine ↔ Backend. Harus SAMA di backend/.env & .env root (docker-compose).
    const bridgeKey = generateSecret(32);
    // Backend & AI Engine berada di server yang sama; backend menghubungi AI via port host 8002.
    const aiEngineUrl = 'http://localhost:8002';

    // ─── Write backend/.env ───
    const envPath = path.join(__dirname, 'backend', '.env');
    const envContent = [
      `# ═══════════════════════════════════════════════════`,
      `# Smart Attendance Pro — Environment Configuration`,
      `# Client: ${clientName}`,
      `# Generated: ${new Date().toISOString()}`,
      `# ═══════════════════════════════════════════════════`,
      ``,
      `# Database`,
      `DATABASE_URL="${databaseUrl}"`,
      ``,
      `# Server`,
      `PORT=${serverPort}`,
      `CORS_ORIGINS="${corsOrigins}"`,
      ``,
      `# JWT Authentication (auto-generated — DO NOT SHARE)`,
      `JWT_SECRET="${jwtSecret}"`,
      `JWT_REFRESH_SECRET="${jwtRefreshSecret}"`,
      ``,
      `# License System (read from builder — DO NOT SHARE)`,
      `INITIAL_LICENSE_KEY="${initialLicenseKey}"`,
      ``,
      `# AI CCTV Face Recognition (auto-generated — harus sama dengan .env root)`,
      `INTERNAL_BRIDGE_KEY="${bridgeKey}"`,
      `AI_ENGINE_URL="${aiEngineUrl}"`,
      ``
    ].join('\n');

    fs.writeFileSync(envPath, envContent);

    // ─── Write ROOT .env (dibaca oleh docker-compose untuk AI Engine) ───
    // Wajib: INTERNAL_BRIDGE_KEY di sini di-mapping ke BRIDGE_API_KEY milik ai-engine,
    // dan HARUS identik dengan backend/.env agar autentikasi bridge lolos.
    const rootEnvPath = path.join(__dirname, '.env');
    const rootEnvContent = [
      `# ═══════════════════════════════════════════════════`,
      `# Smart Attendance Pro — Docker Compose Environment`,
      `# Client: ${clientName}`,
      `# Dibaca oleh docker-compose.yml untuk AI Engine, Redis, MinIO.`,
      `# ═══════════════════════════════════════════════════`,
      ``,
      `# Kunci bridge AI (WAJIB sama dengan backend/.env)`,
      `INTERNAL_BRIDGE_KEY=${bridgeKey}`,
      ``,
      `# Ambang kemiripan pengenalan wajah (kosong = pakai adaptif bawaan)`,
      `MIN_RECOGNITION_SCORE=`,
      ``,
      `# Perangkat AI: cpu atau cuda (butuh GPU NVIDIA)`,
      `AI_DEVICE=cpu`,
      ``,
      `# Kredensial MinIO (penyimpanan foto wajah)`,
      `MINIO_ACCESS_KEY=minioadmin`,
      `MINIO_SECRET_KEY=minioadmin123`,
      ``,
      `# Password PostgreSQL (hanya dipakai jika menjalankan Postgres via Docker)`,
      `POSTGRES_PASSWORD=postgres`,
      ``
    ].join('\n');
    fs.writeFileSync(rootEnvPath, rootEnvContent);

    // ─── Write frontend/dist/app-config.js (runtime config — dibaca browser) ───
    // Frontend sudah di-build (env Vite terkunci saat build), jadi konfigurasi URL
    // API dilakukan lewat file runtime ini, BUKAN frontend/.env.
    const appConfigPath = path.join(__dirname, 'frontend', 'dist', 'app-config.js');
    if (fs.existsSync(path.dirname(appConfigPath))) {
      const isLocalApi = apiUrl.includes('localhost') || apiUrl.includes('127.0.0.1');
      const apiExpr = isLocalApi
        ? `window.location.protocol + "//" + window.location.hostname + ":${serverPort}"`
        : `"${apiUrl}"`;
      const appConfigContent =
        `window.APP_CONFIG = {\n` +
        `  // Dibuat otomatis oleh setup-client.js untuk ${clientName}.\n` +
        `  // Mengikuti host browser secara dinamis agar bisa diakses via IP LAN / IP Publik.\n` +
        `  API_URL: ${apiExpr}\n` +
        `};\n`;
      fs.writeFileSync(appConfigPath, appConfigContent);
    }

    // ─── Write frontend/.env ───
    const frontendEnvPath = path.join(__dirname, 'frontend', '.env');
    const frontendEnvContent = [
      `# ═══════════════════════════════════════════════════`,
      `# Smart Attendance Pro — Frontend Configuration`,
      `# Client: ${clientName}`,
      `# Generated: ${new Date().toISOString()}`,
      `# ═══════════════════════════════════════════════════`,
      ``,
      `VITE_PORT=${frontendPort}`,
      `VITE_API_URL=${apiUrl}`,
      ``
    ].join('\n');

    fs.writeFileSync(frontendEnvPath, frontendEnvContent);

    // ─── Write license info ───
    const licensePath = path.join(__dirname, `LICENSE_KEY_${clientName.replace(/\s+/g, '_').toUpperCase()}.txt`);
    const licenseContent = [
      `═══════════════════════════════════════════════════`,
      `SMART ATTENDANCE PRO — LICENSE KEY`,
      `═══════════════════════════════════════════════════`,
      `Client        : ${clientName}`,
      `Max Employees : ${maxEmployees}`,
      `Expiry Date   : ${licenseExpiry}`,
      `Generated     : ${new Date().toISOString()}`,
      `═══════════════════════════════════════════════════`,
      ``,
      `LICENSE KEY:`,
      initialLicenseKey,
      ``,
      `═══════════════════════════════════════════════════`,
      `Masukkan key di atas ke menu Settings → License`,
      `pada aplikasi Smart Attendance Pro.`,
      `═══════════════════════════════════════════════════`,
      ``
    ].join('\n');

    fs.writeFileSync(licensePath, licenseContent);

    // ─── Summary ───
    console.log('');
    console.log('╔═══════════════════════════════════════════════════════╗');
    console.log('║            ✅  SETUP BERHASIL!                       ║');
    console.log('╠═══════════════════════════════════════════════════════╣');
    console.log(`║  Client      : ${clientName.padEnd(39)}║`);
    console.log(`║  Database    : ${dbHost}:${dbPort}/${dbName}`.padEnd(56) + '║');
    console.log(`║  Backend Port: ${serverPort.padEnd(39)}║`);
    console.log(`║  Frontnd Port: ${frontendPort.padEnd(39)}║`);
    console.log(`║  API URL     : ${apiUrl.substring(0, 39).padEnd(39)}║`);
    console.log(`║  CORS        : ${corsOrigins.substring(0, 39).padEnd(39)}║`);
    console.log(`║  Max Employees: ${maxEmployees.padEnd(38)}║`);
    console.log(`║  License Exp : ${licenseExpiry.padEnd(39)}║`);
    console.log('╠═══════════════════════════════════════════════════════╣');
    console.log('║  Files generated:                                    ║');
    console.log('║  📄 backend/.env           (server configuration)    ║');
    console.log('║  📄 .env (root)            (docker AI config)        ║');
    console.log('║  📄 frontend/dist/app-config.js (URL API runtime)    ║');
    console.log(`║  🔑 LICENSE_KEY_*.txt       (license key for client)  ║`);
    console.log('╠═══════════════════════════════════════════════════════╣');
    console.log('║  NEXT STEPS (gunakan CMD, bukan PowerShell):        ║');
    console.log('║                                                      ║');
    console.log('║  Backend:                                            ║');
    console.log('║  1. cd backend                                      ║');
    console.log('║  2. npm install                                     ║');
    console.log('║  3. npx prisma db push                              ║');
    console.log('║  4. node prisma/seed.js (jika database baru)        ║');
    console.log('║                                                      ║');
    console.log('║  Frontend (buka CMD baru):                           ║');
    console.log('║  5. cd frontend                                     ║');
    console.log('║  6. npm install                                     ║');
    console.log('║                                                      ║');
    console.log('║  Jalankan sistem:                                    ║');
    console.log('║  7. Klik START_APP.bat                               ║');
    console.log('║  8. Buka http://localhost:5173                       ║');
    console.log('║  9. Login: admin / admin123                          ║');
    console.log('║ 10. Settings → masukkan License Key                  ║');
    console.log('╚═══════════════════════════════════════════════════════╝');
    console.log('');
    console.log('⚠️  PENTING: Jangan bagikan file .env ke siapapun!');
    console.log('    Setiap klien memiliki secret unik yang berbeda.');
    console.log('    Gunakan CMD (Command Prompt), bukan PowerShell.\n');

  } catch (err) {
    console.error('❌ Error:', err.message);
  } finally {
    rl.close();
  }
})();
