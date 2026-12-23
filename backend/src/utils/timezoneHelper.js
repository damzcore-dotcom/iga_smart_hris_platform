/**
 * Timezone Helper for Asia/Jakarta (UTC+7, WIB)
 * Central standard for calendar dates and time formatting.
 */

const JAKARTA_TZ = 'Asia/Jakarta';

const _jakartaDateFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: JAKARTA_TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit'
});

const _jakartaTimePartsFmt = new Intl.DateTimeFormat('en-US', {
  timeZone: JAKARTA_TZ,
  hour12: false,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  weekday: 'short'
});

const _weekdayMap = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

/**
 * Convert any Date or date string to 'YYYY-MM-DD' in Asia/Jakarta.
 * Never use toISOString().split('T')[0] for Jakarta business dates!
 * @param {Date|string|number} date
 * @returns {string} 'YYYY-MM-DD'
 */
function toJakartaDateString(date) {
  if (!date) return '';
  if (typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date.trim())) {
    return date.trim();
  }
  const d = date instanceof Date ? date : new Date(date);
  if (isNaN(d.getTime())) return '';
  return _jakartaDateFmt.format(d);
}

/**
 * Get date parts in Asia/Jakarta (year, month 1-12, day 1-31, hour 0-23, minute 0-59, second 0-59, weekday 0-6).
 * @param {Date|string|number} [date] defaults to current time
 */
function getJakartaParts(date) {
  const d = date ? (date instanceof Date ? date : new Date(date)) : new Date();
  const map = {};
  for (const p of _jakartaTimePartsFmt.formatToParts(d)) {
    map[p.type] = p.value;
  }
  let hour = parseInt(map.hour, 10);
  if (hour === 24) hour = 0;
  return {
    year: parseInt(map.year, 10),
    month: parseInt(map.month, 10),
    day: parseInt(map.day, 10),
    hour,
    minute: parseInt(map.minute, 10),
    second: parseInt(map.second, 10),
    weekday: _weekdayMap[map.weekday] ?? d.getDay(),
  };
}

/**
 * Get today's date in Asia/Jakarta as 'YYYY-MM-DD'.
 * @returns {string} 'YYYY-MM-DD'
 */
function getJakartaTodayString() {
  return _jakartaDateFmt.format(new Date());
}

/**
 * Get start of month string 'YYYY-MM-01' in Asia/Jakarta.
 * @param {number|string} year
 * @param {number|string} month 1-12
 * @returns {string} 'YYYY-MM-01'
 */
function startOfMonthJakarta(year, month) {
  const y = parseInt(year, 10);
  const m = parseInt(month, 10);
  return `${y}-${String(m).padStart(2, '0')}-01`;
}

/**
 * Get end of month string 'YYYY-MM-DD' in Asia/Jakarta.
 * @param {number|string} year
 * @param {number|string} month 1-12
 * @returns {string} 'YYYY-MM-DD'
 */
function endOfMonthJakarta(year, month) {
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
function eachDateInRange(startDateStr, endDateStr) {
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
 * Parse 'YYYY-MM-DD' into a UTC midnight Date object for Prisma queries.
 * @param {string} dateStr 'YYYY-MM-DD'
 * @returns {Date}
 */
function parseJakartaDate(dateStr) {
  if (!dateStr) return null;
  const str = toJakartaDateString(dateStr);
  const [y, m, d] = str.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 0, 0, 0, 0));
}

module.exports = {
  JAKARTA_TZ,
  toJakartaDateString,
  getJakartaParts,
  getJakartaTodayString,
  startOfMonthJakarta,
  endOfMonthJakarta,
  eachDateInRange,
  parseJakartaDate,
};
