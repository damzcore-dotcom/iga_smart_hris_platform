import { useTranslation } from 'react-i18next';
import { STATUS_CATEGORY, normalizeStatusCategory, getIncompleteSubtype } from '../../utils/statusUtils';

/**
 * Standard StatusBadge based on U.2 design tokens
 * Displays Letter Code + Color + Text Label
 */
const STATUS_CONFIG = {
  [STATUS_CATEGORY.HADIR]: {
    code: 'H',
    label: 'Hadir',
    textColor: 'text-emerald-700 dark:text-emerald-300',
    bgColor: 'bg-emerald-50 dark:bg-emerald-950/50',
    borderColor: 'border-emerald-200 dark:border-emerald-800',
    codeBg: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200',
    description: 'Hadir tepat waktu'
  },
  [STATUS_CATEGORY.TERLAMBAT]: {
    code: 'T',
    label: 'Terlambat',
    textColor: 'text-amber-700 dark:text-amber-300',
    bgColor: 'bg-amber-50 dark:bg-amber-950/50',
    borderColor: 'border-amber-200 dark:border-amber-800',
    codeBg: 'bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-200',
    description: 'Hadir melebihi jam masuk jadwal'
  },
  [STATUS_CATEGORY.TIDAK_LENGKAP]: {
    code: 'TM',
    label: 'Tidak Lengkap',
    textColor: 'text-orange-700 dark:text-orange-300',
    bgColor: 'bg-orange-50 dark:bg-orange-950/50',
    borderColor: 'border-orange-200 dark:border-orange-800',
    codeBg: 'bg-orange-100 text-orange-800 dark:bg-orange-900 dark:text-orange-200',
    description: 'Scan tidak lengkap (masuk tanpa pulang atau sebaliknya)'
  },
  [STATUS_CATEGORY.ALPA]: {
    code: 'A',
    label: 'Alpa',
    textColor: 'text-rose-700 dark:text-rose-300',
    bgColor: 'bg-rose-50 dark:bg-rose-950/50',
    borderColor: 'border-rose-200 dark:border-rose-800',
    codeBg: 'bg-rose-100 text-rose-800 dark:bg-rose-900 dark:text-rose-200',
    description: 'Hari kerja tanpa scan dan tanpa keterangan'
  },
  [STATUS_CATEGORY.SAKIT]: {
    code: 'S',
    label: 'Sakit',
    textColor: 'text-sky-700 dark:text-sky-300',
    bgColor: 'bg-sky-50 dark:bg-sky-950/50',
    borderColor: 'border-sky-200 dark:border-sky-800',
    codeBg: 'bg-sky-100 text-sky-800 dark:bg-sky-900 dark:text-sky-200',
    description: 'Sakit (dengan surat/keterangan)'
  },
  [STATUS_CATEGORY.IZIN]: {
    code: 'I',
    label: 'Izin',
    textColor: 'text-blue-700 dark:text-blue-300',
    bgColor: 'bg-blue-50 dark:bg-blue-950/50',
    borderColor: 'border-blue-200 dark:border-blue-800',
    codeBg: 'bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200',
    description: 'Izin meninggalkan pekerjaan'
  },
  [STATUS_CATEGORY.CUTI]: {
    code: 'C',
    label: 'Cuti',
    textColor: 'text-purple-700 dark:text-purple-300',
    bgColor: 'bg-purple-50 dark:bg-purple-950/50',
    borderColor: 'border-purple-200 dark:border-purple-800',
    codeBg: 'bg-purple-100 text-purple-800 dark:bg-purple-900 dark:text-purple-200',
    description: 'Cuti tahunan / melahirkan / khusus'
  },
  [STATUS_CATEGORY.DINAS]: {
    code: 'D',
    label: 'Dinas',
    textColor: 'text-teal-700 dark:text-teal-300',
    bgColor: 'bg-teal-50 dark:bg-teal-950/50',
    borderColor: 'border-teal-200 dark:border-teal-800',
    codeBg: 'bg-teal-100 text-teal-800 dark:bg-teal-900 dark:text-teal-200',
    description: 'Tugas perjalanan dinas'
  },
  [STATUS_CATEGORY.LIBUR]: {
    code: 'L',
    label: 'Libur',
    textColor: 'text-slate-600 dark:text-slate-400',
    bgColor: 'bg-slate-100 dark:bg-slate-800/60',
    borderColor: 'border-slate-200 dark:border-slate-700',
    codeBg: 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-300',
    description: 'Hari libur resmi / off schedule'
  },
  [STATUS_CATEGORY.BELUM_ABSEN]: {
    code: '?',
    label: 'Belum Absen',
    textColor: 'text-slate-500 dark:text-slate-400',
    bgColor: 'bg-card',
    borderColor: 'border-dashed border-slate-300 dark:border-slate-600',
    codeBg: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400',
    description: 'Shift hari ini belum selesai'
  },
  [STATUS_CATEGORY.BELUM_JOIN]: {
    code: '-',
    label: 'Belum Masuk',
    textColor: 'text-slate-400 dark:text-slate-500',
    bgColor: 'bg-secondary/40',
    borderColor: 'border-border',
    codeBg: 'bg-secondary text-foreground/40',
    description: 'Sebelum tanggal bergabung (joinDate)'
  },
  [STATUS_CATEGORY.SUDAH_KELUAR]: {
    code: '-',
    label: 'Sudah Keluar',
    textColor: 'text-slate-400 dark:text-slate-500',
    bgColor: 'bg-secondary/40',
    borderColor: 'border-border',
    codeBg: 'bg-secondary text-foreground/40',
    description: 'Setelah tanggal keluar (terminationDate)'
  }
};

