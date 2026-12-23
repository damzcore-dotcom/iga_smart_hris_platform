import { useState, useMemo } from 'react';
import { 
  CalendarDays, 
  ChevronLeft, 
  ChevronRight, 
  ArrowLeft,
  Loader2,
  Clock
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { authAPI, calendarAPI, scheduleAPI } from '../../services/api';
import { toJakartaDateString } from '../../utils/dateUtils';

const Calendar = () => {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const today = new Date();
  const [currentMonth, setCurrentMonth] = useState(today.getMonth());
  const [currentYear, setCurrentYear] = useState(today.getFullYear());

  const DAYS = useMemo(() => {
    const locale = i18n.language || 'id-ID';
    const formatter = new Intl.DateTimeFormat(locale, { weekday: 'short' });
    return Array.from({ length: 7 }, (_, i) => {
      const date = new Date(Date.UTC(2023, 0, 1 + i)); // 2023-01-01 is Sunday
      return formatter.format(date);
    });
  }, [i18n.language]);

  const getLocalizedMonthName = (monthIdx, year) => {
    const locale = i18n.language || 'id-ID';
    const date = new Date(year, monthIdx, 1);
    return date.toLocaleDateString(locale, { month: 'long' });
  };

  const user = authAPI.getStoredUser();
  const empId = user?.employee?.id;

  const { data: holidays, isLoading: holidaysLoading } = useQuery({
    queryKey: ['calendar-holidays', currentYear],
    queryFn: () => calendarAPI.getAll({ year: currentYear }),
  });

  const { data: overridesData, isLoading: overridesLoading } = useQuery({
    queryKey: ['schedule-overrides', empId],
    queryFn: () => scheduleAPI.getOverrides(),
    enabled: !!empId,
  });

  const { data: defaultShiftData, isLoading: shiftLoading } = useQuery({
    queryKey: ['employee-default-shift', empId],
    queryFn: () => scheduleAPI.getEmployeeShift(empId),
    enabled: !!empId,
  });

  const defaultShift = defaultShiftData?.data || user?.employee?.shift;

  const getShiftForDate = (date) => {
    const list = overridesData?.data || overridesData || [];
    if (Array.isArray(list) && empId) {
      const activeOverride = list.find((o) => {
        if (o.employeeId !== empId) return false;
        const start = new Date(o.startDate);
        start.setHours(0, 0, 0, 0);
        const end = new Date(o.endDate);
        end.setHours(23, 59, 59, 999);
        return date >= start && date <= end;
      });
      if (activeOverride) {
        return { ...activeOverride.shift, isOverride: true, overrideId: activeOverride.id };
      }
    }
    return defaultShift ? { ...defaultShift, isOverride: false } : null;
  };

  const getShiftAbbrev = (shift) => {
    if (!shift || shift.name === t('employee.schedulePage.noShiftAssigned', 'No Shift Assigned')) return 'OFF';
    return shift.name.split(' ').map(w => w[0]).join('').toUpperCase().slice(0, 3);
  };

  const holidayMap = useMemo(() => {
    const map = {};
    const list = holidays?.data || holidays || [];
    if (Array.isArray(list)) {
      list.forEach((h) => {
        const key = toJakartaDateString(h.date);
        if (key) {
          map[key] = { ...h, label: h.description || h.name || (h.type === 'WORKDAY' ? t('employee.calendarPage.specialWorkday', 'Hari Kerja Khusus') : t('employee.calendarPage.holiday', 'Hari Libur')) };
        }
      });
    }
    return map;
  }, [holidays]);

  const calendarDays = useMemo(() => {
    const firstDay = new Date(currentYear, currentMonth, 1).getDay();
    const daysInMonth = new Date(currentYear, currentMonth + 1, 0).getDate();
    const days = [];

    for (let i = 0; i < firstDay; i++) {
      days.push(null);
    }

    for (let d = 1; d <= daysInMonth; d++) {
      const date = new Date(currentYear, currentMonth, d);
      const dayOfWeek = date.getDay();
      const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
      const key = `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const calEntry = holidayMap[key] || null;
      const isSpecialWorkday = calEntry && String(calEntry.type || '').toUpperCase() === 'WORKDAY';
      const holiday = calEntry && !isSpecialWorkday ? calEntry : null;
      const isToday = d === today.getDate() && currentMonth === today.getMonth() && currentYear === today.getFullYear();
      const activeShift = getShiftForDate(date);

      days.push({ day: d, isWeekend: isSpecialWorkday ? false : isWeekend, holiday, calEntry, isSpecialWorkday, isToday, activeShift, date });
    }

    return days;
  }, [currentYear, currentMonth, holidayMap, today, overridesData, defaultShift]);

  const goToPrev = () => {
    if (currentMonth === 0) {
      setCurrentMonth(11);
      setCurrentYear((y) => y - 1);
    } else {
      setCurrentMonth((m) => m - 1);
    }
  };

  const goToNext = () => {
    if (currentMonth === 11) {
      setCurrentMonth(0);
      setCurrentYear((y) => y + 1);
    } else {
      setCurrentMonth((m) => m + 1);
    }
  };

  const goToToday = () => {
    setCurrentMonth(today.getMonth());
    setCurrentYear(today.getFullYear());
  };

  const isLoading = holidaysLoading || overridesLoading || shiftLoading;

  return (
    <div className="p-6 space-y-6">
      {/* Header */}
      <div className="flex items-center gap-4">
        <button 
          onClick={() => navigate('/employee')}
          className="p-2 hover:bg-secondary rounded-xl text-foreground/70 transition-colors"
        >
          <ArrowLeft className="w-6 h-6" />
        </button>
        <div>
          <h1 className="text-xl font-bold text-foreground">{t('employee.calendarPage.title')}</h1>
          <p className="text-xs text-foreground/50 mt-0.5">{t('employee.calendarPage.subtitle')}</p>
        </div>
      </div>

      {/* Month Navigation */}
      <div className="bg-card border border-border rounded-2xl p-5 shadow-sm">
        <div className="flex items-center justify-between mb-5">
          <button
            onClick={goToPrev}
            className="w-10 h-10 flex items-center justify-center bg-secondary hover:bg-secondary rounded-xl text-foreground/70 transition-colors border border-border"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <button onClick={goToToday} className="text-center">
            <h2 className="text-lg font-bold text-foreground capitalize">{getLocalizedMonthName(currentMonth, currentYear)}</h2>
            <p className="text-xs text-foreground/50">{currentYear}</p>
          </button>
          <button
            onClick={goToNext}
            className="w-10 h-10 flex items-center justify-center bg-secondary hover:bg-secondary rounded-xl text-foreground/70 transition-colors border border-border"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        </div>

        {isLoading ? (
          <div className="flex justify-center py-12">
            <Loader2 className="w-8 h-8 animate-spin text-blue-600" />
          </div>
        ) : (
          <>
            {/* Day Headers */}
            <div className="grid grid-cols-7 gap-1 mb-2">
              {DAYS.map((day, idx) => (
                <div 
                  key={`${day}-${idx}`} 
                  className={`text-center text-[10px] font-bold uppercase tracking-wider py-2 ${
                    idx === 0 || idx === 6 ? 'text-rose-400' : 'text-foreground/50'
                  }`}
                >
                  {day}
                </div>
              ))}
            </div>

            {/* Calendar Grid */}
            <div className="grid grid-cols-7 gap-1.5">
              {calendarDays.map((cell, idx) => {
                if (!cell) {
                  return <div key={`empty-${idx}`} className="aspect-square" />;
                }

                const { day, isWeekend, holiday, calEntry, isSpecialWorkday, isToday, activeShift } = cell;
                const isHoliday = !!holiday;

                let bgClass = 'bg-card hover:bg-secondary border border-border';
                let textClass = 'text-foreground';

                if (isHoliday) {
                  bgClass = 'bg-rose-50 hover:bg-rose-100 border border-rose-200';
                  textClass = 'text-rose-600 font-bold';
                } else if (isSpecialWorkday) {
                  bgClass = 'bg-emerald-50/70 hover:bg-emerald-100/70 border border-emerald-200';
                  textClass = 'text-emerald-700 font-bold';
                } else if (isWeekend) {
                  bgClass = 'bg-secondary border border-border';
                  textClass = 'text-foreground/50';
                }

                if (isToday) {
                  bgClass = isHoliday ? 'bg-rose-100 ring-2 ring-rose-400' : 'bg-blue-600 hover:bg-blue-700';
                  textClass = isHoliday ? 'text-rose-700 font-bold' : 'text-white font-bold';
                }

                const abbrev = getShiftAbbrev(activeShift);
                const shiftTimeInfo = activeShift?.startTime && activeShift?.endTime ? ` (${activeShift.startTime} - ${activeShift.endTime})` : '';

                return (
                  <div
                    key={day}
                    className={`aspect-square rounded-2xl flex flex-col items-center justify-between p-2 relative transition-all ${bgClass} group cursor-default shadow-sm`}
                    title={`${calEntry?.label || ''}${activeShift ? `\nShift: ${activeShift.name}${shiftTimeInfo}` : ''}`}
                  >
                    <span className={`text-[10px] font-bold ${textClass}`}>{day}</span>
                    
                    {activeShift && (
                      <span className={`text-[8px] font-bold tracking-tight uppercase px-1 py-0.5 rounded truncate max-w-full ${
                        isToday 
                          ? 'bg-card/20 text-white' 
                          : activeShift.isOverride
                            ? 'bg-amber-100 text-amber-800 font-black border border-amber-200'
                            : abbrev === 'OFF'
                              ? 'bg-secondary text-foreground/50'
                              : 'bg-blue-50 text-blue-600'
                      }`}>
                        {abbrev}
                      </span>
                    )}

                    {isHoliday && !isToday && (
                      <div className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-rose-500" />
                    )}

                    {/* Tooltip for holiday / workday label */}
                    {calEntry && (
                      <div className="absolute bottom-full mb-1 left-1/2 -translate-x-1/2 bg-slate-800 text-white text-[9px] px-2 py-1 rounded-lg whitespace-nowrap opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none z-10 shadow-lg">
                        {calEntry.label}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* Holiday List for Current Month */}
      {(() => {
        const monthPrefix = `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}-`;
        const monthHolidays = Object.entries(holidayMap)
          .filter(([k]) => k.startsWith(monthPrefix))
          .map(([, h]) => h)
          .sort((a, b) => String(a.date).localeCompare(String(b.date)));

        if (monthHolidays.length === 0) return null;

        return (
          <div className="space-y-3">
            <h3 className="text-xs font-semibold text-foreground/50 uppercase tracking-wider px-1">
              {t('employee.calendarPage.holidaysThisMonth')}
            </h3>
            {monthHolidays.map((h) => {
              const isWorkday = String(h.type || '').toUpperCase() === 'WORKDAY';
              return (
                <div key={h.id || h.date} className="bg-card border border-border rounded-2xl p-4 flex items-center gap-4 shadow-sm">
                  <div className={`w-11 h-11 rounded-xl flex items-center justify-center border shrink-0 ${isWorkday ? 'bg-emerald-50 text-emerald-600 border-emerald-100' : 'bg-rose-50 text-rose-500 border-rose-100'}`}>
                    <CalendarDays className="w-5 h-5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-bold text-foreground truncate">{h.label}</p>
                    <p className="text-[10px] text-foreground/50 font-medium mt-0.5">
                      {new Date(h.date).toLocaleDateString(i18n.language || 'id-ID', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Jakarta' })}
                      {isWorkday ? ` • ${t('employee.calendarPage.specialWorkday', 'Hari Kerja Khusus')}` : ''}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        );
      })()}

      {/* Legend */}
      <div className="bg-card border border-border rounded-2xl p-5 shadow-sm space-y-4">
        <h3 className="text-xs font-semibold text-foreground/50 uppercase tracking-wider">{t('employee.calendarPage.legend')}</h3>
        <div className="flex flex-wrap gap-4">
          <div className="flex items-center gap-2">
            <div className="w-4 h-4 rounded-md bg-card border border-border" />
            <span className="text-xs text-foreground/80">{t('employee.calendarPage.workingDay')}</span>
          </div>
          <div className="flex items-center gap-2">
            <div className="w-4 h-4 rounded-md bg-rose-50 border border-rose-200" />
            <span className="text-xs text-foreground/80">{t('employee.calendarPage.holiday')}</span>
          </div>
          <div className="flex items-center gap-2">
            <div className="w-4 h-4 rounded-md bg-secondary border border-border" />
            <span className="text-xs text-foreground/80">{t('employee.calendarPage.weekend')}</span>
          </div>
          <div className="flex items-center gap-2">
            <div className="w-4 h-4 rounded-md bg-blue-600 border border-blue-600" />
            <span className="text-xs text-foreground/80">{t('employee.calendarPage.today')}</span>
          </div>
        </div>
        <div className="pt-2 border-t border-border">
          <h4 className="text-[10px] font-bold text-foreground/50 uppercase tracking-wider mb-2">{t('employee.calendarPage.shiftIndicators')}</h4>
          <div className="flex flex-wrap gap-3">
            <div className="flex items-center gap-1.5">
              <span className="text-[8px] font-bold bg-blue-50 text-blue-600 px-1 py-0.5 rounded border border-blue-100">D / SP</span>
              <span className="text-[10px] text-foreground/70">{t('employee.calendarPage.baseShiftDesc')}</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-[8px] font-bold bg-amber-100 text-amber-800 border border-amber-200 px-1 py-0.5 rounded">SP</span>
              <span className="text-[10px] text-foreground/70">{t('employee.calendarPage.overriddenShiftDesc')}</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-[8px] font-bold bg-secondary text-foreground/50 px-1 py-0.5 rounded">OFF</span>
              <span className="text-[10px] text-foreground/70">{t('employee.calendarPage.offShiftDesc')}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default Calendar;
