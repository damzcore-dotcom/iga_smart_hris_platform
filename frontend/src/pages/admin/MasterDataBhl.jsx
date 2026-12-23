import React, { useState, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { 
  UserPlus, Search, Edit2, Trash2, X, AlertCircle, Loader2,
  FileSpreadsheet, Upload, Download, HardHat, ShieldCheck, BadgeDollarSign 
} from 'lucide-react';
import api, { employeeAPI, settingsAPI, payrollAPI, bhlTargetAPI } from '../../services/api';
import * as XLSX from 'xlsx';
import { writeFileWithDemo } from '../../utils/xlsxExport';
import { toJakartaDateString, getJakartaTodayString } from '../../utils/dateUtils';

export default function MasterDataBhl() {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const fileInputRef = useRef(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('ACTIVE');
  const [page, setPage] = useState(1);
  const [isImporting, setIsImporting] = useState(false);
  const PAGE_SIZE = 20;

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [newBhl, setNewBhl] = useState({
    name: '', employeeCode: '', dept: '', section: '', position: '', 
    idNumber: '', phone: '', joinDate: '', dailyWage: '', shiftId: '', status: 'ACTIVE',
    bhlType: 'FLAT', bhlJobRateId: ''
  });

  // Quick Shift Modal State
  const [isQuickShiftOpen, setIsQuickShiftOpen] = useState(false);
  const [quickShift, setQuickShift] = useState({
    name: '',
    startTime: '08:00',
    endTime: '16:00',
    breakStart: '12:00',
    breakEnd: '13:00'
  });

  // Quick Job Rate Modal State
  const [isQuickJobOpen, setIsQuickJobOpen] = useState(false);
  const [quickJob, setQuickJob] = useState({
    jobCode: '',
    jobName: '',
    unit: 'PCS',
    defaultTarget: 1000,
    targetWage: 50000
  });

  const { data: jobRatesData } = useQuery({
    queryKey: ['bhl-job-rates'],
    queryFn: bhlTargetAPI.getRates,
  });
  const jobRates = jobRatesData?.data || [];

  const createShiftMutation = useMutation({
    mutationFn: settingsAPI.createShift,
    onSuccess: (res) => {
      queryClient.invalidateQueries(['shifts']);
      if (res?.data?.id) {
        setNewBhl(prev => ({ ...prev, shiftId: res.data.id }));
      }
      setIsQuickShiftOpen(false);
      setQuickShift({ name: '', startTime: '08:00', endTime: '16:00', breakStart: '12:00', breakEnd: '13:00' });
    },
    onError: (err) => alert('Gagal membuat jam kerja: ' + (err.message || 'Error'))
  });

  const createJobRateMutation = useMutation({
    mutationFn: bhlTargetAPI.upsertRate,
    onSuccess: (res) => {
      queryClient.invalidateQueries(['bhl-job-rates']);
      if (res?.data?.id) {
        setNewBhl(prev => ({ 
          ...prev, 
          bhlJobRateId: res.data.id,
          dailyWage: res.data.targetWage || prev.dailyWage
        }));
      }
      setIsQuickJobOpen(false);
      setQuickJob({ jobCode: '', jobName: '', unit: 'PCS', defaultTarget: 1000, targetWage: 50000 });
    },
    onError: (err) => alert('Gagal membuat pekerjaan target: ' + (err.message || 'Error'))
  });

  const { data: settingsData } = useQuery({
    queryKey: ['settings'],
    queryFn: settingsAPI.getAll,
  });

  const { data, isLoading } = useQuery({
    queryKey: ['bhl_employees', { search: searchTerm, page, status: statusFilter }],
    queryFn: () => employeeAPI.getAll({ 
      search: searchTerm, 
      page, 
      limit: PAGE_SIZE, 
      onlyBhl: true, 
      status: statusFilter === 'All' ? 'All' : statusFilter 
    }),
    keepPreviousData: true,
  });

  // Query to fetch all BHLs for stats computation
  const { data: allBhlData } = useQuery({
    queryKey: ['bhl_employees_all'],
    queryFn: () => employeeAPI.getAll({ limit: 5000, onlyBhl: true }),
  });

  const { data: shiftsData } = useQuery({
    queryKey: ['shifts'],
    queryFn: settingsAPI.getShifts,
  });
  const shiftsList = shiftsData?.data || [];

  // Stats calculation
  const allBhlList = allBhlData?.data || [];
  const stats = {
    total: allBhlList.length,
    active: allBhlList.filter(e => e.status === 'Active').length,
    avgWage: allBhlList.length 
      ? Math.round(allBhlList.reduce((acc, curr) => acc + (curr.dailyRate || 0), 0) / allBhlList.length) 
      : 0
  };

  const addMutation = useMutation({
    mutationFn: async (payload) => {
      const { dailyWage, bhlType, bhlJobRateId, ...empData } = payload;
      const res = await employeeAPI.create(empData);
      if (res.data) {
        await payrollAPI.setEmployeeSalary(res.data.id, { 
          baseSalary: Number(dailyWage || 0),
          dailyRate: Number(dailyWage || 0),
          employmentType: 'HARIAN',
          salaryType: 'DAILY',
          bhlType: bhlType || 'FLAT',
          bhlJobRateId: bhlJobRateId ? Number(bhlJobRateId) : null,
        }).catch(e => console.error("Failed to save salary", e));
      }
      return res;
    },
    onSuccess: () => {
      queryClient.invalidateQueries(['bhl_employees']);
      queryClient.invalidateQueries(['bhl_employees_all']);
      queryClient.invalidateQueries(['employees-for-bhl']);
      setIsModalOpen(false);
    },
    onError: (error) => {
      alert(`${t('masterDataBhl.alerts.saveFailed')}${error.message || 'Unknown error'}`);
      console.error(error);
    }
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, data, dailyWage, bhlType, bhlJobRateId }) => {
      const res = await employeeAPI.update(id, data);
      await payrollAPI.setEmployeeSalary(id, { 
        baseSalary: Number(dailyWage || 0),
        dailyRate: Number(dailyWage || 0),
        employmentType: 'HARIAN',
        salaryType: 'DAILY',
        bhlType: bhlType || 'FLAT',
        bhlJobRateId: bhlJobRateId ? Number(bhlJobRateId) : null,
      }).catch(e => console.error("Failed to update salary", e));
      return res;
    },
    onSuccess: () => {
      queryClient.invalidateQueries(['bhl_employees']);
      queryClient.invalidateQueries(['bhl_employees_all']);
      queryClient.invalidateQueries(['employees-for-bhl']);
      setIsModalOpen(false);
    },
    onError: (error) => {
      alert(`${t('masterDataBhl.alerts.updateFailed')}${error.message || 'Unknown error'}`);
      console.error(error);
    }
  });

  const deleteMutation = useMutation({
    mutationFn: employeeAPI.remove,
    onSuccess: () => {
      queryClient.invalidateQueries(['bhl_employees']);
      queryClient.invalidateQueries(['bhl_employees_all']);
      queryClient.invalidateQueries(['employees-for-bhl']);
    },
    onError: (error) => {
      alert(`${t('masterDataBhl.alerts.deleteFailed')}${error.message || 'Unknown error'}`);
      console.error(error);
    }
  });

  const handleSave = (e) => {
    e.preventDefault();
    const { dailyWage, status, bhlType, bhlJobRateId, ...restBhl } = newBhl;
    const payload = {
      ...restBhl,
      employmentStatus: 'HARIAN',
      salaryCategory: 'HARIAN',
      status: status || 'ACTIVE',
      email: restBhl.email || `bhl_${Date.now()}@example.com`,
    };

    if (newBhl.dbId) {
      updateMutation.mutate({ id: newBhl.dbId, data: payload, dailyWage, bhlType, bhlJobRateId });
    } else {
      addMutation.mutate({ ...payload, dailyWage, bhlType, bhlJobRateId });
    }
  };

  const handleEdit = async (emp) => {
    let currentWage = '';
    let bhlType = 'FLAT';
    let bhlJobRateId = '';
    try {
      const sal = await payrollAPI.getEmployeeSalary(emp.dbId);
      const salaryObj = sal?.data?.salary;
      if (salaryObj) {
        currentWage = salaryObj.dailyRate || salaryObj.baseSalary || '';
        bhlType = salaryObj.bhlType || 'FLAT';
        bhlJobRateId = salaryObj.bhlJobRateId || '';
      }
    } catch(e) {}

    setNewBhl({
      dbId: emp.dbId,
      name: emp.name,
      employeeCode: emp.employeeCode,
      dept: emp.dept || '',
      section: emp.section || '',
      position: emp.position || '',
      idNumber: emp.idNumber || '',
      phone: emp.phone || '',
      joinDate: emp.joinDate ? toJakartaDateString(new Date(emp.joinDate)) : '',
      email: emp.email,
      dailyWage: currentWage,
      shiftId: emp.shiftId || '',
      status: emp.status === 'Active' ? 'ACTIVE' : emp.status === 'On Leave' ? 'ON_LEAVE' : 'TERMINATED',
      bhlType,
      bhlJobRateId
    });
    setIsModalOpen(true);
  };

  const openAddModal = () => {
    let defaultWage = '';
    if (settingsData?.data && settingsData.data.bhlDefaultDailyWage) {
      defaultWage = settingsData.data.bhlDefaultDailyWage;
    }
    setNewBhl({ 
      name: '', employeeCode: '', dept: '', section: '', position: '', 
      idNumber: '', phone: '', joinDate: '', dailyWage: defaultWage, shiftId: '', status: 'ACTIVE',
      bhlType: 'FLAT', bhlJobRateId: ''
    });
    setIsModalOpen(true);
  };

  const handleDelete = (emp) => {
    if (window.confirm(t('masterDataBhl.alerts.deleteConfirm', { name: emp.name }))) {
      deleteMutation.mutate(emp.dbId);
    }
  };

  const handleDownloadTemplate = () => {
    const headers = [
      'NIK', 'Nama', 'NIK KTP', 'No HP', 'Departemen', 'Bagian', 'Jabatan', 'Tanggal Masuk', 'Upah Harian', 'Status Kerja'
    ];
    const sampleRow = [
      'BHL-0001', 'Supriatna', '3213051202760001', '081234567890', 'CS', 'CS', 'Cleaner', '2026-04-01', '103000', 'HARIAN'
    ];
    const ws = XLSX.utils.aoa_to_sheet([headers, sampleRow]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Template BHL");
    
    ws['!cols'] = [
      {wch: 12}, {wch: 22}, {wch: 20}, {wch: 15}, {wch: 15}, {wch: 15}, {wch: 15}, {wch: 15}, {wch: 15}, {wch: 12}
    ];
    writeFileWithDemo(wb, "Template_Import_BHL.xlsx");
  };

  const handleExportExcel = async () => {
    try {
      const res = await employeeAPI.getAll({ 
        search: searchTerm, 
        limit: 5000, 
        onlyBhl: true, 
        status: statusFilter === 'All' ? 'All' : statusFilter 
      });
      const allBhl = res?.data || [];
      if (allBhl.length === 0) {
        alert(t("masterDataBhl.alerts.noDataExport"));
        return;
      }
      
      const lang = i18n.language || 'id';
      const isIndo = lang.startsWith('id');
      const isKo = lang.startsWith('ko');
      const isZh = lang.startsWith('zh');

      const headers = {
        no: isIndo ? 'No' : isKo ? '번호' : isZh ? '序号' : 'No',
        nik: 'NIK',
        name: isIndo ? 'Nama Lengkap' : isKo ? '성명' : isZh ? '姓名' : 'Full Name',
        ktp: isIndo ? 'No KTP / NIK' : isKo ? '주민번호/KTP' : isZh ? '身份证号' : 'ID Number',
        phone: isIndo ? 'Nomor HP' : isKo ? '전화번호' : isZh ? '电话号码' : 'Phone Number',
        dept: isIndo ? 'Departemen' : isKo ? '부서' : isZh ? '部门' : 'Department',
        section: isIndo ? 'Bagian / Section' : isKo ? '파트' : isZh ? '班组' : 'Section',
        position: isIndo ? 'Jabatan / Position' : isKo ? '직급' : isZh ? '职位' : 'Position',
        joinDate: isIndo ? 'Tanggal Bergabung' : isKo ? '입사일' : isZh ? '入职日期' : 'Join Date',
        dailyWage: isIndo ? 'Upah Harian (Rp)' : isKo ? '일급 (Rp)' : isZh ? '日薪 (Rp)' : 'Daily Wage (Rp)',
        status: isIndo ? 'Status Keaktifan' : isKo ? '상태' : isZh ? '状态' : 'Status'
      };

      const exportData = allBhl.map((item, idx) => {
        let statusLabel = item.status || 'Active';
        if (statusLabel === 'Active') {
          statusLabel = isIndo ? 'Aktif' : isKo ? '활성' : isZh ? '激活' : 'Active';
        } else if (statusLabel === 'On Leave') {
          statusLabel = isIndo ? 'Cuti' : isKo ? '휴가' : isZh ? '请假' : 'On Leave';
        } else {
          statusLabel = isIndo ? 'Nonaktif' : isKo ? '비활성' : isZh ? '非激活' : 'Inactive';
        }

        const localeStr = isIndo ? 'id-ID' : isKo ? 'ko-KR' : isZh ? 'zh-CN' : 'en-US';

        return {
          [headers.no]: idx + 1,
          [headers.nik]: item.employeeCode,
          [headers.name]: item.name,
          [headers.ktp]: item.idNumber || '-',
          [headers.phone]: item.phone || '-',
          [headers.dept]: item.dept || '-',
          [headers.section]: item.section || '-',
          [headers.position]: item.position || '-',
          [headers.joinDate]: item.joinDate ? new Date(item.joinDate).toLocaleDateString(localeStr) : '-',
          [headers.dailyWage]: item.dailyRate || 0,
          [headers.status]: statusLabel
        };
      });

      const ws = XLSX.utils.json_to_sheet(exportData);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, isIndo ? "Master Data BHL" : isKo ? "BHL 마스터 데이터" : isZh ? "BHL主数据" : "Master Data BHL");
      
      const wscols = [
        {wch: 5}, {wch: 15}, {wch: 25}, {wch: 22}, {wch: 15}, {wch: 18}, {wch: 18}, {wch: 18}, {wch: 18}, {wch: 18}, {wch: 15}
      ];
      ws['!cols'] = wscols;

      const filePrefix = isIndo ? 'Master_Data_BHL' : isKo ? 'BHL_마스터_데이터' : isZh ? 'BHL_主数据' : 'Master_Data_BHL';
      writeFileWithDemo(wb, `${filePrefix}_${getJakartaTodayString()}.xlsx`);
    } catch (error) {
      alert(t("masterDataBhl.alerts.exportFailed") + error.message);
    }
  };

  const handleImportExcel = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    
    setIsImporting(true);
    const jobId = Date.now().toString();
    try {
      await employeeAPI.importExcel(file, jobId);
      alert(t("masterDataBhl.alerts.importSuccess"));
      queryClient.invalidateQueries(['bhl_employees']);
      queryClient.invalidateQueries(['bhl_employees_all']);
      queryClient.invalidateQueries(['employees-for-bhl']);
    } catch (err) {
      alert(`${t('masterDataBhl.alerts.importFailed')}${err.message}`);
    } finally {
      setIsImporting(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const bhlList = data?.data || [];
  const totalRecords = data?.total || 0;
  const totalPages = data?.totalPages || 1;

  return (
    <div className="space-y-6">
      {/* Quick Statistics Widgets */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        <div className="bg-card p-5 rounded-2xl border border-border shadow-sm flex items-center justify-between group hover:border-border transition-all duration-300">
          <div className="space-y-2">
            <p className="text-[10px] font-bold text-foreground/50 uppercase tracking-widest">{t('masterDataBhl.totalRegistered')}</p>
            <h3 className="text-3xl font-black text-foreground">{stats.total} <span className="text-xs font-semibold text-foreground/50">{t('masterDataBhl.people')}</span></h3>
          </div>
          <div className="w-12 h-12 bg-secondary text-foreground/70 rounded-2xl flex items-center justify-center border border-border group-hover:scale-110 transition-all duration-300">
            <HardHat className="w-6 h-6" />
          </div>
        </div>

        <div className="bg-card p-5 rounded-2xl border border-blue-200 shadow-sm flex items-center justify-between group hover:border-blue-300 transition-all duration-300 bg-blue-50/10">
          <div className="space-y-2">
            <p className="text-[10px] font-bold text-blue-600/80 uppercase tracking-widest">{t('masterDataBhl.activeBhl')}</p>
            <h3 className="text-3xl font-black text-blue-600">{stats.active} <span className="text-xs font-semibold text-blue-500/70">{t('masterDataBhl.people')}</span></h3>
          </div>
          <div className="w-12 h-12 bg-blue-50 text-blue-600 rounded-2xl flex items-center justify-center border border-blue-100 group-hover:scale-110 transition-all duration-300">
            <ShieldCheck className="w-6 h-6" />
          </div>
        </div>

        <div className="bg-card p-5 rounded-2xl border border-blue-200 shadow-sm flex items-center justify-between group hover:border-blue-300 transition-all duration-300 bg-blue-50/10">
          <div className="space-y-2">
            <p className="text-[10px] font-bold text-blue-600/80 uppercase tracking-widest">{t('masterDataBhl.avgWage')}</p>
            <h3 className="text-3xl font-black text-blue-600">Rp {stats.avgWage.toLocaleString('id-ID')}</h3>
          </div>
          <div className="w-12 h-12 bg-blue-50 text-blue-600 rounded-2xl flex items-center justify-center border border-blue-100 group-hover:scale-110 transition-all duration-300">
            <BadgeDollarSign className="w-6 h-6" />
          </div>
        </div>
      </div>

      {/* Control Filter Bar */}
      <div className="flex flex-col xl:flex-row justify-between items-stretch xl:items-center gap-4 bg-card p-4 rounded-2xl border border-border shadow-sm">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative w-64">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-foreground/50" />
            <input 
              type="text" 
              placeholder={t('masterDataBhl.searchPlaceholder')} 
              value={searchTerm}
              onChange={e => { setSearchTerm(e.target.value); setPage(1); }}
              className="w-full pl-9 pr-4 py-2.5 bg-secondary border border-border rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
            />
          </div>

          <div className="flex items-center gap-2">
            <label className="text-[9px] font-bold text-foreground/70 uppercase tracking-wider">{t('masterDataBhl.statusLabel')}</label>
            <select
              value={statusFilter}
              onChange={e => { setStatusFilter(e.target.value); setPage(1); }}
              className="px-3 py-2 bg-secondary border border-border rounded-xl text-xs font-semibold text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/20 cursor-pointer transition-all"
            >
              <option value="ACTIVE">{t('masterDataBhl.statusActive')}</option>
              <option value="TERMINATED">{t('masterDataBhl.statusInactive')}</option>
              <option value="All">{t('masterDataBhl.statusAll')}</option>
            </select>
          </div>
        </div>

        {/* Action Utilities */}
        <div className="flex flex-wrap items-center gap-2.5">
          <input 
            type="file" 
            ref={fileInputRef} 
            onChange={handleImportExcel} 
            accept=".xlsx,.xls" 
            className="hidden" 
          />
          
          <button 
            onClick={handleDownloadTemplate}
            className="px-3 py-2 bg-card hover:bg-secondary text-foreground/80 hover:text-foreground border border-border rounded-xl text-[10px] font-bold uppercase tracking-wider flex items-center gap-1.5 transition-all active:scale-95"
            title={t('masterDataBhl.downloadTemplateTip', 'Download Template Excel BHL')}
          >
            <Download className="w-3.5 h-3.5 text-blue-500" />
            {t('masterDataBhl.template')}
          </button>

          <button 
            onClick={() => fileInputRef.current?.click()}
            disabled={isImporting}
            className="px-3 py-2 bg-card hover:bg-secondary text-foreground/80 hover:text-foreground border border-border rounded-xl text-[10px] font-bold uppercase tracking-wider flex items-center gap-1.5 transition-all active:scale-95 disabled:opacity-50"
          >
            {isImporting ? <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600" /> : <Upload className="w-3.5 h-3.5 text-blue-600" />}
            {t('masterDataBhl.import')}
          </button>

          <button 
            onClick={handleExportExcel}
            className="px-3 py-2 bg-card hover:bg-secondary text-foreground/80 hover:text-foreground border border-border rounded-xl text-[10px] font-bold uppercase tracking-wider flex items-center gap-1.5 transition-all active:scale-95"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-blue-700" />
            {t('masterDataBhl.export')}
          </button>

          <button 
            onClick={openAddModal}
            className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-[10px] font-bold uppercase tracking-wider flex items-center gap-1.5 shadow-sm transition-all active:scale-95"
          >
            <UserPlus className="w-3.5 h-3.5" /> {t('masterDataBhl.addBhl')}
          </button>
        </div>
      </div>

      {/* Main Table Grid */}
      <div className="bg-card border border-border rounded-2xl overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs whitespace-nowrap">
            <thead className="bg-secondary border-b border-border">
              <tr>
                <th className="px-6 py-4 text-[10px] font-bold text-foreground/70 uppercase tracking-wider">{t('masterDataBhl.table.nik')}</th>
                <th className="px-6 py-4 text-[10px] font-bold text-foreground/70 uppercase tracking-wider">{t('masterDataBhl.table.name')}</th>
                <th className="px-6 py-4 text-[10px] font-bold text-foreground/70 uppercase tracking-wider">{t('masterDataBhl.table.ktp')}</th>
                <th className="px-6 py-4 text-[10px] font-bold text-foreground/70 uppercase tracking-wider">{t('masterDataBhl.table.phone')}</th>
                <th className="px-6 py-4 text-[10px] font-bold text-foreground/70 uppercase tracking-wider">{t('masterDataBhl.table.deptSectionPos')}</th>
                <th className="px-6 py-4 text-[10px] font-bold text-foreground/70 uppercase tracking-wider">{t('masterDataBhl.table.joinDate')}</th>
                <th className="px-6 py-4 text-[10px] font-bold text-foreground/70 uppercase tracking-wider text-right">{t('masterDataBhl.table.dailyWage')}</th>
                <th className="px-6 py-4 text-[10px] font-bold text-foreground/70 uppercase tracking-wider text-center">{t('masterDataBhl.table.status')}</th>
                <th className="px-6 py-4 text-[10px] font-bold text-foreground/70 uppercase tracking-wider text-center">{t('masterDataBhl.table.actions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {isLoading ? (
                <tr>
                  <td colSpan="9" className="text-center py-12">
                    <Loader2 className="w-6 h-6 animate-spin text-blue-600 mx-auto mb-2" />
                    <p className="text-[10px] text-foreground/70 font-semibold uppercase tracking-wider">{t('masterDataBhl.table.loading')}</p>
                  </td>
                </tr>
              ) : bhlList.length === 0 ? (
                <tr>
                  <td colSpan="9" className="text-center py-12 text-foreground/70 text-xs">{t('masterDataBhl.table.noEmployees')}</td>
                </tr>
              ) : (
                bhlList.map(emp => (
                  <tr key={emp.dbId} className="hover:bg-blue-50/30 transition-colors">
                    <td className="px-6 py-3 font-semibold text-foreground">{emp.employeeCode}</td>
                    <td className="px-6 py-3 font-bold text-foreground">{emp.name}</td>
                    <td className="px-6 py-3 text-foreground/80">{emp.idNumber || '-'}</td>
                    <td className="px-6 py-3 text-foreground/80">{emp.phone || '-'}</td>
                    <td className="px-6 py-3 text-foreground/80">
                      {[emp.dept !== 'No Dept' ? emp.dept : '', emp.section, emp.position].filter(Boolean).join(' / ') || '-'}
                    </td>
                    <td className="px-6 py-3 text-foreground/80">{emp.joinDate ? new Date(emp.joinDate).toLocaleDateString() : '-'}</td>
                    <td className="px-6 py-3 text-right font-bold text-foreground">
                      Rp {(emp.dailyRate || 0).toLocaleString('id-ID')}
                    </td>
                    <td className="px-6 py-3 text-center">
                      <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[9px] font-bold ${
                        emp.status === 'Active' 
                          ? 'bg-blue-50 text-blue-700 border border-blue-200' 
                          : emp.status === 'On Leave'
                            ? 'bg-blue-50 text-blue-700 border border-blue-200'
                            : 'bg-secondary text-foreground/80 border border-border'
                      }`}>
                        {emp.status === 'Active' ? t('masterDataBhl.modal.statusActiveOption') : emp.status === 'On Leave' ? t('masterDataBhl.modal.statusLeaveOption') : t('masterDataBhl.table.statusInactive')}
                      </span>
                    </td>
                    <td className="px-6 py-3 text-center">
                      <div className="flex items-center justify-center gap-2">
                        <button onClick={() => handleEdit(emp)} className="p-1.5 bg-blue-50 text-blue-600 rounded-lg hover:bg-blue-100 transition-colors">
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button onClick={() => handleDelete(emp)} className="p-1.5 bg-rose-50 text-rose-600 rounded-lg hover:bg-rose-100 transition-colors">
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <div className="px-6 py-4 border-t border-border bg-secondary flex justify-between items-center text-[10px] font-semibold text-foreground/70">
          <span>{t('masterDataBhl.table.showing')} {totalRecords} {t('masterDataBhl.table.records')}</span>
          <div className="flex gap-2">
            <button disabled={page <= 1} onClick={() => setPage(p => p - 1)} className="px-3 py-1 bg-card border rounded hover:bg-secondary disabled:opacity-50">{t('masterDataBhl.table.prev')}</button>
            <span className="px-3 py-1 font-bold text-foreground">{t('masterDataBhl.table.pageOf', { page, total: totalPages })}</span>
            <button disabled={page >= totalPages} onClick={() => setPage(p => p + 1)} className="px-3 py-1 bg-card border rounded hover:bg-secondary disabled:opacity-50">{t('masterDataBhl.table.next')}</button>
          </div>
        </div>
      </div>

      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-slate-900/40 backdrop-blur-sm" onClick={() => setIsModalOpen(false)} />
          <div className="bg-card rounded-2xl w-full max-w-2xl relative z-10 overflow-hidden shadow-2xl animate-in zoom-in-95 duration-200 max-h-[90vh] overflow-y-auto">
            <div className="p-6 border-b border-border flex justify-between items-center bg-blue-50/50">
              <div>
                <h3 className="font-bold text-foreground text-lg">{newBhl.dbId ? t('masterDataBhl.modal.editTitle') : t('masterDataBhl.modal.addTitle')}</h3>
                <p className="text-xs text-foreground/70 mt-1">{t('masterDataBhl.modal.autoNotice')}</p>
              </div>
              <button onClick={() => setIsModalOpen(false)} className="p-2 hover:bg-border rounded-xl transition-colors">
                <X className="w-5 h-5 text-foreground/70" />
              </button>
            </div>
            
            <form onSubmit={handleSave} className="p-6">
              <div className="grid grid-cols-2 gap-5">
                <div>
                  <label className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider mb-1.5 block">{t('masterDataBhl.modal.nikField')}</label>
                  <input value={newBhl.employeeCode} onChange={e => setNewBhl({...newBhl, employeeCode: e.target.value})} readOnly={!!newBhl.dbId} className="w-full px-4 py-2.5 bg-secondary border border-border rounded-xl text-xs focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all" />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider mb-1.5 block">{t('masterDataBhl.modal.fullName')}</label>
                  <input required value={newBhl.name} onChange={e => setNewBhl({...newBhl, name: e.target.value})} className="w-full px-4 py-2.5 bg-card border border-border rounded-xl text-xs focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all" />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider mb-1.5 block">{t('masterDataBhl.modal.ktpField')}</label>
                  <input required value={newBhl.idNumber} onChange={e => setNewBhl({...newBhl, idNumber: e.target.value})} className="w-full px-4 py-2.5 bg-card border border-border rounded-xl text-xs focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all" />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider mb-1.5 block">{t('masterDataBhl.modal.phoneField')}</label>
                  <input value={newBhl.phone} onChange={e => setNewBhl({...newBhl, phone: e.target.value})} className="w-full px-4 py-2.5 bg-card border border-border rounded-xl text-xs focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all" />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider mb-1.5 block">{t('masterDataBhl.modal.deptField')}</label>
                  <input value={newBhl.dept} onChange={e => setNewBhl({...newBhl, dept: e.target.value})} className="w-full px-4 py-2.5 bg-card border border-border rounded-xl text-xs focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all" />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider mb-1.5 block">{t('masterDataBhl.modal.sectionField')}</label>
                  <input value={newBhl.section} onChange={e => setNewBhl({...newBhl, section: e.target.value})} className="w-full px-4 py-2.5 bg-card border border-border rounded-xl text-xs focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all" />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider mb-1.5 block">{t('masterDataBhl.modal.positionField')}</label>
                  <input value={newBhl.position} onChange={e => setNewBhl({...newBhl, position: e.target.value})} className="w-full px-4 py-2.5 bg-card border border-border rounded-xl text-xs focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all" />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-foreground/70 uppercase tracking-wider mb-1.5">{t('masterDataBhl.modal.joinDateField')}</label>
                  <input type="date" value={newBhl.joinDate} onChange={e => setNewBhl({...newBhl, joinDate: e.target.value})} className="w-full px-4 py-2.5 bg-card border border-border rounded-xl text-xs focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none transition-all" />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-[10px] font-bold text-foreground/70 uppercase tracking-wider">{t('masterDataBhl.modal.shiftField')}</label>
                    <button 
                      type="button" 
                      onClick={() => setIsQuickShiftOpen(true)}
                      className="text-[10px] font-bold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      + {t('masterDataBhl.quickShift.title', 'Buat Shift Baru')}
                    </button>
                  </div>
                  <select value={newBhl.shiftId} onChange={e => setNewBhl({...newBhl, shiftId: e.target.value})} className="w-full px-4 py-2.5 bg-card border border-border rounded-xl text-xs focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none transition-all cursor-pointer">
                    <option value="">{t('masterDataBhl.modal.selectShiftPlaceholder')}</option>
                    {shiftsList.map(shift => (
                      <option key={shift.id} value={shift.id}>{shift.name} ({shift.startTime} - {shift.endTime})</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-foreground/70 uppercase tracking-wider mb-1.5">{t('masterDataBhl.modal.statusField')}</label>
                  <select value={newBhl.status} onChange={e => setNewBhl({...newBhl, status: e.target.value})} className="w-full px-4 py-2.5 bg-card border border-border rounded-xl text-xs focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none transition-all cursor-pointer">
                    <option value="ACTIVE">{t('masterDataBhl.modal.statusActiveOption')}</option>
                    <option value="ON_LEAVE">{t('masterDataBhl.modal.statusLeaveOption')}</option>
                    <option value="TERMINATED">{t('masterDataBhl.modal.statusTerminatedOption')}</option>
                  </select>
                </div>
                <div className="col-span-2 space-y-3 bg-secondary/50 p-4 rounded-xl border border-border">
                  <label className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider block">
                    {t('masterDataBhl.modal.wageSchemeLabel', 'Skema Upah BHL')} <span className="text-rose-500">*</span>
                  </label>
                  <div className="grid grid-cols-2 gap-3">
                    <label className={`flex items-center gap-2 p-3 rounded-xl border cursor-pointer transition-all ${
                      newBhl.bhlType === 'FLAT' ? 'bg-primary-light border-primary text-primary font-bold' : 'bg-card border-border text-foreground/70'
                    }`}>
                      <input
                        type="radio"
                        name="bhlType"
                        value="FLAT"
                        checked={newBhl.bhlType === 'FLAT'}
                        onChange={() => setNewBhl({ ...newBhl, bhlType: 'FLAT' })}
                        className="accent-primary"
                      />
                      <div>
                        <div className="text-xs">{t('masterDataBhl.modal.dailyFlat', 'Harian Flat')}</div>
                        <div className="text-[9px] font-normal opacity-70">Maintenance, WWTP, Helper</div>
                      </div>
                    </label>

                    <label className={`flex items-center gap-2 p-3 rounded-xl border cursor-pointer transition-all ${
                      newBhl.bhlType === 'TARGET' ? 'bg-amber-50 border-amber-500 text-amber-900 font-bold' : 'bg-card border-border text-foreground/70'
                    }`}>
                      <input
                        type="radio"
                        name="bhlType"
                        value="TARGET"
                        checked={newBhl.bhlType === 'TARGET'}
                        onChange={() => setNewBhl({ ...newBhl, bhlType: 'TARGET' })}
                        className="accent-amber-600"
                      />
                      <div>
                        <div className="text-xs">{t('masterDataBhl.modal.targetOutput', 'Berbasis Target Output')}</div>
                        <div className="text-[9px] font-normal opacity-70">Buang Benang, Finishing, Borongan</div>
                      </div>
                    </label>
                  </div>

                  {newBhl.bhlType === 'TARGET' && (
                    <div className="pt-2 animate-in fade-in duration-200">
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider block">
                          Pekerjaan Target Default
                        </label>
                        <button
                          type="button"
                          onClick={() => setIsQuickJobOpen(true)}
                          className="text-[10px] font-bold text-amber-600 dark:text-amber-400 hover:underline cursor-pointer"
                        >
                          + {t('masterDataBhl.quickJob.title', 'Buat Pekerjaan Target Baru')}
                        </button>
                      </div>
                      <select
                        value={newBhl.bhlJobRateId || ''}
                        onChange={(e) => {
                          const selId = e.target.value;
                          const found = jobRates.find(jr => String(jr.id) === String(selId));
                          setNewBhl({ 
                            ...newBhl, 
                            bhlJobRateId: selId,
                            dailyWage: found ? found.targetWage : newBhl.dailyWage
                          });
                        }}
                        className="w-full px-4 py-2.5 bg-card border border-border rounded-xl text-xs font-semibold text-foreground outline-none cursor-pointer"
                      >
                        <option value="">{t('masterDataBhl.modal.selectTargetJob', 'Pilih Jenis Pekerjaan Target...')}</option>
                        {jobRates.map(jr => (
                          <option key={jr.id} value={jr.id}>
                            {jr.jobName} (Target: {jr.defaultTarget} {jr.unit} = Rp {jr.targetWage.toLocaleString('id-ID')})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>

                <div className="col-span-2">
                  <label className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider mb-1.5 block">
                    {newBhl.bhlType === 'TARGET' ? t('masterDataBhl.modal.targetStdWageField', 'Upah Standar Target / Hari (Rp)') : t('masterDataBhl.modal.wageField')}
                  </label>
                  <input type="number" value={newBhl.dailyWage} onChange={e => setNewBhl({...newBhl, dailyWage: e.target.value})} className="w-full px-4 py-2.5 bg-card border border-border rounded-xl text-xs focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-bold text-foreground" placeholder={t('masterDataBhl.modal.wagePlaceholder')} />
                </div>
              </div>
              
              <div className="mt-8 flex justify-end gap-3">
                <button type="button" onClick={() => setIsModalOpen(false)} className="px-5 py-2.5 text-xs font-bold text-foreground/80 hover:bg-secondary rounded-xl transition-all">{t('common.cancel')}</button>
                <button type="submit" disabled={addMutation.isPending || updateMutation.isPending} className="px-6 py-2.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl shadow-sm hover:shadow transition-all disabled:opacity-50">
                  {addMutation.isPending || updateMutation.isPending ? t('common.saving') : t('common.save')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* QUICK SHIFT MODAL */}
      {isQuickShiftOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-in fade-in">
          <div className="bg-card border border-border rounded-2xl p-6 w-full max-w-md shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-border">
              <h4 className="text-sm font-bold text-foreground">{t('masterDataBhl.quickShift.title', 'Buat Jam Kerja (Shift) Baru')}</h4>
              <button onClick={() => setIsQuickShiftOpen(false)} className="text-muted-foreground hover:text-foreground">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider block mb-1">{t('masterDataBhl.quickShift.nameLabel', 'Nama Shift / Jam Kerja *')}</label>
                <input
                  type="text"
                  placeholder={t('masterDataBhl.quickShift.namePlaceholder', 'Contoh: Shift Pagi BHL, WWTP Pagi')}
                  value={quickShift.name}
                  onChange={e => setQuickShift({ ...quickShift, name: e.target.value })}
                  className="w-full px-3 py-2 bg-card border border-border rounded-xl text-xs font-semibold outline-none focus:border-blue-500"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider block mb-1">{t('masterDataBhl.quickShift.startLabel', 'Jam Masuk *')}</label>
                  <input
                    type="time"
                    value={quickShift.startTime}
                    onChange={e => setQuickShift({ ...quickShift, startTime: e.target.value })}
                    className="w-full px-3 py-2 bg-card border border-border rounded-xl text-xs font-bold outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider block mb-1">{t('masterDataBhl.quickShift.endLabel', 'Jam Pulang *')}</label>
                  <input
                    type="time"
                    value={quickShift.endTime}
                    onChange={e => setQuickShift({ ...quickShift, endTime: e.target.value })}
                    className="w-full px-3 py-2 bg-card border border-border rounded-xl text-xs font-bold outline-none focus:border-blue-500"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider block mb-1">{t('masterDataBhl.quickShift.breakStart', 'Mulai Istirahat')}</label>
                  <input
                    type="time"
                    value={quickShift.breakStart}
                    onChange={e => setQuickShift({ ...quickShift, breakStart: e.target.value })}
                    className="w-full px-3 py-2 bg-card border border-border rounded-xl text-xs font-bold outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider block mb-1">{t('masterDataBhl.quickShift.breakEnd', 'Selesai Istirahat')}</label>
                  <input
                    type="time"
                    value={quickShift.breakEnd}
                    onChange={e => setQuickShift({ ...quickShift, breakEnd: e.target.value })}
                    className="w-full px-3 py-2 bg-card border border-border rounded-xl text-xs font-bold outline-none focus:border-blue-500"
                  />
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-border">
              <button
                type="button"
                onClick={() => setIsQuickShiftOpen(false)}
                className="px-4 py-2 text-xs font-bold text-muted-foreground hover:bg-secondary rounded-xl"
              >
                {t('common.cancel', 'Batal')}
              </button>
              <button
                type="button"
                disabled={!quickShift.name || !quickShift.startTime || !quickShift.endTime || createShiftMutation.isPending}
                onClick={() => createShiftMutation.mutate(quickShift)}
                className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl disabled:opacity-50"
              >
                {createShiftMutation.isPending ? t('common.saving', 'Menyimpan...') : t('masterDataBhl.quickShift.saveBtn', 'Simpan Shift')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* QUICK JOB RATE MODAL */}
      {isQuickJobOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-in fade-in">
          <div className="bg-card border border-border rounded-2xl p-6 w-full max-w-md shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-border">
              <h4 className="text-sm font-bold text-foreground">{t('masterDataBhl.quickJob.title', 'Buat Pekerjaan Target Baru')}</h4>
              <button onClick={() => setIsQuickJobOpen(false)} className="text-muted-foreground hover:text-foreground">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider block mb-1">{t('masterDataBhl.quickJob.nameLabel', 'Nama Pekerjaan *')}</label>
                <input
                  type="text"
                  placeholder={t('masterDataBhl.quickJob.namePlaceholder', 'Contoh: Buang Benang Kaos, Finishing')}
                  value={quickJob.jobName}
                  onChange={e => {
                    const name = e.target.value;
                    const code = 'JOB-' + name.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
                    setQuickJob({ ...quickJob, jobName: name, jobCode: quickJob.jobCode || code });
                  }}
                  className="w-full px-3 py-2 bg-card border border-border rounded-xl text-xs font-semibold outline-none focus:border-amber-500"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider block mb-1">{t('bhlTarget.jobCodeLabel', 'Kode Pekerjaan')}</label>
                  <input
                    type="text"
                    placeholder="TRIM-01"
                    value={quickJob.jobCode}
                    onChange={e => setQuickJob({ ...quickJob, jobCode: e.target.value.toUpperCase() })}
                    className="w-full px-3 py-2 bg-card border border-border rounded-xl text-xs font-mono font-bold outline-none focus:border-amber-500"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider block mb-1">{t('masterDataBhl.quickJob.unitLabel', 'Satuan Unit')}</label>
                  <select
                    value={quickJob.unit}
                    onChange={e => setQuickJob({ ...quickJob, unit: e.target.value })}
                    className="w-full px-3 py-2 bg-card border border-border rounded-xl text-xs font-bold outline-none focus:border-amber-500 cursor-pointer"
                  >
                    <option value="PCS">PCS</option>
                    <option value="LUSIN">LUSIN</option>
                    <option value="LEMBAR">LEMBAR</option>
                    <option value="SET">SET</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider block mb-1">{t('masterDataBhl.quickJob.dailyTargetLabel', 'Target Harian *')}</label>
                  <input
                    type="number"
                    value={quickJob.defaultTarget}
                    onChange={e => setQuickJob({ ...quickJob, defaultTarget: Number(e.target.value) || 0 })}
                    className="w-full px-3 py-2 bg-card border border-border rounded-xl text-xs font-bold outline-none focus:border-amber-500"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider block mb-1">{t('masterDataBhl.quickJob.targetWageLabel', 'Upah Target (Rp) *')}</label>
                  <input
                    type="number"
                    value={quickJob.targetWage}
                    onChange={e => setQuickJob({ ...quickJob, targetWage: Number(e.target.value) || 0 })}
                    className="w-full px-3 py-2 bg-card border border-border rounded-xl text-xs font-bold outline-none focus:border-amber-500"
                  />
                </div>
              </div>
              <div className="bg-amber-500/10 border border-amber-500/20 p-2.5 rounded-xl text-[11px] text-amber-700 dark:text-amber-400">
                Tarif Dihitung: <strong>Rp {quickJob.defaultTarget > 0 ? (quickJob.targetWage / quickJob.defaultTarget).toLocaleString('id-ID') : 0} / {quickJob.unit}</strong>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-border">
              <button
                type="button"
                onClick={() => setIsQuickJobOpen(false)}
                className="px-4 py-2 text-xs font-bold text-muted-foreground hover:bg-secondary rounded-xl"
              >
                {t('common.cancel', 'Batal')}
              </button>
              <button
                type="button"
                disabled={!quickJob.jobName || !quickJob.defaultTarget || !quickJob.targetWage || createJobRateMutation.isPending}
                onClick={() => createJobRateMutation.mutate(quickJob)}
                className="px-5 py-2 bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold rounded-xl disabled:opacity-50"
              >
                {createJobRateMutation.isPending ? t('common.saving', 'Menyimpan...') : t('masterDataBhl.quickJob.saveBtn', 'Simpan Pekerjaan')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
