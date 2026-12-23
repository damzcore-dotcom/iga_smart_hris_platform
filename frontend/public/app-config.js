window.APP_CONFIG = {
  // Konfigurasi runtime URL backend.
  // - Saat diakses lewat domain HTTPS / Caddy (tanpa port 5173/5174/5175): gunakan origin langsung (reverse proxy /api -> backend).
  // - Saat diakses lokal/LAN lewat port 5173/5174/5175: arahkan ke port backend (otomatis disinkronkan saat startup).
  API_URL: (window.location.port === '5173' || window.location.port === '5174' || window.location.port === '5175')
    ? window.location.protocol + "//" + window.location.hostname + ":5050"
    : window.location.origin
};