const StatusBadge = ({ row, status, statusCategory, size = 'md', className = '' }) => {
  const { t } = useTranslation();
  const category = statusCategory || (row ? normalizeStatusCategory(row) : (status ? normalizeStatusCategory({ status }) : STATUS_CATEGORY.ALPA));
  const config = STATUS_CONFIG[category] || {
    code: '?',
    label: row?.status || status || t('common.unknown', 'Unknown'),
    textColor: 'text-foreground/70',
    bgColor: 'bg-secondary',
    borderColor: 'border-border',
    codeBg: 'bg-secondary text-foreground/60',
    description: ''
  };

  let translatedLabel = STATUS_CONFIG[category]
    ? t(`attendanceStatuses.${category}.label`, config.label)
    : config.label;
  let translatedDesc = STATUS_CONFIG[category]
    ? t(`attendanceStatuses.${category}.description`, config.description)
    : config.description;

  if (category === STATUS_CATEGORY.TIDAK_LENGKAP && row) {
    const subtype = getIncompleteSubtype(row);
    if (subtype === 'FORGOT_IN') {
      translatedLabel = t('attendanceStatuses.TIDAK_LENGKAP.forgotCheckIn', 'Lupa Finger Masuk');
      translatedDesc = t('attendanceStatuses.TIDAK_LENGKAP.forgotCheckInDesc', 'Hanya tercatat finger keluar (tidak ada finger masuk)');
    } else if (subtype === 'FORGOT_OUT') {
      translatedLabel = t('attendanceStatuses.TIDAK_LENGKAP.forgotCheckOut', 'Lupa Finger Keluar');
      translatedDesc = t('attendanceStatuses.TIDAK_LENGKAP.forgotCheckOutDesc', 'Hanya tercatat finger masuk (tidak ada finger keluar)');
    }
  }

  const isSmall = size === 'sm';

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border font-bold uppercase tracking-wider transition-all shadow-2xs ${config.bgColor} ${config.borderColor} ${config.textColor} ${
        isSmall ? 'px-1.5 py-0.5 text-[8px]' : 'px-2.5 py-1 text-[9px]'
      } ${className}`}
      title={translatedDesc || translatedLabel}
    >
      <span className={`inline-block px-1 py-0.2 rounded font-black text-[8px] leading-tight ${config.codeBg}`}>
        {config.code}
      </span>
      <span>{translatedLabel}</span>
    </span>
  );
};

export default StatusBadge;
export { STATUS_CONFIG };
