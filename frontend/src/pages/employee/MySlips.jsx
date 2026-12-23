import { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { authAPI, payrollAPI, settingsAPI, attendanceAPI } from '../../services/api';
import { Banknote, Printer, ChevronLeft, Loader2, Calendar, FileText } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import PrintableSlip from '../../components/payroll/PrintableSlip';
import PrintableAttendanceReport from '../../components/payroll/PrintableAttendanceReport';
import { toJakartaDateString } from '../../utils/dateUtils';

const MySlips = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [printDetail, setPrintDetail] = useState(null);
  const [printReport, setPrintReport] = useState(null);
  const [printLogs, setPrintLogs] = useState([]);
  const [companySettings, setCompanySettings] = useState({});
  const [expandedSlips, setExpandedSlips] = useState({});
  
  const toggleExpand = (id) => {
    setExpandedSlips(prev => ({ ...prev, [id]: !prev[id] }));
  };
  const [slipConfig, setSlipConfig] = useState(null);
  const [attendanceReportConfig, setAttendanceReportConfig] = useState(null);

  const { data: userData } = useQuery({
    queryKey: ['me'],
    queryFn: () => authAPI.getMe(),
  });

  const employeeId = userData?.user?.employee?.id || authAPI.getStoredUser()?.employee?.id;

  const { data: slipsData, isLoading: slipsLoading } = useQuery({
    queryKey: ['my-slips', employeeId],
    queryFn: () => payrollAPI.getMySlips(employeeId),
    enabled: !!employeeId,
  });

  useEffect(() => {
    const fetchSettings = async () => {
      try {
        const res = await settingsAPI.getAll();
        setCompanySettings(res.data);
        if (res.data.slipConfig) {
          setSlipConfig(JSON.parse(res.data.slipConfig));
        } else {
          setSlipConfig({
            themeStyle: 'modern', showCompanyLogo: true, showAttendanceStats: true,
            hideZeroAllowances: true, showOvertimeDetails: true,
            watermarkText: 'CONFIDENTIAL', footerNote: 'Dokumen ini rahasia.'
          });
        }
        
        if (res.data.attendanceReportConfig) {
          setAttendanceReportConfig(JSON.parse(res.data.attendanceReportConfig));
        } else {
          setAttendanceReportConfig({
            themeStyle: 'modern', showCompanyLogo: true, showLatePenalty: true, showDailyLogs: true,
            watermarkText: 'CONFIDENTIAL', footerNote: 'Dokumen ini otomatis di-generate oleh sistem.'
          });
        }
      } catch (err) {
        console.error(err);
      }
    };
    fetchSettings();
  }, []);

  const handlePrint = (slip) => {
    setPrintReport(null);
    setPrintDetail(slip);
    setTimeout(() => {
      window.print();
    }, 500);
  };

  const handlePrintReport = async (slip) => {
    try {
      setPrintDetail(null);
      const periodParts = slip.payroll?.periodName?.split(' ');
      const monthNames = ["JANUARI", "FEBRUARI", "MARET", "APRIL", "MEI", "JUNI", "JULI", "AGUSTUS", "SEPTEMBER", "OKTOBER", "NOVEMBER", "DESEMBER"];
      const monthIdx = monthNames.indexOf(periodParts?.[0]?.toUpperCase());
      const year = parseInt(periodParts?.[1]);
      
      let logs = [];
      if (monthIdx !== -1 && year) {
        const cutoff = parseInt(companySettings?.payrollCutoffDate, 10) || 25;
        let startD, endD;
        if (cutoff >= 28 || cutoff <= 0) {
          startD = new Date(year, monthIdx, 1);
          endD = new Date(year, monthIdx + 1, 0);
        } else {
          const prevMonthDays = new Date(year, monthIdx, 0).getDate();
          const curMonthDays = new Date(year, monthIdx + 1, 0).getDate();
          startD = new Date(year, monthIdx - 1, Math.min(cutoff + 1, prevMonthDays));
          endD = new Date(year, monthIdx, Math.min(cutoff, curMonthDays));
        }
        const startDate = toJakartaDateString(startD);
        const endDate = toJakartaDateString(endD);
        const res = await attendanceAPI.getHistory(slip.employeeId, { startDate, endDate });
        logs = res.data || [];
      }
      
      setPrintLogs(logs);
      setPrintReport(slip);
      
      setTimeout(() => {
        window.print();
      }, 500);
    } catch (err) {
      console.error(err);
      alert(t('employee.mySlipsPage.toastFetchError', 'Gagal mengambil rincian absensi'));
    }
  };

  const slips = slipsData?.data || [];

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-5 duration-500 pb-20 print:hidden">
      {/* Header */}
      <div className="bg-card px-4 py-4 flex items-center justify-between border-b border-border sticky top-0 z-10">
        <div className="flex items-center gap-3">
          <button onClick={() => navigate(-1)} className="w-10 h-10 flex items-center justify-center bg-secondary text-foreground/80 rounded-xl border border-border active:scale-95 transition-all">
            <ChevronLeft className="w-5 h-5" />
          </button>
          <div>
            <h1 className="text-lg font-bold text-foreground">{t('employee.mySlipsPage.title')}</h1>
            <p className="text-[10px] text-foreground/70 font-semibold uppercase tracking-wider">{t('employee.mySlipsPage.subtitle')}</p>
          </div>
        </div>
      </div>

      <div className="px-4 space-y-4">
        {slipsLoading ? (
          <div className="py-20 flex justify-center">
            <Loader2 className="w-8 h-8 text-blue-600 animate-spin" />
          </div>
        ) : slips.length === 0 ? (
          <div className="bg-card rounded-2xl p-8 text-center border border-border shadow-sm mt-4">
            <div className="w-16 h-16 bg-secondary text-foreground/40 rounded-full flex items-center justify-center mx-auto mb-4">
              <Banknote className="w-8 h-8" />
            </div>
            <p className="text-sm font-semibold text-foreground/80">{t('employee.mySlipsPage.noSlips')}</p>
            <p className="text-[10px] text-foreground/50 mt-1">{t('employee.mySlipsPage.noSlipsDesc')}</p>
          </div>
        ) : (
          <div className="space-y-4">
            {slips.map((slip) => (
              <div key={slip.id} className="bg-card rounded-2xl border border-border shadow-sm overflow-hidden group">
                <div className="p-4 border-b border-border flex justify-between items-center bg-secondary">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 bg-blue-100 text-blue-600 rounded-xl flex items-center justify-center">
                      <Calendar className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="font-bold text-foreground">{slip.payroll?.periodName}</h3>
                      <p className="text-[10px] font-semibold text-foreground/70 uppercase">{t('employee.mySlipsPage.period')}</p>
                    </div>
                  </div>
                  <div className="text-right">
                    <h3 className="font-bold text-blue-600 text-lg">Rp {slip.netPay?.toLocaleString('id-ID')}</h3>
                    <p className="text-[10px] font-semibold text-foreground/70 uppercase">{t('employee.mySlipsPage.totalReceived')}</p>
                  </div>
                </div>
                
                <div className="p-4 grid grid-cols-2 gap-4 text-xs">
                  <div>
                    <p className="text-foreground/70 mb-0.5">{t('employee.mySlipsPage.baseSalary')}</p>
                    <p className="font-bold text-foreground">Rp {slip.baseSalary?.toLocaleString('id-ID')}</p>
                  </div>
                  <div>
                    <p className="text-foreground/70 mb-0.5">{t('employee.mySlipsPage.totalDeduction')}</p>
                    <p className="font-bold text-red-500">-Rp {slip.totalDeduction?.toLocaleString('id-ID')}</p>
                  </div>
                </div>

                <div className="px-4 pb-3 text-center border-t border-border/50 pt-2">
                   <button 
                     onClick={() => toggleExpand(slip.id)}
                     className="text-[10px] font-bold text-blue-600 hover:text-blue-700 inline-flex items-center gap-1 py-1"
                   >
                     {expandedSlips[slip.id] ? t('employee.mySlipsPage.hideDetails') : t('employee.mySlipsPage.showDetails')}
                   </button>
                 </div>

                 {expandedSlips[slip.id] && (
                   <div className="px-4 pb-4 pt-3 border-t border-border bg-secondary/50 space-y-3 text-xs animate-in slide-in-from-top-2 duration-200">
                     <div>
                       <p className="font-bold text-foreground border-b border-border pb-1 mb-1.5 uppercase text-[9px] tracking-wider">{t('employee.mySlipsPage.incomeDetails')}</p>
                       <div className="space-y-1">
                         <div className="flex justify-between text-foreground/80">
                           <span>{slip.proRatedSalary < slip.baseSalary ? t('employee.mySlipsPage.proRated') : t('employee.mySlipsPage.baseSalary')}</span>
                           <span className="font-semibold text-foreground">Rp {slip.proRatedSalary?.toLocaleString('id-ID')}</span>
                         </div>
                         {slip.allowances?.map((allow, idx) => (
                           <div key={idx} className="flex justify-between text-foreground/80">
                             <span>{allow.name}</span>
                             <span className="font-semibold text-foreground">Rp {allow.value?.toLocaleString('id-ID')}</span>
                           </div>
                         ))}
                         {slip.overtimePay > 0 && (
                           <div className="flex justify-between text-foreground/80">
                             <span>{t('employee.mySlipsPage.overtimeDetails', { hours: slip.overtimeHours })}</span>
                             <span className="font-semibold text-foreground">Rp {slip.overtimePay?.toLocaleString('id-ID')}</span>
                           </div>
                         )}
                       </div>
                     </div>

                     <div>
                       <p className="font-bold text-foreground border-b border-border pb-1 mb-1.5 uppercase text-[9px] tracking-wider">{t('employee.mySlipsPage.deductionDetails')}</p>
                       <div className="space-y-1">
                         {slip.deductions?.map((deduct, idx) => (
                           <div key={idx} className="flex justify-between text-foreground/80">
                             <span>{deduct.name}</span>
                             <span className="font-semibold text-red-500">-Rp {deduct.value?.toLocaleString('id-ID')}</span>
                           </div>
                         ))}
                         {slip.attendancePenalty > 0 && (
                           <div className="flex justify-between text-foreground/80">
                             <span>{t('employee.mySlipsPage.latenessDeduction')}</span>
                             <span className="font-semibold text-red-500">-Rp {slip.attendancePenalty?.toLocaleString('id-ID')}</span>
                           </div>
                         )}
                       </div>
                     </div>
                   </div>
                 )}

                <div className="p-4 border-t border-border bg-card grid grid-cols-2 gap-3">
                  <button 
                    onClick={() => handlePrint(slip)}
                    className="w-full py-2.5 bg-blue-50 hover:bg-blue-600 text-blue-600 hover:text-white rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-colors border border-blue-100 hover:border-blue-600 active:scale-[0.98]"
                  >
                    <Printer className="w-4 h-4" /> {t('employee.mySlipsPage.printSlip')}
                  </button>
                  <button 
                    onClick={() => handlePrintReport(slip)}
                    className="w-full py-2.5 bg-emerald-50 hover:bg-emerald-600 text-emerald-600 hover:text-white rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-colors border border-emerald-100 hover:border-emerald-600 active:scale-[0.98]"
                  >
                    <FileText className="w-4 h-4" /> {t('employee.mySlipsPage.printAttendance')}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Hidden Print Container for Slip */}
      {printDetail && (
        <div className="hidden print:block fixed inset-0 bg-card z-[9999]">
          <PrintableSlip 
            detail={printDetail} 
            company={companySettings} 
            config={slipConfig} 
          />
        </div>
      )}

      {/* Hidden Print Container for Attendance Report */}
      {printReport && (
        <div className="hidden print:block fixed inset-0 bg-card z-[9999]">
          <PrintableAttendanceReport 
            detail={printReport} 
            logs={printLogs}
            company={companySettings} 
            config={attendanceReportConfig || slipConfig} 
          />
        </div>
      )}
    </div>
  );
};

export default MySlips;
