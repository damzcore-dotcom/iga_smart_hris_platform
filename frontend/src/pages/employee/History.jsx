import { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { 
  ChevronLeft, 
  ChevronRight, 
  CheckCircle2, 
  XCircle, 
  Clock,
  Calendar as CalendarIcon,
  Loader2,
  AlertCircle,
  MessageSquare,
  History as HistoryIcon,
  FileText,
  Save
} from 'lucide-react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { authAPI, attendanceAPI, correctionAPI, leaveAPI } from '../../services/api';
import { getStatusLabel, getStatusColor, normalizeStatus, isPresent, isAbsent, getIncompleteSubtype } from '../../utils/statusUtils';

const History = () => {
  const { t, i18n } = useTranslation();
  const user = authAPI.getStoredUser();
  const empId = user?.employee?.id;
  const [currentDate, setCurrentDate] = useState(new Date());
  const [activeTab, setActiveTab] = useState('attendance');

  const month = currentDate.getMonth() + 1;
  const year = currentDate.getFullYear();
  const monthName = currentDate.toLocaleString(i18n.language || 'default', { month: 'long', year: 'numeric' });

  const { data: historyData, isLoading } = useQuery({
    queryKey: ['attendance-history', { empId, month, year }],
    queryFn: () => attendanceAPI.getHistory(empId, { month, year }),
    enabled: !!empId && activeTab === 'attendance',
  });
  
  const { data: leaveData, isLoading: leaveLoading } = useQuery({
    queryKey: ['leave-history', empId],
    queryFn: () => leaveAPI.getByEmployee(empId),
    enabled: !!empId && activeTab === 'leave',
  });

  const historyList = historyData?.data || [];
  const leaveList = leaveData?.data || [];
  
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [selectedDay, setSelectedDay] = useState(null);
  const [toast, setToast] = useState(null);
  const [formData, setFormData] = useState({
    type: 'In',
    requestedTime: '',
    reason: ''
  });

  const getStatusTranslation = (status, row = null) => {
    const raw = String(status || '').trim().toUpperCase();
    if (raw === 'EARLY_DEPARTURE' || raw === 'PULANG CEPAT') {
      return t('employee.historyPage.earlyDeparture', 'Pulang Cepat');
    }
    const norm = normalizeStatus(status);
    switch (norm) {
      case 'HADIR': return t('dashboard.charts.present', 'Hadir');
      case 'TERLAMBAT': return t('dashboard.charts.late', 'Terlambat');
      case 'ALPA': return t('employees.stats.absent', 'Alpa');
      case 'TIDAK_LENGKAP': {
        const sub = getIncompleteSubtype(row);
        if (sub === 'FORGOT_IN') return t('attendanceStatuses.TIDAK_LENGKAP.forgotCheckIn', 'Lupa Finger Masuk');
        if (sub === 'FORGOT_OUT') return t('attendanceStatuses.TIDAK_LENGKAP.forgotCheckOut', 'Lupa Finger Keluar');
        return t('employee.historyPage.mangkir', 'Tidak Lengkap');
      }
      case 'SAKIT': return t('employee.leavePage.typeSick', 'Sakit');
      case 'IZIN': return t('employee.leavePage.typePermit', 'Izin');
      case 'CUTI': return t('employee.leavePage.typeLeave', 'Cuti');
      case 'DINAS': return t('employee.historyPage.dinas', 'Dinas');
      case 'LIBUR': return t('employee.calendarPage.holiday', 'Libur');
      default: return getStatusLabel(status);
    }
  };

  const getLeaveStatusTranslation = (status) => {
    switch (String(status || '').toUpperCase()) {
      case 'PENDING': return t('leave.statusPending', 'Menunggu');
      case 'APPROVED': return t('leave.statusApproved', 'Disetujui');
      case 'REJECTED': return t('leave.statusRejected', 'Ditolak');
      case 'CANCELLED': return t('leave.statusCancelled', 'Dibatalkan');
      default: return status;
    }
  };

  const getLeaveTypeTranslation = (type) => {
    switch (type) {
      case 'Cuti': return t('employee.leavePage.typeLeave');
      case 'Sakit': return t('employee.leavePage.typeSick');
      case 'Izin': return t('employee.leavePage.typePermit');
      case 'Dispensasi': return t('employee.leavePage.typeDispensation');
      default: return type;
    }
  };

  const showToast = (message, type = 'success') => {
    setToast({ message, type });
  };

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 3000);
    return () => clearTimeout(timer);
  }, [toast]);

  const queryClient = useQueryClient();

  const correctionMutation = useMutation({
    mutationFn: (data) => correctionAPI.create(data),
    onSuccess: () => {
      showToast(t('employee.historyPage.toastSubmitSuccess'), 'success');
      setIsModalOpen(false);
      setFormData({ type: 'In', requestedTime: '', reason: '' });
      queryClient.invalidateQueries(['attendance-history']);
    },
    onError: (err) => showToast(`Error: ${err.message}`, 'error'),
  });

  const handleDayClick = (item) => {
    if (item.status === 'Libur' || normalizeStatus(item.status) === 'LIBUR') return;
    
    const clickedDate = new Date(year, month - 1, item.day);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    if (clickedDate > today) {
      showToast(t('employee.historyPage.toastFutureDate'), 'error');
      return;
    }

    setSelectedDay(item);
    setIsModalOpen(true);
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    const payload = {
      employeeId: empId,
      date: `${year}-${String(month).padStart(2, '0')}-${String(selectedDay.day).padStart(2, '0')}`,
      type: formData.type,
      time: formData.requestedTime,
      requestedTime: formData.requestedTime,
      reason: formData.reason
    };
    correctionMutation.mutate(payload);
  };
  
  const stats = historyList.reduce((acc, curr) => {
    const norm = normalizeStatus(curr.status);
    if (norm === 'HADIR' || norm === 'DINAS') acc.present++;
    else if (norm === 'TERLAMBAT') acc.late++;
    else if (norm === 'TIDAK_LENGKAP') acc.mangkir++;
    else if (norm === 'ALPA') acc.absent++;
    
    if (curr.overtimeHours && curr.overtimeHours > 0) {
      acc.overtime += Number(curr.overtimeHours) || 0;
    }
    return acc;
  }, { present: 0, late: 0, mangkir: 0, absent: 0, overtime: 0 });

  const handlePrevMonth = () => {
    const d = new Date(currentDate);
    d.setMonth(d.getMonth() - 1);
    setCurrentDate(d);
  };

  const handleNextMonth = () => {
    const d = new Date(currentDate);
    d.setMonth(d.getMonth() + 1);
    setCurrentDate(d);
  };

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-5 duration-500">
      <div className="flex justify-between items-center px-1">
        <div>
          <h1 className="text-xl font-bold text-foreground">{t('employee.historyPage.title')}</h1>
          <p className="text-xs text-foreground/50 mt-0.5">{t('employee.historyPage.subtitle')}</p>
        </div>
        {activeTab === 'attendance' && (
          <div className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-100 flex items-center justify-center text-blue-600">
            <CalendarIcon className="w-5 h-5" />
          </div>
        )}
      </div>

      {/* Tab Switcher */}
      <div className="flex p-1 bg-secondary rounded-xl">
        <button 
          onClick={() => setActiveTab('attendance')}
          className={`flex-1 py-3 text-xs font-semibold rounded-lg transition-all duration-300 ${
            activeTab === 'attendance' ? 'bg-blue-600 text-white shadow-sm' : 'text-foreground/70 hover:text-foreground'
          }`}
        >
          {t('employee.historyPage.attendanceTab')}
        </button>
        <button 
          onClick={() => setActiveTab('leave')}
          className={`flex-1 py-3 text-xs font-semibold rounded-lg transition-all duration-300 ${
            activeTab === 'leave' ? 'bg-blue-600 text-white shadow-sm' : 'text-foreground/70 hover:text-foreground'
          }`}
        >
          {t('employee.historyPage.leaveTab')}
        </button>
      </div>

      {activeTab === 'attendance' ? (
        <>
          {/* Month Selector */}
          <div className="bg-card p-4 flex items-center justify-between border border-border rounded-2xl shadow-sm">
            <button onClick={handlePrevMonth} className="w-10 h-10 flex items-center justify-center hover:bg-secondary rounded-xl text-foreground/50 hover:text-foreground transition-all">
              <ChevronLeft className="w-5 h-5" />
            </button>
            <span className="text-sm font-bold text-foreground">{monthName}</span>
            <button onClick={handleNextMonth} className="w-10 h-10 flex items-center justify-center hover:bg-secondary rounded-xl text-foreground/50 hover:text-foreground transition-all">
              <ChevronRight className="w-5 h-5" />
            </button>
          </div>

          {/* Monthly Stats */}
          <div className="grid grid-cols-4 gap-2">
            <div className="bg-card p-4 border border-border flex flex-col items-center rounded-xl shadow-sm">
              <span className="text-xl font-bold text-emerald-600">{stats.present}</span>
              <span className="text-[9px] font-semibold text-emerald-500 uppercase tracking-wider mt-0.5">{t('dashboard.charts.present', 'Hadir')}</span>
            </div>
            <div className="bg-card p-4 border border-border flex flex-col items-center rounded-xl shadow-sm">
              <span className="text-xl font-bold text-amber-600">{stats.late}</span>
              <span className="text-[9px] font-semibold text-amber-500 uppercase tracking-wider mt-0.5">{t('dashboard.charts.late', 'Terlambat')}</span>
            </div>
            <div className="bg-card p-4 border border-border flex flex-col items-center rounded-xl shadow-sm">
              <span className="text-xl font-bold text-orange-600">{stats.mangkir}</span>
              <span className="text-[9px] font-semibold text-orange-500 uppercase tracking-wider mt-0.5">{t('employee.historyPage.mangkir', 'Mangkir')}</span>
            </div>
            <div className="bg-card p-4 border border-border flex flex-col items-center rounded-xl shadow-sm">
              <span className="text-xl font-bold text-rose-600">{stats.absent}</span>
              <span className="text-[9px] font-semibold text-rose-500 uppercase tracking-wider mt-0.5">{t('employees.stats.absent', 'Alpa')}</span>
            </div>
          </div>

          {stats.overtime > 0 && (
            <div className="bg-emerald-50 border border-emerald-100 p-4 rounded-xl flex items-center justify-between text-emerald-800 text-xs font-semibold">
              <span className="flex items-center gap-1.5">
                <Clock className="w-4 h-4 text-emerald-600" />
                {t('employee.historyPage.totalOvertime')}
              </span>
              <span>{stats.overtime.toFixed(1)} {t('common.hours', 'Jam')}</span>
            </div>
          )}

          {/* History List */}
          <div className="space-y-3">
            {isLoading ? (
              <div className="flex justify-center py-16"><Loader2 className="w-8 h-8 animate-spin text-blue-600" /></div>
            ) : historyList.length === 0 ? (
              <div className="py-16 text-center border-2 border-dashed border-border rounded-2xl bg-secondary">
                <p className="text-sm text-foreground/50">{t('employee.historyPage.noRecords')}</p>
              </div>
            ) : historyList.map((item, idx) => (
              <div 
                key={idx} 
                onClick={() => handleDayClick(item)}
                className={`bg-card p-5 flex items-center gap-5 group active:scale-[0.98] transition-all duration-300 cursor-pointer border border-border hover:border-blue-200 hover:shadow-sm rounded-2xl ${
                  isAbsent(item.status) ? 'bg-rose-50/50' : ''
                }`}
              >
                <div className={`w-14 h-14 rounded-xl flex flex-col items-center justify-center shrink-0 border transition-all duration-300 ${
                  normalizeStatus(item.status) === 'LIBUR' ? 'bg-secondary border-border text-foreground/50' : 
                  isAbsent(item.status) ? 'bg-rose-50 border-rose-200 text-rose-500' :
                  'bg-blue-50 border-blue-100 text-blue-600 group-hover:bg-blue-600 group-hover:text-white'
                }`}>
                  <span className="text-[9px] font-bold uppercase">{item.weekday}</span>
                  <span className="text-lg font-bold">{item.day}</span>
                </div>

                <div className="flex-1">
                  <div className="flex justify-between items-center mb-3">
                    <span className={`text-xs font-semibold uppercase tracking-wider ${
                      normalizeStatus(item.status) === 'HADIR' || normalizeStatus(item.status) === 'DINAS' ? 'text-emerald-600' :
                      normalizeStatus(item.status) === 'TERLAMBAT' ? 'text-amber-600' :
                      normalizeStatus(item.status) === 'TIDAK_LENGKAP' ? 'text-orange-600' :
                      normalizeStatus(item.status) === 'ALPA' ? 'text-rose-600' :
                      ['SAKIT', 'IZIN', 'CUTI'].includes(normalizeStatus(item.status)) ? 'text-sky-600' :
                      'text-foreground/50'
                    }`}>
                      {getStatusTranslation(item.status, item)}
                      {normalizeStatus(item.status) === 'TERLAMBAT' && item.lateMinutes > 0 && ` (${item.lateMinutes}m)`}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {(normalizeStatus(item.status) === 'HADIR' || normalizeStatus(item.status) === 'DINAS') && <CheckCircle2 className="w-4 h-4 text-emerald-500" />}
                      {normalizeStatus(item.status) === 'TERLAMBAT' && <Clock className="w-4 h-4 text-amber-500" />}
                      {normalizeStatus(item.status) === 'TIDAK_LENGKAP' && <AlertCircle className="w-4 h-4 text-orange-500" />}
                      {normalizeStatus(item.status) === 'ALPA' && <XCircle className="w-4 h-4 text-rose-500" />}
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-6">
                    <div className="space-y-0.5">
                      <span className="text-[9px] text-foreground/50 uppercase font-semibold tracking-wider">{t('employee.historyPage.checkIn')}</span>
                      <p className={`text-sm font-bold ${item.in === '-- : --' ? 'text-foreground/40' : 'text-foreground'}`}>
                        {item.in}
                      </p>
                    </div>
                    <div className="space-y-0.5 text-right">
                      <span className="text-[9px] text-foreground/50 uppercase font-semibold tracking-wider">{t('employee.historyPage.checkOut')}</span>
                      <p className={`text-sm font-bold ${item.out === '-- : --' ? 'text-foreground/40' : 'text-foreground'}`}>
                        {item.out}
                      </p>
                    </div>
                  </div>
                  {item.overtimeHours && item.overtimeHours > 0 && (
                    <div className="mt-2.5 pt-2 border-t border-border flex items-center justify-between text-[10px] font-bold text-emerald-600">
                      <span>{t('employee.historyPage.overtimeLabel')}</span>
                      <span>+{item.overtimeHours} {t('common.hours', 'Jam')}</span>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </>
      ) : (
        <div className="space-y-4">
          {leaveLoading ? (
            <div className="flex justify-center py-16"><Loader2 className="w-8 h-8 animate-spin text-blue-600" /></div>
          ) : leaveList.length === 0 ? (
            <div className="py-20 text-center border-2 border-dashed border-border rounded-2xl bg-secondary">
              <div className="w-16 h-16 bg-card rounded-2xl flex items-center justify-center mx-auto mb-4 border border-border shadow-sm">
                <AlertCircle className="w-8 h-8 text-foreground/40" />
              </div>
              <p className="text-sm text-foreground/50">{t('employee.historyPage.noLeaveRecords')}</p>
            </div>
          ) : (
            leaveList.map((leave, idx) => (
              <div key={idx} className="bg-card p-6 border border-border hover:border-blue-200 transition-all duration-300 group rounded-2xl shadow-sm">
                <div className="flex justify-between items-start mb-6">
                  <div className="flex items-center gap-4">
                    <div className={`w-12 h-12 rounded-xl flex items-center justify-center border transition-all duration-300 ${getStatusColor(leave.type)}`}>
                      <FileText className="w-6 h-6" />
                    </div>
                    <div>
                      <h3 className="text-base font-bold text-foreground">{getLeaveTypeTranslation(leave.type)}</h3>
                      <p className="text-[10px] text-foreground/50 font-medium mt-0.5">{t('employee.historyPage.filed')}: {new Date(leave.createdAt).toLocaleDateString(i18n.language)}</p>
                    </div>
                  </div>
                  <span className={`px-3 py-1.5 rounded-lg text-[10px] font-semibold border ${
                    leave.status === 'PENDING' ? 'bg-amber-50 text-amber-700 border-amber-200' :
                    leave.status === 'APPROVED' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' :
                    'bg-rose-50 text-rose-700 border-rose-200'
                  }`}>
                    {getLeaveStatusTranslation(leave.status)}
                  </span>
                </div>
                
                <div className="grid grid-cols-2 gap-6 p-4 bg-secondary border border-border rounded-xl mb-4">
                  <div className="space-y-0.5">
                    <p className="text-[9px] font-semibold text-foreground/50 uppercase tracking-wider">{t('employee.leavePage.startDate')}</p>
                    <p className="text-sm font-bold text-foreground">{new Date(leave.startDate).toLocaleDateString(i18n.language)}</p>
                  </div>
                  <div className="text-right space-y-0.5">
                    <p className="text-[9px] font-semibold text-foreground/50 uppercase tracking-wider">{t('employee.leavePage.endDate')}</p>
                    <p className="text-sm font-bold text-foreground">{new Date(leave.endDate).toLocaleDateString(i18n.language)}</p>
                  </div>
                </div>

                {leave.reason && (
                  <div className="px-4 py-3 bg-secondary border border-border rounded-xl">
                    <p className="text-xs text-foreground/70 italic leading-relaxed">"{leave.reason}"</p>
                  </div>
                )}
                
                {leave.reviewNote && (
                  <div className="mt-4 pt-4 border-t border-border">
                    <p className="text-[10px] font-semibold text-blue-600 uppercase tracking-wider mb-2">{t('employee.historyPage.reviewNote')}</p>
                    <div className="p-3 bg-blue-50 rounded-xl border border-blue-100">
                      <p className="text-xs text-foreground leading-relaxed">{leave.reviewNote}</p>
                    </div>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* Correction Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-black/30 backdrop-blur-sm animate-in fade-in duration-300" onClick={() => setIsModalOpen(false)}></div>
          <div className="bg-card border border-border shadow-2xl w-full max-w-lg relative z-10 overflow-hidden animate-in zoom-in-95 duration-300 rounded-2xl">
            <div className="p-6 border-b border-border flex justify-between items-center bg-secondary">
              <div className="flex items-center gap-4">
                <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600">
                  <HistoryIcon className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-foreground">{t('employee.historyPage.correctionTitle')}</h3>
                  <p className="text-xs text-foreground/50 mt-0.5">{t('employee.historyPage.correctionSubtitle', { day: selectedDay?.day, month: monthName })}</p>
                </div>
              </div>
              <button onClick={() => setIsModalOpen(false)} className="w-8 h-8 flex items-center justify-center hover:bg-secondary rounded-lg transition-colors text-foreground/50 hover:text-foreground">
                <XCircle className="w-5 h-5" />
              </button>
            </div>
            
            <form onSubmit={handleSubmit} className="p-6 space-y-5">
              <div className="grid grid-cols-2 gap-3">
                <button 
                  type="button"
                  onClick={() => setFormData({...formData, type: 'In'})}
                  className={`py-3.5 rounded-xl text-sm font-semibold border transition-all duration-300 ${
                    formData.type === 'In' ? 'bg-blue-600 border-blue-600 text-white shadow-sm' : 'bg-card border-border text-foreground/70 hover:text-foreground hover:border-border'
                  }`}
                >
                  {t('employee.historyPage.checkIn')}
                </button>
                <button 
                  type="button"
                  onClick={() => setFormData({...formData, type: 'Out'})}
                  className={`py-3.5 rounded-xl text-sm font-semibold border transition-all duration-300 ${
                    formData.type === 'Out' ? 'bg-blue-600 border-blue-600 text-white shadow-sm' : 'bg-card border-border text-foreground/70 hover:text-foreground hover:border-border'
                  }`}
                >
                  {t('employee.historyPage.checkOut')}
                </button>
              </div>

              <div className="space-y-2">
                <label className="text-xs font-semibold text-foreground/70">{t('employee.historyPage.requestedTime')}</label>
                <div className="relative">
                  <Clock className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-foreground/50" />
                  <input 
                    type="time"
                    required
                    className="w-full bg-secondary border border-border rounded-xl pl-12 pr-4 py-3.5 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-300 transition-all"
                    value={formData.requestedTime}
                    onChange={(e) => setFormData({...formData, requestedTime: e.target.value})}
                  />
                </div>
              </div>

              <div className="space-y-2">
                <label className="text-xs font-semibold text-foreground/70">{t('employee.historyPage.reason')}</label>
                <div className="relative">
                  <MessageSquare className="absolute left-4 top-4 w-4 h-4 text-foreground/50" />
                  <textarea 
                    required
                    placeholder={t('employee.historyPage.reasonPlaceholder')}
                    className="w-full bg-secondary border border-border rounded-xl pl-12 pr-4 py-3.5 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-300 transition-all min-h-[100px] resize-none placeholder:text-foreground/50"
                    value={formData.reason}
                    onChange={(e) => setFormData({...formData, reason: e.target.value})}
                  />
                </div>
              </div>

              <div className="flex gap-3 pt-2">
                <button 
                  type="button" 
                  onClick={() => setIsModalOpen(false)}
                  className="flex-1 py-3.5 text-sm font-semibold text-foreground/70 hover:text-foreground transition-colors bg-secondary rounded-xl border border-border"
                >
                  {t('employee.historyPage.cancel')}
                </button>
                <button 
                  type="submit"
                  disabled={correctionMutation.isPending}
                  className="flex-[2] bg-blue-600 hover:bg-blue-700 text-white py-3.5 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-30 transition-all shadow-sm active:scale-[0.98]"
                >
                  {correctionMutation.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                  {t('employee.historyPage.submit')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {toast && (
        <div className={`fixed bottom-24 left-1/2 -translate-x-1/2 px-6 py-3.5 rounded-2xl shadow-xl z-50 transition-all duration-300 flex items-center gap-2 border text-sm font-semibold animate-in fade-in slide-in-from-bottom-4 ${
          toast.type === 'error' 
            ? 'bg-rose-50 text-rose-700 border-rose-200' 
            : 'bg-emerald-50 text-emerald-700 border-emerald-200'
        }`}>
          {toast.type === 'error' ? <AlertCircle className="w-4 h-4 text-rose-600" /> : <CheckCircle2 className="w-4 h-4 text-emerald-600" />}
          {toast.message}
        </div>
      )}
    </div>
  );
};

export default History;
