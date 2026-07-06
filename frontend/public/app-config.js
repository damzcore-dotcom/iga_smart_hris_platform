window.APP_CONFIG = {
  // Konfigurasi runtime URL backend. Nilai ini ditimpa otomatis oleh setup-client.js
  // saat deployment. Bisa juga diedit manual di dist/app-config.js jika IP/port berubah.
  // Default: backend berada di host yang sama dengan frontend, port 5000.
  API_URL: window.location.protocol + "//" + window.location.hostname + ":5050"
};
