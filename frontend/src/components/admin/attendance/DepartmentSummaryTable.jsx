import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Building2, ChevronDown, ChevronUp, Users, ArrowUpRight, Check } from 'lucide-react';

const DepartmentSummaryTable = ({
  deptSummary = [],
  selectedDepts = [],
  onSelectDept,
  isLoading = false
}) => {
  const { t } = useTranslation();
  const [isExpanded, setIsExpanded] = useState(false);

  if (!deptSummary || deptSummary.length === 0) {
    return null;
  }

  // Display top 5 or all if expanded
  const displayList = isExpanded ? deptSummary : deptSummary.slice(0, 5);

  const getRateColor = (rate) => {
    if (rate >= 90) return 'text-emerald-600 bg-emerald-500';
    if (rate >= 75) return 'text-amber-600 bg-amber-500';
    return 'text-rose-600 bg-rose-500';
  };

  const isDeptActive = (deptName) => {
    if (!selectedDepts) return false;
    const target = String(deptName).trim().toUpperCase();
    if (Array.isArray(selectedDepts)) {
      return selectedDepts.some(d => String(d).trim().toUpperCase() === target);
    }
    return String(selectedDepts).split(',').map(s => s.trim().toUpperCase()).includes(target);
  };

  return (
    <div className="bg-card border border-border rounded-2xl p-5 shadow-xs transition-all">
      {/* Header */}
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-blue-50 dark:bg-blue-950/60 flex items-center justify-center text-blue-600">
            <Building2 className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-xs font-bold text-foreground uppercase tracking-wider flex items-center gap-2">
              {t('attendancePage.deptSummaryTitle', 'Ringkasan Kehadiran Per Departemen')}
              <span className="text-[10px] font-semibold text-foreground/50 lowercase bg-secondary px-2 py-0.5 rounded-full">
                {deptSummary.length} {t('attendancePage.departmentsCount', 'departemen')}
              </span>
            </h3>
            <p className="text-[10px] text-foreground/50 font-medium">
              {t('attendancePage.deptSummaryHint', 'Klik salah satu departemen untuk menerapkan filter langsung')}
            </p>
          </div>
        </div>

        {deptSummary.length > 5 && (
          <button
            type="button"
            onClick={() => setIsExpanded(!isExpanded)}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-blue-600 hover:text-blue-700 bg-blue-50 hover:bg-blue-100/70 dark:bg-blue-950/40 dark:hover:bg-blue-900/50 rounded-xl transition-all cursor-pointer"
          >
            <span>{isExpanded ? t('common.showLess', 'Tampilkan Lebih Sedikit') : t('common.viewAllCount', { count: deptSummary.length, defaultValue: `Lihat Semua (${deptSummary.length})` })}</span>
            {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        )}
      </div>

      {/* Table */}
      <div className="overflow-x-auto custom-scrollbar">
        <table className="w-full text-left whitespace-nowrap text-xs">
          <thead>
            <tr className="border-b border-border text-[9px] font-bold text-foreground/50 uppercase tracking-wider">
              <th className="py-2.5 px-3">{t('attendancePage.department', 'Departemen')}</th>
              <th className="py-2.5 px-3 text-center">{t('common.employees', 'Karyawan')}</th>
              <th className="py-2.5 px-3 text-center text-emerald-600" title={t('attendancePage.presentFormulaHint', 'Hadir Tepat + Terlambat + Dinas')}>{t('attendancePage.kpiPresent', 'Hadir')}</th>
              <th className="py-2.5 px-3 text-center text-amber-600">{t('attendancePage.kpiLate', 'Terlambat')}</th>
              <th className="py-2.5 px-3 text-center text-orange-600">{t('attendancePage.kpiIncomplete', 'Tdk Lengkap')}</th>
              <th className="py-2.5 px-3 text-center text-rose-600">{t('attendancePage.kpiAbsent', 'Alpa')}</th>
              <th className="py-2.5 px-3 text-center text-purple-600">{t('attendancePage.leaveSickPermitShort', 'Cuti / Izin / Sakit')}</th>
              <th className="py-2.5 px-3 text-left w-52">{t('attendancePage.attendanceRate', 'Tingkat Kehadiran')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/60">
            {displayList.map((d) => {
              const active = isDeptActive(d.name);
              const otherLeaves = (d.cuti || 0) + (d.izin || 0) + (d.sakit || 0);
              const rateVal = Math.min(100, Math.max(0, d.rate ?? 0));
              const barColorClass = getRateColor(rateVal);

              return (
                <tr
                  key={d.name}
                  onClick={() => onSelectDept?.(d.name)}
                  className={`group cursor-pointer transition-all ${
                    active
                      ? 'bg-blue-50/80 dark:bg-blue-950/40 font-bold'
                      : 'hover:bg-secondary/60'
                  }`}
                  title={t('attendancePage.clickToFilterDept', { dept: d.name, defaultValue: `Klik untuk filter departemen ${d.name}` })}
                >
                  <td className="py-3 px-3">
                    <div className="flex items-center gap-2">
                      <div
                        className={`w-5 h-5 rounded-md flex items-center justify-center transition-all ${
                          active
                            ? 'bg-blue-600 text-white'
                            : 'bg-secondary text-foreground/50 group-hover:bg-blue-50 group-hover:text-blue-600'
                        }`}
                      >
                        {active ? (
                          <Check className="w-3 h-3 stroke-[3]" />
                        ) : (
                          <Building2 className="w-3 h-3" />
                        )}
                      </div>
                      <span className={`uppercase font-bold tracking-tight text-[11px] ${active ? 'text-blue-600' : 'text-foreground'}`}>
                        {d.name}
                      </span>
                      {active && (
                        <span className="text-[9px] font-bold text-blue-600 bg-blue-100/70 dark:bg-blue-900/50 px-1.5 py-0.2 rounded-md">
                          {t('common.activeFilterBadge', 'Filter Aktif')}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="py-3 px-3 text-center font-semibold text-foreground/70">
                    <span className="inline-flex items-center gap-1">
                      <Users className="w-3 h-3 text-foreground/40" />
                      {d.employeeCount ?? '-'}
                    </span>
                  </td>
                  <td className="py-3 px-3 text-center font-bold text-emerald-600">
                    {d.hadir || 0}
                  </td>
                  <td className="py-3 px-3 text-center font-bold text-amber-600">
                    {d.telat || 0}
                  </td>
                  <td className="py-3 px-3 text-center font-bold text-orange-600">
                    {d.mangkir || 0}
                  </td>
                  <td className="py-3 px-3 text-center font-bold text-rose-600">
                    {d.alpa || 0}
                  </td>
                  <td className="py-3 px-3 text-center font-semibold text-purple-600">
                    {otherLeaves}
                  </td>
                  <td className="py-3 px-3">
                    <div className="flex items-center gap-3">
                      <div className="flex-1 h-2 bg-secondary rounded-full overflow-hidden border border-border/50">
                        <div
                          className={`h-full rounded-full transition-all duration-500 ${barColorClass.split(' ')[1]}`}
                          style={{ width: `${rateVal}%` }}
                        />
                      </div>
                      <span className={`text-[11px] font-black tabular-nums w-10 text-right ${barColorClass.split(' ')[0]}`}>
                        {rateVal}%
                      </span>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export default DepartmentSummaryTable;
