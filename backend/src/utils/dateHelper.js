/**
 * Date helper utilities for consistent timezone handling (Asia/Jakarta, UTC+7).
 * All calendar dates in the system use UTC midnight representing the WIB calendar date.
 */

const {
  JAKARTA_TZ,
  toJakartaDateString,
  getJakartaParts,
  getJakartaTodayString,
  startOfMonthJakarta,
  endOfMonthJakarta,
  eachDateInRange,
  parseJakartaDate,
} = require('./timezoneHelper');

/**
 * Convert a Date or YYYY-MM-DD string to UTC midnight representing its Asia/Jakarta calendar date.
 * Immune to server/container process timezone.
 * @param {Date|string} localDate
 * @returns {Date} UTC midnight date
 */
function toUTCMidnight(localDate) {
  if (typeof localDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(localDate.trim())) {
    return parseUTCDate(localDate.trim());
  }
  const p = getJakartaParts(localDate instanceof Date ? localDate : new Date(localDate));
  return new Date(Date.UTC(p.year, p.month - 1, p.day, 0, 0, 0, 0));
}

/**
 * Parse a date string (YYYY-MM-DD) to UTC midnight Date.
 * @param {string} dateStr
 * @returns {Date}
 */
function parseUTCDate(dateStr) {
  const [y, m, d] = String(dateStr).trim().slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 0, 0, 0, 0));
}

/**
 * Get UTC midnight for "today" in Asia/Jakarta (WIB).
 * @returns {Date}
 */
function getUTCToday() {
  const p = getJakartaParts(new Date());
  return new Date(Date.UTC(p.year, p.month - 1, p.day, 0, 0, 0, 0));
}

/**
 * Get UTC midnight for "yesterday" in Asia/Jakarta (WIB).
 * @returns {Date}
 */
function getUTCYesterday() {
  const p = getJakartaParts(new Date());
  return new Date(Date.UTC(p.year, p.month - 1, p.day - 1, 0, 0, 0, 0));
}

/**
 * Get start of week (Monday) in Asia/Jakarta as UTC midnight.
 * @param {Date} [localDate] defaults to now
 * @returns {Date}
 */
function getUTCStartOfWeek(localDate) {
  const p = getJakartaParts(localDate || new Date());
  const utcDay = new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay();
  const diff = p.day - (utcDay === 0 ? 6 : utcDay - 1);
  return new Date(Date.UTC(p.year, p.month - 1, diff, 0, 0, 0, 0));
}

/**
 * Get start of month in Asia/Jakarta as UTC midnight.
 * @param {Date} [localDate] defaults to now
 * @returns {Date}
 */
function getUTCStartOfMonth(localDate) {
  const p = getJakartaParts(localDate || new Date());
  return new Date(Date.UTC(p.year, p.month - 1, 1, 0, 0, 0, 0));
}

/**
 * Get end of day (23:59:59.999) in UTC for a given date.
 * @param {Date} utcDate
 * @returns {Date}
 */
function getUTCEndOfDay(utcDate) {
  const d = new Date(utcDate);
  d.setUTCHours(23, 59, 59, 999);
  return d;
}

/** Valid attendance statuses */
const VALID_STATUSES = ['PRESENT', 'LATE', 'ABSENT', 'MANGKIR', 'SAKIT', 'IZIN', 'CUTI', 'HOLIDAY', 'HALF_DAY', 'EARLY_DEPARTURE'];

/** Default mangkir penalty in minutes — should eventually be read from Settings */
const MANGKIR_PENALTY_MINUTES = 30;

module.exports = {
  toUTCMidnight,
  parseUTCDate,
  getUTCToday,
  getUTCYesterday,
  getUTCStartOfWeek,
  getUTCStartOfMonth,
  getUTCEndOfDay,
  VALID_STATUSES,
  MANGKIR_PENALTY_MINUTES,
  JAKARTA_TZ,
  toJakartaDateString,
  getJakartaParts,
  getJakartaTodayString,
  startOfMonthJakarta,
  endOfMonthJakarta,
  eachDateInRange,
  parseJakartaDate,
};

