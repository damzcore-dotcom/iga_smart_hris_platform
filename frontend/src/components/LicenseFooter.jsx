import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { ShieldCheck, ShieldAlert, Clock } from 'lucide-react';
import { settingsAPI } from '../services/api';

const LOCALE_MAP = { id: 'id-ID', en: 'en-US', ko: 'ko-KR', zh: 'zh-CN' };

const LicenseFooter = () => {
  const { t, i18n } = useTranslation();

  const { data: licenseRes } = useQuery({
    queryKey: ['licenseInfo'],
    queryFn: () => settingsAPI.getLicenseInfo?.(),
    staleTime: 5 * 60 * 1000,
    retry: false,
  });
  const license = licenseRes?.data || null;

  if (!license) return null;

  const locale = LOCALE_MAP[(i18n.language || 'id').slice(0, 2)] || 'id-ID';
  const formatDate = (dateStr) => {
    try {
      return new Date(dateStr).toLocaleDateString(locale, { day: 'numeric', month: 'long', year: 'numeric' });
    } catch { return dateStr; }
  };

  // Calculate days remaining
  const daysLeft = license.expiry ? Math.ceil((new Date(license.expiry) - new Date()) / (1000*60*60*24)) : 0;
  const isWarning = daysLeft > 0 && daysLeft <= 30;

  return (
    <div className={`flex items-center justify-center gap-2 py-2 px-4 text-[11px] font-medium select-none ${
      !license.valid || license.expired 
        ? 'bg-red-50 text-red-600 border-t border-red-100' 
        : isWarning 
          ? 'bg-amber-50 text-amber-700 border-t border-amber-100' 
          : 'bg-secondary text-foreground/50 border-t border-border'
    }`}>
      {!license.valid || license.expired ? (
        <>
          <ShieldAlert className="w-3.5 h-3.5" />
          <span>
            {license.expired
              ? t('licenseFooter.expired', { date: formatDate(license.expiry), defaultValue: `Lisensi kedaluwarsa (${formatDate(license.expiry)}) — Hubungi vendor` })
              : t('licenseFooter.invalid', { message: license.message || t('licenseFooter.invalidStatus', 'tidak valid'), defaultValue: `Lisensi ${license.message || 'tidak valid'} — Hubungi vendor` })}
          </span>
        </>
      ) : isWarning ? (
        <>
          <Clock className="w-3.5 h-3.5" />
          <span>{t('licenseFooter.expiringSoon', { date: formatDate(license.expiry), days: daysLeft, defaultValue: `Lisensi aktif sampai ${formatDate(license.expiry)} (${daysLeft} hari lagi) — Segera perpanjang` })}</span>
        </>
      ) : (
        <>
          <ShieldCheck className="w-3.5 h-3.5" />
          <span>{t('licenseFooter.activeUntil', { date: formatDate(license.expiry), defaultValue: `Lisensi aktif sampai ${formatDate(license.expiry)}` })}</span>
        </>
      )}
    </div>
  );
};

export default LicenseFooter;
