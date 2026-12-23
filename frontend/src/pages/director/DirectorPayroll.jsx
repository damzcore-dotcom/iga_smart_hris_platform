import React, { useState, useEffect } from 'react';
import { Banknote, CheckCircle, XCircle, Search, Calendar, ChevronDown, Download } from 'lucide-react';
import { payrollAPI } from '../../services/api';
import { useTranslation } from 'react-i18next';

const DirectorPayroll = () => {
  const { t, i18n } = useTranslation();
  const [payrolls, setPayrolls] = useState([]);
  const [loading, setLoading] = useState(false);
  const [selectedPayroll, setSelectedPayroll] = useState(null);

  useEffect(() => {
    fetchPayrolls();
  }, []);

  const fetchPayrolls = async () => {
    setLoading(true);
    try {
      const res = await payrollAPI.getAll();
      setPayrolls(res.data);
    } catch (err) {
      console.error('Failed to fetch payrolls', err);
    } finally {
      setLoading(false);
    }
  };

  const loadDetail = async (id) => {
    try {
      const res = await payrollAPI.getById(id);
      setSelectedPayroll(res.data);
    } catch (err) {
      console.error(err);
    }
  };

  const handleApprove = async (id) => {
    if (!window.confirm(t('directorPayroll.confirmApprove', 'Setujui draf penggajian ini?'))) return;
    try {
      await payrollAPI.approve(id);
      alert(t('directorPayroll.approvedSuccess', 'Penggajian berhasil disetujui.'));
      fetchPayrolls();
    } catch (err) {
      alert(`${t('directorPayroll.approveFailed', 'Gagal menyetujui')}: ${err.message}`);
    }
  };

  const handleReject = async (id) => {
    const reason = window.prompt(t('directorPayroll.rejectReasonPrompt', 'Alasan penolakan:'));
    if (reason === null) return;
    try {
      await payrollAPI.reject(id, { rejectionNote: reason });
      alert(t('directorPayroll.rejectedSuccess', 'Penggajian ditolak.'));
      fetchPayrolls();
    } catch (err) {
      alert(`${t('directorPayroll.rejectFailed', 'Gagal menolak')}: ${err.message}`);
    }
  };

  const handleExport = async (id) => {
    try {
      const { data, filename } = await payrollAPI.exportExcel(id, i18n.language || 'id');
      const url = window.URL.createObjectURL(new Blob([data]));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', filename);
      document.body.appendChild(link);
      link.click();
      link.remove();
    } catch (err) {
      alert(t('directorPayroll.exportFailed', 'Gagal mengekspor data'));
    }
  };

  const pendingPayrolls = payrolls.filter(p => p.status === 'AWAITING_APPROVAL');

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center bg-card p-6 rounded-xl shadow-sm border border-border">
        <div>
          <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
            <Banknote className="text-blue-600" />
            {t('directorPayroll.title', 'Persetujuan Penggajian')}
          </h1>
          <p className="text-foreground/60 mt-1">{t('directorPayroll.subtitle', 'Tinjau dan setujui draf penggajian bulanan karyawan')}</p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-card p-6 rounded-xl border border-border shadow-sm">
          <div className="text-sm font-medium text-foreground/60 mb-1">{t('directorPayroll.awaitingApproval', 'Menunggu Persetujuan')}</div>
          <div className="text-2xl font-bold text-yellow-600">{pendingPayrolls.length}</div>
          <div className="text-xs text-yellow-600 mt-2 font-medium">{t('directorPayroll.awaitingApprovalSub', 'Perlu Tinjauan')}</div>
        </div>
        <div className="bg-card p-6 rounded-xl border border-border shadow-sm md:col-span-2">
          <div className="text-sm font-medium text-foreground/60 mb-1">{t('directorPayroll.totalPayroll', 'Total Periode Gaji')}</div>
          <div className="text-2xl font-bold text-foreground">{payrolls.length}</div>
          <div className="text-xs text-foreground/60 mt-2 font-medium">{t('directorPayroll.allPeriods', 'Semua Periode')}</div>
        </div>
      </div>

      <div className="bg-card rounded-xl shadow-sm border border-border overflow-x-auto">
        <table className="w-full text-left">
          <thead className="bg-secondary border-b border-border">
            <tr>
              <th className="px-6 py-4 font-medium text-foreground/70">{t('directorPayroll.colPeriod', 'Periode')}</th>
              <th className="px-6 py-4 font-medium text-foreground/70">{t('common.employees', 'Karyawan')}</th>
              <th className="px-6 py-4 font-medium text-foreground/70">{t('directorPayroll.colTotalNet', 'Total Bersih (Rp)')}</th>
              <th className="px-6 py-4 font-medium text-foreground/70">{t('common.status', 'Status')}</th>
              <th className="px-6 py-4 font-medium text-foreground/70 text-right">{t('common.actions', 'Aksi')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {payrolls.map((p) => (
              <tr key={p.id} className="hover:bg-secondary transition-colors">
                <td className="px-6 py-4 font-medium text-foreground">{p.periodName}</td>
                <td className="px-6 py-4 text-foreground/70">{p.totalEmployees} {t('common.employees', 'Karyawan')}</td>
                <td className="px-6 py-4 font-semibold text-foreground">
                  {p.totalNet.toLocaleString('id-ID')}
                </td>
                <td className="px-6 py-4">
                  <span className={`px-3 py-1 rounded-full text-xs font-medium border ${
                    p.status === 'COMPLETED' ? 'bg-green-50 text-green-700 border-green-200' :
                    p.status === 'DRAFT' ? 'bg-secondary text-foreground/80 border-border' :
                    p.status === 'APPROVED' ? 'bg-blue-50 text-blue-700 border-blue-200' :
                    p.status === 'REJECTED' ? 'bg-red-50 text-red-700 border-red-200' :
                    'bg-yellow-50 text-yellow-700 border-yellow-200'
                  }`}>
                    {p.status}
                  </span>
                </td>
                <td className="px-6 py-4 flex justify-end gap-2">
                  {p.status === 'AWAITING_APPROVAL' && (
                    <>
                      <button 
                        onClick={() => handleApprove(p.id)}
                        className="p-2 text-green-600 hover:bg-green-50 rounded-lg transition-colors"
                        title={t('common.approve', 'Setujui')}
                      >
                        <CheckCircle className="w-5 h-5" />
                      </button>
                      <button 
                        onClick={() => handleReject(p.id)}
                        className="p-2 text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                        title={t('common.reject', 'Tolak')}
                      >
                        <XCircle className="w-5 h-5" />
                      </button>
                    </>
                  )}
                  <button 
                    onClick={() => loadDetail(p.id)}
                    className="p-2 text-blue-600 hover:bg-blue-50 rounded-lg transition-colors"
                    title={t('common.viewDetail', 'Lihat Detail')}
                  >
                    <Search className="w-5 h-5" />
                  </button>
                  <button 
                    onClick={() => handleExport(p.id)}
                    className="p-2 text-foreground/70 hover:bg-secondary rounded-lg transition-colors"
                    title={t('common.exportExcel', 'Ekspor Excel')}
                  >
                    <Download className="w-5 h-5" />
                  </button>
                </td>
              </tr>
            ))}
            {payrolls.length === 0 && !loading && (
              <tr>
                <td colSpan="5" className="px-6 py-8 text-center text-foreground/60">
                  {t('directorPayroll.noData', 'Belum ada data penggajian')}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Detail Modal */}
      {selectedPayroll && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4 print:hidden">
          <div className="bg-card rounded-xl w-full max-w-6xl max-h-[90vh] overflow-hidden flex flex-col">
            <div className="p-6 border-b border-border flex justify-between items-center">
              <div>
                <h2 className="text-xl font-bold text-foreground">{t('directorPayroll.detailTitle', 'Detail Penggajian')}: {selectedPayroll.periodName}</h2>
                <p className="text-sm text-foreground/60 mt-1">Status: {selectedPayroll.status}</p>
              </div>
              <button onClick={() => setSelectedPayroll(null)} className="p-2 hover:bg-secondary rounded-lg">
                <XCircle className="w-6 h-6 text-foreground/50" />
              </button>
            </div>
            <div className="p-6 overflow-auto flex-1">
              <table className="w-full text-sm">
                <thead className="bg-secondary text-foreground/70 sticky top-0">
                  <tr>
                    <th className="p-3 text-left">{t('common.employee', 'Karyawan')}</th>
                    <th className="p-3 text-left">{t('common.deptShort', 'Dept')}</th>
                    <th className="p-3 text-right">{t('printSlip.baseSalary', 'Gaji Pokok')}</th>
                    <th className="p-3 text-right">{t('directorPayroll.colAttendance', 'Kehadiran')}</th>
                    <th className="p-3 text-right">{t('printSlip.overtime', 'Lembur')}</th>
                    <th className="p-3 text-right">{t('printSlip.deductions', 'Potongan')}</th>
                    <th className="p-3 text-right font-bold">{t('printSlip.netPay', 'Gaji Bersih')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {selectedPayroll.details?.map(d => (
                    <tr key={d.id} className="hover:bg-secondary">
                      <td className="p-3">
                        <div className="font-medium text-foreground">{d.employeeName}</div>
                        <div className="text-xs text-foreground/60">{d.employeeCode} | {d.employmentType}</div>
                      </td>
                      <td className="p-3">{d.department}</td>
                      <td className="p-3 text-right">Rp {d.baseSalary.toLocaleString('id-ID')}</td>
                      <td className="p-3 text-right">
                        <div>{t('attendanceStatuses.HADIR.label', 'Hadir')}: {d.daysPresent}</div>
                        <div className="text-red-500 text-xs">{t('attendanceStatuses.TERLAMBAT.label', 'Terlambat')}: {d.totalLateMinutes}m</div>
                      </td>
                      <td className="p-3 text-right">Rp {d.overtimePay.toLocaleString('id-ID')}</td>
                      <td className="p-3 text-right text-red-600">Rp {d.totalDeduction.toLocaleString('id-ID')}</td>
                      <td className="p-3 text-right font-bold text-blue-600">Rp {d.netPay.toLocaleString('id-ID')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {selectedPayroll.status === 'AWAITING_APPROVAL' && (
              <div className="p-6 border-t border-border bg-secondary flex justify-end gap-3">
                <button 
                  onClick={() => { setSelectedPayroll(null); handleReject(selectedPayroll.id); }}
                  className="px-6 py-2.5 bg-red-100 text-red-700 hover:bg-red-200 font-semibold rounded-lg"
                >
                  {t('common.reject', 'Tolak')}
                </button>
                <button 
                  onClick={() => { setSelectedPayroll(null); handleApprove(selectedPayroll.id); }}
                  className="px-6 py-2.5 bg-green-600 text-white hover:bg-green-700 font-semibold rounded-lg"
                >
                  {t('directorPayroll.approvePayrollBtn', 'Setujui Penggajian')}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default DirectorPayroll;
