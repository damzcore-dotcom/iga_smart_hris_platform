/**
 * Date and Timezone Utilities for Asia/Jakarta (UTC+7, WIB)
 * Shared frontend single source of truth for date calculations and formatting.
 */

export const JAKARTA_TZ = 'Asia/Jakarta';

const jakartaDateFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: JAKARTA_TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit'
});

const INDO_ENG_MONTH_MAP = {
  jan: '01', januari: '01', january: '01',
  feb: '02', februari: '02', february: '02',
  mar: '03', maret: '03', march: '03',
  apr: '04', april: '04',
  mei: '05', may: '05',
  jun: '06', juni: '06', june: '06',
  jul: '07', juli: '07', july: '07',
  agu: '08', agt: '08', agustus: '08', aug: '08', august: '08',
  sep: '09', sept: '09', september: '09',
  okt: '10', oktober: '10', oct: '10', october: '10',
  nov: '11', nop: '11', november: '11', nopember: '11',
  des: '12', desember: '12', dec: '12', december: '12'
};

/**
 * Format any Date, ISO string, Indonesian/English display date, or timestamp to 'YYYY-MM-DD' in Asia/Jakarta.
 * Never use toISOString().split('T')[0] for business calendar dates!
 * @param {Date|string|number} date
 * @returns {string} 'YYYY-MM-DD'
 */
export function toJakartaDateString(date) {
  if (!date) return '';
  if (typeof date === 'string') {
    const trimmed = date.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      return trimmed;
    }
    // Match Indonesian/English day-first format e.g. "31 Okt 2026" or "31 Oktober 2026"
    const dmyMatch = trimmed.match(/^(\d{1,2})\s+([A-Za-z]+)\.?,?\s+(\d{4})$/);
    if (dmyMatch) {
      const day = String(parseInt(dmyMatch[1], 10)).padStart(2, '0');
      const month = INDO_ENG_MONTH_MAP[dmyMatch[2].toLowerCase()];
      if (month) return `${dmyMatch[3]}-${month}-${day}`;
    }
    // Match English month-first format e.g. "Oct 31, 2026"
    const mdyMatch = trimmed.match(/^([A-Za-z]+)\.?\s+(\d{1,2}),?\s+(\d{4})$/);
    if (mdyMatch) {
      const month = INDO_ENG_MONTH_MAP[mdyMatch[1].toLowerCase()];
      const day = String(parseInt(mdyMatch[2], 10)).padStart(2, '0');
      if (month) return `${mdyMatch[3]}-${month}-${day}`;
    }
  }
  const d = date instanceof Date ? date : new Date(date);
  if (isNaN(d.getTime())) return '';
  return jakartaDateFormatter.format(d);
}

/**
 * Get today's date string 'YYYY-MM-DD' in Asia/Jakarta.
 * @returns {string}
 */
export function getJakartaTodayString() {
  return jakartaDateFormatter.format(new Date());
}

/**
 * Get start of month 'YYYY-MM-01' in Asia/Jakarta.
 * @param {number|string} year
 * @param {number|string} month 1-12
 * @returns {string} 'YYYY-MM-01'
 */
export function startOfMonthJakarta(year, month) {
  const y = parseInt(year, 10);
  const m = parseInt(month, 10);
  return `${y}-${String(m).padStart(2, '0')}-01`;
}

/**
 * Get end of month 'YYYY-MM-DD' in Asia/Jakarta.
 * @param {number|string} year
 * @param {number|string} month 1-12
 * @returns {string} 'YYYY-MM-DD'
 */
export function endOfMonthJakarta(year, month) {
  const y = parseInt(year, 10);
  const m = parseInt(month, 10);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
}

/**
 * Generate array of 'YYYY-MM-DD' strings for each date in range inclusive.
 * @param {string} startDateStr 'YYYY-MM-DD'
 * @param {string} endDateStr 'YYYY-MM-DD'
 * @returns {string[]}
 */
export function eachDateInRange(startDateStr, endDateStr) {
  const sStr = toJakartaDateString(startDateStr);
  const eStr = toJakartaDateString(endDateStr);
  if (!sStr || !eStr) return [];

  const [sY, sM, sD] = sStr.split('-').map(Number);
  const [eY, eM, eD] = eStr.split('-').map(Number);

  const start = new Date(Date.UTC(sY, sM - 1, sD));
  const end = new Date(Date.UTC(eY, eM - 1, eD));
  if (end < start) return [];

  const results = [];
  const cur = new Date(start);
  while (cur <= end) {
    const y = cur.getUTCFullYear();
    const m = String(cur.getUTCMonth() + 1).padStart(2, '0');
    const d = String(cur.getUTCDate()).padStart(2, '0');
    results.push(`${y}-${m}-${d}`);
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return results;
}

/**
 * Format a date string or Date object for UI display in Indonesian or English.
 * @param {Date|string} date
 * @param {string} [locale='id-ID']
 * @param {object} [options]
 * @returns {string}
 */
export function formatJakartaDate(date, locale = 'id-ID', options = {}) {
  if (!date) return '-';
  const str = toJakartaDateString(date);
  if (!str) return '-';
  const [y, m, d] = str.split('-').map(Number);
  // Create midday UTC date to avoid timezone shift during formatting
  const utcDate = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  
  const defaultOpts = {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
    ...options
  };

  return utcDate.toLocaleDateString(locale, defaultOpts);
}

/**
 * Format a time for display in 24h format (HH:mm:ss or HH:mm) in Asia/Jakarta.
 * @param {Date|string} time
 * @param {boolean} [includeSeconds=true]
 * @returns {string}
 */
export function formatJakartaTime(time, includeSeconds = true) {
  if (!time || time === '--:--' || time === '-- : --' || time === '-') return '-- : --';
  const d = time instanceof Date ? time : new Date(time);
  if (isNaN(d.getTime())) return String(time);
  return d.toLocaleTimeString('en-GB', {
    timeZone: JAKARTA_TZ,
    hour: '2-digit',
    minute: '2-digit',
    second: includeSeconds ? '2-digit' : undefined,
    hour12: false
  });
}
