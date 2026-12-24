import { useState, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useLocation, useNavigate } from 'react-router-dom';
import { employeeAPI, settingsAPI, payrollAPI, deviceAPI, fingerprintAPI, getFileUrl } from '../../services/api';
import { loadFaceModels, faceapi } from '../../utils/faceModelLoader';
import * as XLSX from 'xlsx';
import { writeFileWithDemo } from '../../utils/xlsxExport';
import { 
  Search, Filter, CheckCircle2, Clock, UserPlus, FileSpreadsheet, Upload, X, Download, Save, Camera,
  ScanFace, Loader2, AlertCircle, RefreshCw, ShieldCheck, ChevronRight, ChevronUp, ChevronDown, FileText, Banknote, Printer, Fingerprint, Trash2, Users, UserMinus
} from 'lucide-react';
import PrintableIDCard from '../../components/admin/PrintableIDCard';
import EmployeeTable from '../../components/admin/employee/EmployeeTable';
import EmployeeFormModal from '../../components/admin/employee/EmployeeFormModal';
import EmployeeOnboardingDeviceModal from '../../components/admin/employee/EmployeeOnboardingDeviceModal';
import { toJakartaDateString } from '../../utils/dateUtils';

const emptyEmployee = { 
  employeeCode: '',
  name: '', dept: '', division: '', locationId: '', idNumber: '', cardNo: '', verifyCode: 'Face ID', 
  email: '', phone: '', position: '', grade: '', section: '', employmentStatus: '', contractDuration: '', 
  faceId: '', facePhoto: '', faceDescriptor: null, bpjsTk: '', bpjsKesehatan: '', npwp: '', ptkpStatus: '', kkNumber: '', 
  birthPlace: '', address: '', education: '', major: '', religion: '', maritalStatus: '', numberOfChildren: 0, 
  fatherName: '', motherName: '', spouseName: '', emergencyContact: '', notes: '',
  joinDate: '', contractEnd: '', birthDate: '', terminationDate: '', terminationReason: '',
  leaveQuota: 12, remainingLeave: 12, profilePhoto: '',
  status: 'Active'
};


const Employees = ({ isReadOnly = false }) => {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const location = useLocation();
  const navigate = useNavigate();
  const [searchTerm, setSearchTerm] = useState('');
  const [deptFilter, setDeptFilter] = useState('');
  const [sectionFilter, setSectionFilter] = useState('');
  const [positionFilter, setPositionFilter] = useState('');
  const [empStatusFilter, setEmpStatusFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('ACTIVE');
  const [locationFilter, setLocationFilter] = useState('');
  const [selectedStatsFilter, setSelectedStatsFilter] = useState('');
  const [isImportModalOpen, setImportModalOpen] = useState(false);
  const [isExporting, setIsExporting] = useState(false);

  const [importResult, setImportResult] = useState(null);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [isAddModalOpen, setAddModalOpen] = useState(false);
  const [onboardingEmployee, setOnboardingEmployee] = useState(null);
  const [newEmployee, setNewEmployee] = useState(emptyEmployee);
  const [activeTab, setActiveTab] = useState('basic');
  const [isQuickShiftModalOpen, setQuickShiftModalOpen] = useState(false);

  const [quickShiftForm, setQuickShiftForm] = useState({ departmentId: '', shiftId: '' });
  const [page, setPage] = useState(1);
  const [sortConfig, setSortConfig] = useState({ key: 'name', direction: 'asc' });
  const [printIDCardEmp, setPrintIDCardEmp] = useState(null);
  const [printBulkIDCards, setPrintBulkIDCards] = useState(null);
  const [companySettings, setCompanySettings] = useState({});
  const [idCardConfig, setIdCardConfig] = useState(null);
  const [cameFromPage, setCameFromPage] = useState(null);
  const PAGE_SIZE = 25;
  
  const [modelsLoaded, setModelsLoaded] = useState(false);

  const handleSort = (key) => {
    setSortConfig(prev => ({
      key,
      direction: prev.key === key && prev.direction === 'asc' ? 'desc' : 'asc'
    }));
    setPage(1);
  };

  const handleStatsFilterChange = (filterType) => {
    setSelectedStatsFilter(prev => prev === filterType ? '' : filterType);
    setPage(1);
  };

  const isFirstFilterMount = useRef(true);
  useEffect(() => {
    if (isFirstFilterMount.current) {
      isFirstFilterMount.current = false;
      return;
    }
    setPage(1);
  }, [searchTerm, deptFilter, sectionFilter, positionFilter, empStatusFilter, locationFilter, statusFilter, selectedStatsFilter]);

  useEffect(() => {
    const loadModels = async () => {
      try {
        await loadFaceModels();
        setModelsLoaded(true);
      } catch (err) {
        console.error('Failed to load face models', err);
      }
    };
    loadModels();
    
    const fetchSettings = async () => {
      try {
        const res = await settingsAPI.getAll();
        setCompanySettings(res.data);
        if (res.data.idCardConfig) {
           setIdCardConfig(JSON.parse(res.data.idCardConfig));
        }
      } catch(e) {}
    };
    fetchSettings();
  }, []);

  useEffect(() => {
    if (location.state && location.state.editEmployeeCode) {
      const code = location.state.editEmployeeCode;
      setCameFromPage(location.state.cameFrom || '/admin/contracts');
      // Clear navigation state to prevent re-opening modal on refresh
      navigate(location.pathname, { replace: true, state: null });
      
      const fetchAndEdit = async () => {
        try {
          const res = await employeeAPI.getAll({ search: code });
          if (res.success && res.data && res.data.length > 0) {
            handleEditEmployee(res.data[0]);
            setActiveTab('hr'); // Directly open "Informasi Kerja" tab for PKWT updates
          }
        } catch (err) {
          console.error(err);
        }
      };
      fetchAndEdit();
    }
  }, [location.state]);

  const { data, isLoading } = useQuery({
    queryKey: ['employees', { search: searchTerm, dept: deptFilter, section: sectionFilter, position: positionFilter, empStatus: empStatusFilter, status: statusFilter, locationId: locationFilter, page, sortBy: sortConfig.key, order: sortConfig.direction, selectedStatsFilter }],
    queryFn: () => employeeAPI.getAll({ 
      search: searchTerm, 
      dept: deptFilter, 
      section: sectionFilter, 
      position: positionFilter, 
      empStatus: empStatusFilter,
      status: statusFilter !== 'All' ? statusFilter : undefined,
      locationId: locationFilter,
      page, 
      limit: PAGE_SIZE, 
      sortBy: sortConfig.key, 
      order: sortConfig.direction, 
      excludeBhl: true,
      noFingerprint: selectedStatsFilter === 'noFingerprint' ? 'true' : undefined,
      noFace: selectedStatsFilter === 'noFace' ? 'true' : undefined
    }),
    keepPreviousData: true,
  });

  const { data: optionsData } = useQuery({
    queryKey: ['master-options', { dept: deptFilter }],
    queryFn: () => employeeAPI.getMasterOptions({ dept: deptFilter }),
  });

  const { data: shiftsData } = useQuery({
    queryKey: ['shifts'],
    queryFn: () => settingsAPI.getShifts(),
  });

  const { data: devicesData } = useQuery({
    queryKey: ['devices'],
    queryFn: () => deviceAPI.getAll(),
  });

  const { data: locationsData } = useQuery({
    queryKey: ['locations'],
    queryFn: () => settingsAPI.getLocations(),
  });

  const shifts = shiftsData?.data || [];
  const devices = devicesData?.data || [];
  const locations = locationsData?.data || [];
  const masterOptions = optionsData?.data || { grades: [], positions: [], sections: [], employmentStatuses: [], contractDurations: [], departments: [] };
  const toSelectOptions = (arr) => arr.map(i => {
    if (typeof i === 'object') return { label: i.name, value: i.name };
    return { label: i, value: i };
  });

  const invalidateEmployeeStats = () => {
    queryClient.invalidateQueries({ queryKey: ['employees'] });
    queryClient.invalidateQueries({ queryKey: ['all-employees-biometrics'] });
    queryClient.invalidateQueries({ queryKey: ['all-employees-terminated'] });
    queryClient.invalidateQueries({ queryKey: ['pkwt-alerts'] });
    queryClient.invalidateQueries({ queryKey: ['master-options'] });
  };

  const batchShiftMutation = useMutation({
    mutationFn: employeeAPI.batchUpdateShift,
    onSuccess: (res) => {
      invalidateEmployeeStats();
      setQuickShiftModalOpen(false);
      alert(res.message || 'Shift berhasil diperbarui!');
    },
    onError: (err) => alert(`Error: ${err.message}`)
  });

  const createMutation = useMutation({
    mutationFn: employeeAPI.create,
    onSuccess: (res) => {
      invalidateEmployeeStats();
      setAddModalOpen(false);
      setNewEmployee(emptyEmployee);
      setActiveTab('basic');
      const createdEmp = res?.data;
      // Buka dialog sinkronisasi & registrasi sidik jari ke mesin jika ada mesin terdaftar
      if (createdEmp && createdEmp.id && devices.length > 0) {
        setOnboardingEmployee(createdEmp);
      } else {
        alert(`Karyawan ${createdEmp?.name || ''} berhasil ditambahkan!${createdEmp?.fingerPrintId ? `\nID Sidik Jari (No. AC): ${createdEmp.fingerPrintId}` : ''}`);
      }
    },
    onError: (err) => alert(`Error: ${err.message}`)
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, data }) => employeeAPI.update(id, data),
    onSuccess: (res) => {
      invalidateEmployeeStats();
      setAddModalOpen(false);
      setNewEmployee(emptyEmployee);
      setActiveTab('basic');
      let msg = 'Data karyawan berhasil diperbarui!';
      if (res?.deviceSyncSummary?.results?.length > 0) {
        const lines = res.deviceSyncSummary.results.map(r => `• ${r.deviceName}: ${r.message}`);
        msg += `\n\nHasil Sinkronisasi Mesin Fingerprint:\n${lines.join('\n')}`;
      }
      alert(msg);
      if (cameFromPage) {
        const dest = cameFromPage;
        setCameFromPage(null);
        navigate(dest);
      }
    },
    onError: (err) => alert(`Pembaruan gagal: ${err.message}`)
  });

  const pushFingerMutation = useMutation({
    mutationFn: ({ deviceId, employeeIds }) => fingerprintAPI.pushUsers(deviceId, employeeIds),
    onSuccess: (res) => {
      alert(res.message || 'Pengguna berhasil dikirim ke mesin');
    },
    onError: (err) => alert(`Gagal mengirim ke mesin: ${err.message}`)
  });

  const pullFingerMutation = useMutation({
    mutationFn: ({ deviceId, uids }) => fingerprintAPI.pullTemplates(deviceId, uids),
    onSuccess: (res) => {
      alert(res.message || 'Templat sidik jari berhasil ditarik dan disinkronkan');
      invalidateEmployeeStats();
    },
    onError: (err) => alert(`Gagal menarik dari mesin: ${err.message}`)
  });

  const deleteMutation = useMutation({
    mutationFn: (id) => employeeAPI.remove(id),
    onSuccess: () => {
      invalidateEmployeeStats();
      alert('Karyawan berhasil dihapus dari sistem.');
    },
    onError: (err) => alert(`Gagal menghapus: ${err.message}`)
  });

  const handleDeleteEmployee = (emp) => {
    const msg = `⚠️ PERINGATAN!\n\nAnda akan menghapus permanen karyawan:\n• Nama: ${emp.name}\n• NIK: ${emp.id}\n• Dept: ${emp.dept}\n\nSemua data absensi, cuti, dan koreksi karyawan ini juga akan terhapus.\n\nLanjutkan?`;
    if (window.confirm(msg)) {
      deleteMutation.mutate(emp.dbId);
    }
  };

  const filteredEmployees = data?.data || [];
  const totalPages = data?.totalPages || 1;
  const totalEmployees = data?.total || 0;

  const handleImport = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    
    setIsUploading(true);
    setUploadProgress(0);
    const jobId = Date.now().toString();

    const progressInterval = setInterval(async () => {
      try {
        const res = await employeeAPI.getImportProgress(jobId);
        if (res && res.progress !== undefined) {
          setUploadProgress(res.progress);
        }
      } catch (err) {
        console.error('Progress fetch failed', err);
      }
    }, 500);

    try {
      const res = await employeeAPI.importExcel(file, jobId);
      setUploadProgress(100);
      clearInterval(progressInterval);
      setImportResult(res);
      invalidateEmployeeStats();
    } catch (err) {
      clearInterval(progressInterval);
      alert(`Import Failed: ${err.message}`);
    } finally {
      clearInterval(progressInterval);
      setTimeout(() => {
        setIsUploading(false);
        setUploadProgress(0);
      }, 1000);
    }
  };

  const handleAddEmployee = async (e) => {
    e.preventDefault();

    // Validasi prioritas: status karyawan WAJIB dipilih, dan tanggal sesuai status agar
    // tidak ada kesalahan input. (Field tab "Informasi Kerja" tak selalu ter-render,
    // jadi divalidasi di sini, bukan hanya lewat 'required' bawaan browser.)
    const es = (newEmployee.employmentStatus || '').toString().trim();
    const up = es.toUpperCase();
    const isContract = up.includes('PKWT') || up.includes('KONTRAK');
    const isTraining = up.includes('TRAINING');
    const isKeluar = up.includes('KELUAR') || up.includes('OUT');

    const fail = (msg) => { alert(msg); setActiveTab('hr'); };

    if (!es) { return fail('Silakan pilih Status Karyawan terlebih dahulu (tab Informasi Kerja).'); }
    if (!newEmployee.joinDate) { return fail('Tanggal Masuk wajib diisi.'); }
    if ((isContract || isTraining) && !newEmployee.contractEnd) {
      return fail(`Tanggal Selesai ${isTraining ? 'Training' : 'Kontrak'} wajib diisi untuk status ${isTraining ? 'Training' : 'Kontrak (PKWT)'}.`);
    }
    if (isKeluar && !newEmployee.terminationDate) {
      return fail('Tanggal Keluar wajib diisi untuk status Keluar.');
    }

    if (newEmployee.dbId) {
      const {
        originalEmployeeCode,
        originalFingerPrintId,
        salary: _salary,
        department: _department,
        shift: _shift,
        faceEmbeddingV2: _faceEmbeddingV2,
        faceSamples: _faceSamples,
        faceIdDisplay: _faceIdDisplay,
        dailyRate: _dailyRate,
        dbId: _dbId,
        id: _id,
        ...payload
      } = newEmployee;
      const newCode = (payload.employeeCode || '').toString().trim();
      const oldCode = (originalEmployeeCode || '').toString().trim();
      const newFinger = (payload.fingerPrintId || '').toString().trim();
      const oldFinger = (originalFingerPrintId || '').toString().trim();

      if (!newCode) {
        alert('NIK tidak boleh kosong.');
        setActiveTab('basic');
        return;
      }

      if (oldCode && newCode !== oldCode) {
        try {
          const chk = await employeeAPI.checkNikDuplicate(newCode, newEmployee.dbId);
          if (chk.isDuplicate) {
            alert(`NIK ${newCode} sudah dipakai oleh ${chk.usedBy || 'data lain'}. Gunakan NIK lain.`);
            setActiveTab('basic');
            return;
          }
        } catch (err) {
          alert(`Gagal memeriksa ketersediaan NIK: ${err.message}`);
          return;
        }
        const ok = window.confirm(
          `NIK akan diubah dari ${oldCode} → ${newCode}.\n\n` +
          `• Username login karyawan ikut berubah menjadi ${newCode}.\n` +
          `• Riwayat absensi, cuti & gaji tetap aman.\n\nLanjutkan?`
        );
        if (!ok) return;
      }

      if (newFinger !== oldFinger) {
        if (newFinger) {
          try {
            const fpChk = await employeeAPI.checkFingerIdDuplicate(newFinger, newEmployee.dbId);
            if (fpChk.validFormat === false) {
              alert(fpChk.message || 'Format ID Sidik Jari tidak valid (maksimal 9 karakter tanpa spasi).');
              setActiveTab('basic');
              return;
            }
            if (fpChk.isDuplicate) {
              alert(`ID Sidik Jari ${newFinger} sudah dipakai oleh ${fpChk.usedBy || 'karyawan lain'}. Gunakan ID lain.`);
              setActiveTab('basic');
              return;
            }
          } catch (err) {
            alert(`Gagal memeriksa ketersediaan ID Sidik Jari: ${err.message}`);
            return;
          }
        }
        const willSync = payload.syncToDevices !== false && !!newFinger;
        const okFp = window.confirm(
          `ID Sidik Jari (No. AC) akan diubah dari ${oldFinger || '(Kosong)'} → ${newFinger || '(Kosong)'}.\n\n` +
          (willSync
            ? `• Sistem akan mengecek konflik & menyinkronkan PIN baru ke mesin fingerprint sebelumnya (sidik jari tetap utuh).\n`
            : `• Perubahan hanya disimpan di database tanpa menyinkronkan ke mesin.\n`) +
          `• Riwayat absensi lama di database tetap aman.\n\nLanjutkan?`
        );
        if (!okFp) return;
      }

      updateMutation.mutate({
        id: newEmployee.dbId,
        data: {
          ...payload,
          employeeCode: newCode,
          fingerPrintId: newFinger,
          syncToDevices: payload.syncToDevices !== false
        }
      });
    } else {
      const newFinger = (newEmployee.fingerPrintId || '').toString().trim();
      if (newFinger) {
        try {
          const fpChk = await employeeAPI.checkFingerIdDuplicate(newFinger);
          if (fpChk.validFormat === false) {
            alert(fpChk.message || 'Format ID Sidik Jari tidak valid.');
            setActiveTab('basic');
            return;
          }
          if (fpChk.isDuplicate) {
            alert(`ID Sidik Jari ${newFinger} sudah dipakai oleh ${fpChk.usedBy || 'karyawan lain'}.`);
            setActiveTab('basic');
            return;
          }
        } catch (err) {
          alert(`Gagal memeriksa ketersediaan ID Sidik Jari: ${err.message}`);
          return;
        }
      }
      createMutation.mutate(newEmployee);
    }
  };

  const handleEditEmployee = (emp) => {
    const rawStatus = (emp.status || '').toUpperCase();
    const normalizedStatus = rawStatus === 'TERMINATED' ? 'Terminated' : (rawStatus === 'ON_LEAVE' || rawStatus === 'ON LEAVE' ? 'On Leave' : 'Active');
    setNewEmployee({
      ...emp,
      dbId: emp.dbId,
      employeeCode: emp.id, 
      originalEmployeeCode: emp.id,
      fingerPrintId: emp.fingerPrintId || '',
      originalFingerPrintId: emp.fingerPrintId || '',
      syncToDevices: true,
      shiftId: emp.shiftId || '',
      status: normalizedStatus,
      joinDate: emp.joinDate ? toJakartaDateString(new Date(emp.joinDate)) : '',
      contractEnd: emp.contractEnd ? toJakartaDateString(new Date(emp.contractEnd)) : '',
      birthDate: emp.birthDate ? toJakartaDateString(new Date(emp.birthDate)) : '',
      terminationDate: emp.terminationDate ? toJakartaDateString(new Date(emp.terminationDate)) : '',
      terminationReason: emp.terminationReason || '',
      leaveQuota: emp.leaveQuota ?? 12,
      remainingLeave: emp.remainingLeave ?? 12,
    });
    setAddModalOpen(true);
  };

  const closeAddModal = () => {
    setAddModalOpen(false);
    setNewEmployee(emptyEmployee);
    setActiveTab('basic');
  };

  const handleDownloadTemplate = () => {
    // Urutan kolom disamakan 100% dengan sheet MASTER pada form.xlsx (Kolom A - AM, 39 kolom)
    const headers = [
      '序 NO',
      '工號 NIK',
      '姓名 NAMA',
      'JABATAN',
      'BAGIAN',
      'DEPARTEMENT',
      'GRADE',
      'STATUS KERJA',
      'KONTRAK AWAL',
      'KONTRAK AKHIR',
      'TANGGAL MASUK',
      'CHECK MASA KERJA',
      'MASA KERJA',
      'ID Finger Print',
      'BPJS TK (KPJ)',
      'BPJS Kesehatan',
      'NPWP',
      'NOREK CIMB NIAGA',
      'No Kartu Keluarga',
      'NO KTP',
      'Tanggal Lahir',
      'Cek Umur',
      'Usia',
      'Tempat Lahir',
      'Alamat',
      'Status Pernikahan(K/TK)',
      'TK/K',
      'Jenis Kelamin ( P/L )',
      'Agama',
      'Pendidikan Terakhir',
      'No HP',
      'Jumlah Anak',
      'Nama Ayah Kandung',
      'Nama Ibu Kandung',
      'Nama Suami/Istri',
      'KONTAK DARURAT',
      'Email',
      'Keterangan',
      'Tanggal Keluar'
    ];

    const sampleRow = [
      1,
      { t: 's', v: '2601010001' },
      'Contoh Karyawan',
      'OP',
      'OP',
      'Sewing 1',
      'A',
      'PKWT',
      '01/11/2026',
      '01/02/2027',
      '04 November 2024',
      '31 Desember 2026',
      '2Tahun1Bulan27Hari',
      { t: 's', v: '101' },
      { t: 's', v: '26004044553' },
      { t: 's', v: '0003277763572' },
      { t: 's', v: '83.805.633.1-437.000' },
      { t: 's', v: '764047148500' },
      { t: 's', v: '3213062511220005' },
      { t: 's', v: '3213062702920007' },
      '27 Februari 1992',
      '31 Desember 2026',
      34,
      'Subang',
      'Jl. Contoh No. 1, RT 001/RW 002, Kab. Subang',
      'Kawin',
      'K/1',
      'LAKI - LAKI',
      'Islam',
      'SMA',
      { t: 's', v: '081234567890' },
      1,
      'Bapak Contoh',
      'Ibu Contoh',
      'Pasangan Contoh',
      { t: 's', v: '081299999999' },
      'contoh@email.com',
      'PKWT',
      ''
    ];

    const ws = XLSX.utils.aoa_to_sheet([headers, sampleRow]);
    ws['!cols'] = [
      { wch: 7 },  // NO
      { wch: 15 }, // NIK
      { wch: 26 }, // NAMA
      { wch: 14 }, // JABATAN
      { wch: 14 }, // BAGIAN
      { wch: 22 }, // DEPARTEMENT
      { wch: 10 }, // GRADE
      { wch: 15 }, // STATUS KERJA
      { wch: 14 }, // KONTRAK AWAL
      { wch: 14 }, // KONTRAK AKHIR
      { wch: 18 }, // TANGGAL MASUK
      { wch: 18 }, // CHECK MASA KERJA
      { wch: 20 }, // MASA KERJA
      { wch: 15 }, // ID Finger Print
      { wch: 16 }, // BPJS TK (KPJ)
      { wch: 16 }, // BPJS Kesehatan
      { wch: 22 }, // NPWP
      { wch: 18 }, // NOREK CIMB NIAGA
      { wch: 20 }, // No Kartu Keluarga
      { wch: 20 }, // NO KTP
      { wch: 18 }, // Tanggal Lahir
      { wch: 18 }, // Cek Umur
      { wch: 8 },  // Usia
      { wch: 16 }, // Tempat Lahir
      { wch: 42 }, // Alamat
      { wch: 22 }, // Status Pernikahan(K/TK)
      { wch: 8 },  // TK/K
      { wch: 20 }, // Jenis Kelamin ( P/L )
      { wch: 12 }, // Agama
      { wch: 18 }, // Pendidikan Terakhir
      { wch: 16 }, // No HP
      { wch: 12 }, // Jumlah Anak
      { wch: 22 }, // Nama Ayah Kandung
      { wch: 22 }, // Nama Ibu Kandung
      { wch: 22 }, // Nama Suami/Istri
      { wch: 18 }, // KONTAK DARURAT
      { wch: 28 }, // Email
      { wch: 18 }, // Keterangan
      { wch: 15 }  // Tanggal Keluar
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "MASTER");
    writeFileWithDemo(wb, "Template_Master_Karyawan.xlsx");
  };

  const handleExportToExcel = async () => {
    setIsExporting(true);
    try {
      const res = await employeeAPI.getAll({
        search: searchTerm, 
        dept: deptFilter, 
        section: sectionFilter, 
        position: positionFilter, 
        empStatus: empStatusFilter, 
        status: statusFilter !== 'All' ? statusFilter : undefined,
        locationId: locationFilter,
        sortBy: sortConfig.key, 
        order: sortConfig.direction, 
        excludeBhl: true,
        noFingerprint: selectedStatsFilter === 'noFingerprint' ? 'true' : undefined,
        noFace: selectedStatsFilter === 'noFace' ? 'true' : undefined,
        limit: 100000 // Get all matching employees
      });

      const lang = i18n.language || 'id';
      const isIndo = lang.startsWith('id');
      const isKo = lang.startsWith('ko');
      const isZh = lang.startsWith('zh');

      if (!res.success || !res.data || res.data.length === 0) {
        alert(
          isIndo ? 'Tidak ada data karyawan yang cocok dengan filter untuk diekspor.'
            : isKo ? '필터와 일치하는 내보낼 사원 데이터가 없습니다.'
            : isZh ? '没有符合筛选条件的可导出员工数据。'
            : 'No employee data matches the current filter to export.'
        );
        return;
      }

      const dayUnit = isIndo ? 'Hari' : isKo ? '일' : isZh ? '天' : 'Days';
      const expiredLabel = isIndo ? 'Expired' : isKo ? '만료됨' : isZh ? '已过期' : 'Expired';

      const getRemainingDays = (contractEnd) => {
        if (!contractEnd) return '-';
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const end = new Date(contractEnd);
        end.setHours(0, 0, 0, 0);
        const diffTime = end - today;
        const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
        return diffDays >= 0 ? `${diffDays} ${dayUnit}` : expiredLabel;
      };

      // Map employees to localized excel format
      const headers = isIndo ? [
        'NIK', 'Nama', 'Departemen', 'Jabatan', 'Bagian', 'Grade', 'Status', 'Status Kerja',
        'Lama Kontrak', 'Tanggal Masuk', 'Sisa Tanggal Kontrak', 'Sisa Kontrak (Hari)',
        'Tanggal Keluar', 'Alasan Keluar',
        'Email', 'No HP',
        'NIK KTP', 'No Kartu Keluarga', 'Tanggal Lahir', 'Tempat Lahir', 'Alamat',
        'Agama', 'Pendidikan Terakhir', 'Jurusan', 'Jumlah Anak', 'Nama Ayah Kandung',
        'Nama Ibu Kandung', 'Nama Suami/Istri', 'KONTAK DARURAT',
        'Jenis Kelamin', 'Nama Bank', 'Nomor Rekening',
        'BPJS TK', 'BPJS Kesehatan', 'NPWP', 'Status PTKP (Pajak)', 'Keterangan'
      ] : isKo ? [
        '사원번호', '이름', '부서', '직급', '파트', '등급', '상태', '고용 형태',
        '계약 기간', '입사일', '계약 만료일', '잔여 계약(일)',
        '퇴사일', '퇴사 사유',
        '이메일', '휴대폰 번호',
        '주민/신분증 번호', '가족카드 번호', '생년월일', '출생지', '주소',
        '종교', '최종 학력', '전공', '자녀 수', '부친 성명',
        '모친 성명', '배우자 성명', '비상 연락처',
        '성별', '은행명', '계좌번호',
        '고용보험(BPJS TK)', '건강보험(BPJS)', '세무번호(NPWP)', '세금 공제 상태(PTKP)', '비고'
      ] : isZh ? [
        '工号', '姓名', '部门', '职位', '班组', '职级', '状态', '用工类型',
        '合同期限', '入职日期', '合同到期日', '剩余合同(天)',
        '离职日期', '离职原因',
        '邮箱', '手机号',
        '身份证号', '户口本号', '出生日期', '出生地', '地址',
        '宗教', '最高学历', '专业', '子女人数', '父亲姓名',
        '母亲姓名', '配偶姓名', '紧急联系人',
        '性别', '银行名称', '银行账号',
        '社保(BPJS TK)', '医保(BPJS)', '税号(NPWP)', '个税状态(PTKP)', '备注'
      ] : [
        'Employee ID', 'Name', 'Department', 'Position', 'Section', 'Grade', 'Status', 'Employment Status',
        'Contract Duration', 'Join Date', 'Contract End Date', 'Remaining Contract (Days)',
        'Termination Date', 'Termination Reason',
        'Email', 'Phone Number',
        'National ID (KTP)', 'Family Card No.', 'Date of Birth', 'Place of Birth', 'Address',
        'Religion', 'Education', 'Major', 'Children Count', 'Father Name',
        'Mother Name', 'Spouse Name', 'Emergency Contact',
        'Gender', 'Bank Name', 'Bank Account Number',
        'BPJS Employment', 'BPJS Health', 'Tax ID (NPWP)', 'Tax Status (PTKP)', 'Notes'
      ];

      const rows = res.data.map(emp => [
        { t: 's', v: String(emp.employeeCode || emp.id || '') },
        emp.name || '',
        emp.dept || '',
        emp.position || '',
        emp.section || '',
        emp.grade || '',
        emp.status || '',
        emp.employmentStatus || '',
        emp.contractDuration || '',
        emp.joinDate ? toJakartaDateString(new Date(emp.joinDate)) : '',
        emp.contractEnd ? toJakartaDateString(new Date(emp.contractEnd)) : '',
        getRemainingDays(emp.contractEnd),
        emp.terminationDate ? toJakartaDateString(new Date(emp.terminationDate)) : '',
        emp.terminationReason || '',
        emp.email || '',
        emp.phone || '',
        emp.idNumber ? { t: 's', v: String(emp.idNumber) } : '',
        emp.kkNumber ? { t: 's', v: String(emp.kkNumber) } : '',
        emp.birthDate ? toJakartaDateString(new Date(emp.birthDate)) : '',
        emp.birthPlace || '',
        emp.address || '',
        emp.religion || '',
        emp.education || '',
        emp.major || '',
        emp.numberOfChildren?.toString() || '0',
        emp.fatherName || '',
        emp.motherName || '',
        emp.spouseName || '',
        emp.emergencyContact || '',
        emp.gender || '',
        emp.bankName || '',
        emp.bankAccountNumber ? { t: 's', v: String(emp.bankAccountNumber) } : '',
        emp.bpjsTk || '',
        emp.bpjsKesehatan || '',
        emp.npwp || '',
        emp.ptkpStatus || '',
        emp.notes || ''
      ]);

      const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
      const wb = XLSX.utils.book_new();
      const sheetName = isIndo ? 'Karyawan' : isKo ? '사원 목록' : isZh ? '员工名单' : 'Employees';
      const fileName = isIndo ? 'Data_Karyawan.xlsx' : isKo ? '사원_데이터.xlsx' : isZh ? '员工数据.xlsx' : 'Employee_Data.xlsx';
      XLSX.utils.book_append_sheet(wb, ws, sheetName);
      writeFileWithDemo(wb, fileName);
    } catch (err) {
      alert(`${t('common.error', 'Gagal mengekspor data')}: ${err.message}`);
    } finally {
      setIsExporting(false);
    }
  };



  const { data: pkwtAlertsData } = useQuery({
    queryKey: ['pkwt-alerts'],
    queryFn: () => payrollAPI.getPkwtAlerts(),
  });
  const pkwtAlerts = pkwtAlertsData?.data || [];
  const criticalAlertsCount = pkwtAlerts.filter(a => a.daysLeft <= 30).length;

  const { data: allEmployeesData } = useQuery({
    queryKey: ['all-employees-biometrics'],
    queryFn: () => employeeAPI.getAll({ limit: 10000, excludeBhl: true })
  });
  const allEmployees = allEmployeesData?.data || [];
  const activeEmployees = allEmployees.filter(e => {
    const s = (e.status || '').toUpperCase();
    const empSt = (e.employmentStatus || '').toUpperCase();
    const isOut = s === 'TERMINATED' || !!e.terminationDate || empSt.includes('KELUAR') || empSt.includes('OUT');
    return !isOut && s === 'ACTIVE';
  });
  const activeAndOnLeaveEmployees = allEmployees.filter(e => {
    const s = (e.status || '').toUpperCase();
    const empSt = (e.employmentStatus || '').toUpperCase();
    const isOut = s === 'TERMINATED' || !!e.terminationDate || empSt.includes('KELUAR') || empSt.includes('OUT');
    return !isOut && (s === 'ACTIVE' || s === 'ON LEAVE' || s === 'ON_LEAVE');
  });
  const totalActiveEmployees = activeEmployees.length;
  const pendingBiometricsCount = activeEmployees.filter(e => e.faceStatus !== 'ENROLLED' && e.faceIdDisplay !== 'Enrolled').length;
  const withoutFingerCount = activeEmployees.filter(e => !e.fingerPrintId).length;

  return (
    <div className="space-y-4 pb-8 animate-in fade-in duration-500">
      <div className="print:hidden space-y-4">
      {/* 1. Page Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 px-1">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5 text-foreground/70">
            <div className="w-5 h-5 rounded-md bg-card border border-border flex items-center justify-center">
              <ShieldCheck className="w-3 h-3 text-foreground/50" />
            </div>
            <span className="text-[10px] font-bold uppercase tracking-wider">{t('employees.adminOversight')}</span>
            <div className="w-1 h-1 rounded-full bg-slate-300" />
            <span className="text-[10px] font-bold text-blue-600 uppercase tracking-wider">{t('employees.subtitle')}</span>
          </div>
          <h1 className="text-2xl font-bold text-foreground tracking-tight flex items-center gap-3">
            {t('employees.title')}
            <div className="px-2.5 py-0.5 rounded-lg bg-blue-50 border border-blue-100 text-blue-600 text-[10px] font-bold uppercase tracking-wider shadow-sm flex items-center gap-1.5">
              <div className="w-1.5 h-1.5 rounded-full bg-blue-600 animate-pulse" />
              {t('employees.activeDb')}
            </div>
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!isReadOnly && (
            <button 
              onClick={() => {
                setNewEmployee(emptyEmployee);
                setActiveTab('basic');
                setAddModalOpen(true);
              }} 
              className="bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-xl text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 shadow-sm transition-all active:scale-[0.98]"
            >
              <UserPlus className="w-3.5 h-3.5" /> {t('employees.addEmp')}
            </button>
          )}
          
          {!isReadOnly && (
            <button 
              onClick={() => setImportModalOpen(true)} 
              className="flex items-center gap-1.5 bg-card hover:bg-secondary px-4 py-2 rounded-xl text-xs font-bold uppercase tracking-wider text-foreground/80 hover:text-foreground transition-all border border-border shadow-sm active:scale-95 group"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600 group-hover:scale-110 transition-transform" />
              {t('employees.importExcel')}
            </button>
          )}

          {!isReadOnly && (
            <button 
              onClick={handleDownloadTemplate} 
              className="flex items-center gap-1.5 bg-card hover:bg-secondary px-4 py-2 rounded-xl text-xs font-bold uppercase tracking-wider text-foreground/80 hover:text-foreground transition-all border border-border shadow-sm active:scale-95 group"
            >
              <Download className="w-3.5 h-3.5 text-foreground/70 group-hover:scale-110 transition-transform" />
              {t('employees.excelTemplate')}
            </button>
          )}

          <button 
            onClick={handleExportToExcel}
            disabled={isExporting}
            className="flex items-center gap-1.5 bg-card hover:bg-secondary px-4 py-2 rounded-xl text-xs font-bold uppercase tracking-wider text-foreground/80 hover:text-foreground transition-all border border-border shadow-sm active:scale-95 disabled:opacity-50 group"
          >
            {isExporting ? (
              <Loader2 className="w-3.5 h-3.5 text-blue-600 animate-spin" />
            ) : (
              <FileSpreadsheet className="w-3.5 h-3.5 text-blue-600 group-hover:scale-110 transition-transform" />
            )}
            {t('employees.exportExcel')}
          </button>
        </div>
      </div>

      {/* 2. Dashboard Information Cards */}
      <div className={`grid grid-cols-1 sm:grid-cols-2 ${isReadOnly ? 'lg:grid-cols-2' : 'lg:grid-cols-4'} gap-3 px-1`}>
        {/* Card 1: Total Karyawan */}
        <div 
          onClick={() => {
            setSelectedStatsFilter('');
            setStatusFilter('ACTIVE');
            setPage(1);
          }}
          className={`p-3.5 border rounded-2xl shadow-sm flex items-center justify-between transition-all group cursor-pointer active:scale-[0.98] ${
            selectedStatsFilter === '' 
              ? 'border-blue-500 bg-blue-50/20 ring-2 ring-blue-500/20' 
              : 'bg-card border-border hover:border-blue-300'
          }`}
        >
          <div className="space-y-0.5 min-w-0">
            <span className="text-[10px] font-bold text-foreground/50 uppercase tracking-wider block truncate">{t('employees.stats.totalEmp')}</span>
            <div className="text-xl font-bold text-foreground tracking-tight">
              {totalActiveEmployees} <span className="text-xs text-foreground/70 font-medium">{t('employees.stats.people')}</span>
            </div>
            <p className="text-[10px] text-foreground/70 font-semibold uppercase tracking-wider truncate">
              {activeAndOnLeaveEmployees.length} {t('employees.stats.activeOnLeave')}
            </p>
          </div>
          <div className={`w-10 h-10 shrink-0 rounded-xl flex items-center justify-center border transition-all shadow-sm ${
            selectedStatsFilter === ''
              ? 'bg-blue-600 text-white border-blue-600'
              : 'bg-blue-50 text-blue-600 border-blue-100 group-hover:bg-blue-600 group-hover:text-white'
          }`}>
            <Users className="w-4 h-4" />
          </div>
        </div>

        {/* Card 2: Belum Terhubung Finger */}
        {!isReadOnly && (
          <div 
            onClick={() => handleStatsFilterChange('noFingerprint')}
            className={`p-3.5 border rounded-2xl shadow-sm flex items-center justify-between transition-all group cursor-pointer active:scale-[0.98] ${
              selectedStatsFilter === 'noFingerprint' 
                ? 'border-rose-500 bg-rose-50/20 ring-2 ring-rose-500/20' 
                : 'bg-card border-border hover:border-rose-300'
            }`}
          >
            <div className="space-y-0.5 min-w-0">
              <span className="text-[10px] font-bold text-foreground/50 uppercase tracking-wider block truncate">{t('employees.stats.noFingerprint')}</span>
              <div className="text-xl font-bold text-rose-600 tracking-tight">
                {withoutFingerCount} <span className="text-xs text-foreground/70 font-medium">{t('employees.stats.people')}</span>
              </div>
              <p className="text-[10px] text-rose-500 font-semibold uppercase tracking-wider truncate">
                {t('employees.stats.fingerprintReg')}
              </p>
            </div>
            <div className={`w-10 h-10 shrink-0 rounded-xl flex items-center justify-center border transition-all shadow-sm ${
              selectedStatsFilter === 'noFingerprint'
                ? 'bg-rose-600 text-white border-rose-600'
                : 'bg-rose-50 text-rose-600 border-rose-100 group-hover:bg-rose-600 group-hover:text-white'
            }`}>
              <Fingerprint className="w-4 h-4" />
            </div>
          </div>
        )}

        {/* Card 3: Pendaftaran Wajah Tertunda */}
        {!isReadOnly && (
          <div 
            onClick={() => handleStatsFilterChange('noFace')}
            className={`p-3.5 border rounded-2xl shadow-sm flex items-center justify-between transition-all group cursor-pointer active:scale-[0.98] ${
              selectedStatsFilter === 'noFace' 
                ? 'border-amber-500 bg-amber-50/20 ring-2 ring-amber-500/20' 
                : 'bg-card border-border hover:border-amber-300'
            }`}
          >
            <div className="space-y-0.5 min-w-0">
              <span className="text-[10px] font-bold text-foreground/50 uppercase tracking-wider block truncate">{t('employees.stats.noFace')}</span>
              <div className="text-xl font-bold text-amber-600 tracking-tight">
                {pendingBiometricsCount} <span className="text-xs text-foreground/70 font-medium">{t('employees.stats.people')}</span>
              </div>
              <p className="text-[10px] text-amber-500 font-semibold uppercase tracking-wider truncate">
                {t('employees.stats.cctvReg')}
              </p>
            </div>
            <div className={`w-10 h-10 shrink-0 rounded-xl flex items-center justify-center border transition-all shadow-sm ${
              selectedStatsFilter === 'noFace'
                ? 'bg-amber-600 text-white border-amber-600'
                : 'bg-amber-50 text-amber-600 border-amber-100 group-hover:bg-amber-600 group-hover:text-white'
            }`}>
              <ScanFace className="w-4 h-4" />
            </div>
          </div>
        )}

        {/* Card 4: Jatuh Tempo PKWT */}
        <div 
          onClick={() => {
            const prefix = window.location.pathname.startsWith('/director') ? '/director' : (window.location.pathname.startsWith('/manager') ? '/manager' : '/admin');
            navigate(`${prefix}/contracts`, { state: { filter: 'critical' } });
          }}
          className="bg-card p-3.5 border border-border rounded-2xl shadow-sm flex items-center justify-between hover:border-orange-300 transition-all group cursor-pointer active:scale-[0.98]"
        >
          <div className="space-y-0.5 min-w-0">
            <span className="text-[10px] font-bold text-foreground/50 uppercase tracking-wider block truncate">{t('employees.stats.expiringContract')}</span>
            <div className="text-xl font-bold text-orange-600 tracking-tight">
              {criticalAlertsCount} <span className="text-xs text-foreground/70 font-medium">{t('employees.stats.people')}</span>
            </div>
            <p className="text-[10px] text-orange-500 font-semibold uppercase tracking-wider truncate">
              {t('employees.stats.expires30Days')}
            </p>
          </div>
          <div className="w-10 h-10 shrink-0 rounded-xl bg-orange-50 text-orange-600 flex items-center justify-center border border-orange-100 group-hover:bg-orange-600 group-hover:text-white transition-all shadow-sm">
            <FileText className="w-4 h-4" />
          </div>
        </div>
      </div>

      {/* 3. Aksi Massal & Integrasi Toolbar */}
      {!isReadOnly && (
        <div className="bg-secondary border border-border py-2.5 px-4 rounded-2xl flex flex-col md:flex-row md:items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 shrink-0">
            <div className="w-2 h-2 rounded-full bg-blue-600 animate-pulse" />
            <span className="text-xs font-bold text-foreground uppercase tracking-wider">
              {t('employees.bulk.title')}
            </span>
          </div>
          
          <div className="flex flex-wrap gap-2">
            <button 
              onClick={() => setQuickShiftModalOpen(true)} 
              className="bg-card border border-border text-foreground hover:border-blue-300 hover:text-blue-600 font-bold py-1.5 px-3 rounded-xl flex items-center gap-1.5 text-xs uppercase tracking-wider shadow-sm transition-all active:scale-95 cursor-pointer group"
            >
              <RefreshCw className="w-3.5 h-3.5 text-blue-600 group-hover:scale-110 transition-transform" />
              {t('employees.bulk.changeShift')}
            </button>
            
            <button 
              onClick={() => {
                if (filteredEmployees.length === 0) return alert('Tidak ada karyawan untuk dicetak.');
                if (filteredEmployees.length > 50) {
                  if(!window.confirm(`Anda akan mencetak ${filteredEmployees.length} ID Card sekaligus. Lanjutkan?`)) return;
                }
                setPrintBulkIDCards(filteredEmployees);
                setTimeout(() => {
                  window.print();
                  setTimeout(() => { setPrintBulkIDCards(null); }, 1000);
                }, 1000);
              }} 
              className="bg-card border border-border text-foreground hover:border-indigo-300 hover:text-indigo-600 font-bold py-1.5 px-3 rounded-xl flex items-center justify-center gap-1.5 text-xs uppercase tracking-wider shadow-sm transition-all active:scale-95 cursor-pointer group"
            >
              <Printer className="w-3.5 h-3.5 text-indigo-500 group-hover:scale-110 transition-transform" /> 
              {t('employees.bulk.printId')}
            </button>
  
            <button 
              onClick={() => navigate('/admin/contracts')} 
              className="bg-card border border-border text-foreground hover:border-orange-300 hover:text-orange-600 font-bold py-1.5 px-3 rounded-xl flex items-center gap-1.5 text-xs uppercase tracking-wider shadow-sm transition-all active:scale-95 cursor-pointer relative group"
            >
              <FileText className="w-3.5 h-3.5 text-orange-500 group-hover:scale-110 transition-transform" />
              {t('employees.bulk.contracts')}
              {criticalAlertsCount > 0 && (
                <span className="absolute -top-1.5 -right-1.5 bg-rose-500 text-white text-[9px] font-bold px-1.5 py-0.5 rounded-full shadow-sm">
                  {criticalAlertsCount}
                </span>
              )}
            </button>
  
            <button 
              onClick={() => navigate('/admin/terminated')} 
              className="bg-card border border-border text-foreground hover:border-rose-300 hover:text-rose-600 font-bold py-1.5 px-3 rounded-xl flex items-center gap-1.5 text-xs uppercase tracking-wider shadow-sm transition-all active:scale-95 cursor-pointer group"
            >
              <UserMinus className="w-3.5 h-3.5 text-rose-500 group-hover:scale-110 transition-transform" />
              {t('navigation.terminated')}
            </button>
          </div>
        </div>
      )}

      {/* 2. Global Filter Matrix */}
      <div className="bg-card p-4 border border-border rounded-2xl shadow-sm">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 2xl:grid-cols-7 gap-3">
          <div className="space-y-2">
            <label className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider ml-1">{t('employees.filters.search')}</label>
            <div className="relative group">
              <Search className="w-4 h-4 absolute left-4 top-1/2 -translate-y-1/2 text-foreground/50 group-focus-within:text-blue-500 transition-colors" />
              <input 
                type="text" 
                placeholder={t('employees.filters.placeholder')} 
                className="w-full bg-secondary border border-border rounded-xl pl-11 pr-4 py-3 text-sm font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-300 transition-all placeholder:text-foreground/50"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
            </div>
          </div>

          <div className="space-y-2">
            <label className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider ml-1">{t('employees.filters.department')}</label>
            <div className="relative">
              <select 
                value={deptFilter} 
                onChange={e => { setDeptFilter(e.target.value); setSectionFilter(''); setPositionFilter(''); }} 
                className="w-full bg-secondary border border-border rounded-xl px-4 py-3 text-sm font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-300 cursor-pointer appearance-none transition-all"
              >
                <option value="">{t('employees.filters.allDepts')}</option>
                {masterOptions.departments.map(d => <option key={d.id} value={d.name}>{d.name}</option>)}
              </select>
              <div className="absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none">
                <Filter className="w-4 h-4 text-foreground/50" />
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <label className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider ml-1">{t('employees.filters.section')}</label>
            <div className="relative">
              <select 
                value={sectionFilter} 
                onChange={e => { setSectionFilter(e.target.value); setPositionFilter(''); }} 
                className="w-full bg-secondary border border-border rounded-xl px-4 py-3 text-sm font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-300 cursor-pointer appearance-none transition-all"
              >
                <option value="">{t('employees.filters.allSections')}</option>
                {masterOptions.sections.map(s => <option key={s} value={s}>{s}</option>)}
              </select>
              <div className="absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none">
                <Filter className="w-4 h-4 text-foreground/50" />
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <label className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider ml-1">{t('employees.filters.position')}</label>
            <div className="relative">
              <select 
                value={positionFilter} 
                onChange={e => setPositionFilter(e.target.value)} 
                className="w-full bg-secondary border border-border rounded-xl px-4 py-3 text-sm font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-300 cursor-pointer appearance-none transition-all"
              >
                <option value="">{t('employees.filters.allPositions')}</option>
                {masterOptions.positions.map(p => <option key={p} value={p}>{p}</option>)}
              </select>
              <div className="absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none">
                <Filter className="w-4 h-4 text-foreground/50" />
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <label className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider ml-1">{t('employees.filters.employmentType', 'Status Kerja')}</label>
            <div className="relative">
              <select 
                value={empStatusFilter} 
                onChange={e => setEmpStatusFilter(e.target.value)} 
                className="w-full bg-secondary border border-border rounded-xl px-4 py-3 text-sm font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-300 cursor-pointer appearance-none transition-all"
              >
                <option value="">{t('employees.filters.allStatus')}</option>
                {masterOptions.employmentStatuses.map(s => <option key={s} value={s}>{s}</option>)}
              </select>
              <div className="absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none">
                <Filter className="w-4 h-4 text-foreground/50" />
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <label className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider ml-1">{t('employees.filters.activityStatus', 'Status Keaktifan')}</label>
            <div className="relative">
              <select 
                value={statusFilter} 
                onChange={e => setStatusFilter(e.target.value)} 
                className="w-full bg-secondary border border-border rounded-xl px-4 py-3 text-sm font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-300 cursor-pointer appearance-none transition-all"
              >
                <option value="ACTIVE">{t('employees.filters.activeOnly', 'Hanya Aktif')}</option>
                <option value="All">{t('employees.filters.allStatus', 'Semua Status')}</option>
                <option value="ON_LEAVE">{t('attendancePage.empStatusOnLeave', 'Sedang Cuti')}</option>
                <option value="TERMINATED">{t('attendancePage.empStatusTerminated', 'Sudah Keluar')}</option>
              </select>
              <div className="absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none">
                <Filter className="w-4 h-4 text-foreground/50" />
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <label className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider ml-1">{t('attendancePage.branchLocationLabel', 'Cabang / Lokasi')}</label>
            <div className="relative">
              <select 
                value={locationFilter} 
                onChange={e => setLocationFilter(e.target.value)} 
                className="w-full bg-secondary border border-border rounded-xl px-4 py-3 text-sm font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-300 cursor-pointer appearance-none transition-all"
              >
                <option value="">{t('employees.filters.allBranches', 'Semua Cabang')}</option>
                {locations.map(loc => <option key={loc.id} value={loc.id}>{loc.name}</option>)}
              </select>
              <div className="absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none">
                <Filter className="w-4 h-4 text-foreground/50" />
              </div>
            </div>
          </div>
        </div>
      </div>

      {statusFilter === 'TERMINATED' && (
        <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 mb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-rose-800 animate-in fade-in">
          <div className="flex items-center gap-2.5">
            <UserMinus className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{t('employees.terminatedBanner', 'Menampilkan data Karyawan Keluar (Terminated). Anda dapat melihat analisis masa kerja, kategori alasan, atau mengunduh laporan khusus di halaman monitoring.')}</span>
          </div>
          <button
            onClick={() => navigate('/admin/terminated')}
            className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl font-bold text-[10px] uppercase tracking-wider shrink-0 transition-all flex items-center gap-1.5 shadow-sm active:scale-95 cursor-pointer"
          >
            {t('employees.openTerminatedPage', 'Buka Karyawan Keluar')} <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <EmployeeTable
        isReadOnly={isReadOnly}
        isLoading={isLoading}
        filteredEmployees={filteredEmployees}
        sortConfig={sortConfig}
        handleSort={handleSort}
        handleEditEmployee={handleEditEmployee}
        setPrintIDCardEmp={setPrintIDCardEmp}
        handleDeleteEmployee={handleDeleteEmployee}
        deleteMutationPending={deleteMutation.isPending}
        page={page}
        totalPages={totalPages}
        totalEmployees={totalEmployees}
        setPage={setPage}
      />

            <EmployeeFormModal
        isOpen={isAddModalOpen}
        closeModal={closeAddModal}
        newEmployee={newEmployee}
        setNewEmployee={setNewEmployee}
        onSubmit={handleAddEmployee}
        isSaving={createMutation.isPending || updateMutation.isPending}
        shifts={shifts}
        devices={devices}
        locations={locations}
        masterOptions={masterOptions}
        modelsLoaded={modelsLoaded}
        pushFingerMutation={pushFingerMutation}
        pullFingerMutation={pullFingerMutation}
        activeTab={activeTab}
        setActiveTab={setActiveTab}
      />

{/* Professional Import Modal */}
      {isImportModalOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 print:hidden">
          <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm" onClick={() => !isUploading && setImportModalOpen(false)}></div>
          <div className="bg-card w-full max-w-xl relative z-10 overflow-hidden border border-border shadow-2xl animate-in zoom-in-95 duration-300 rounded-3xl">
            <div className="px-8 py-6 bg-secondary border-b border-border flex justify-between items-center">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 bg-emerald-50 rounded-xl flex items-center justify-center border border-emerald-100">
                  <FileSpreadsheet className="w-6 h-6 text-emerald-600" />
                </div>
                <div>
                  <h3 className="font-bold text-foreground text-xl tracking-tight">{t('employees.importModal.title', 'Impor Data')}</h3>
                  <p className="text-[10px] text-foreground/70 font-bold uppercase tracking-wider mt-0.5">{t('employees.importModal.subtitle', 'Impor Massal Database')}</p>
                </div>
              </div>
              <button onClick={() => !isUploading && setImportModalOpen(false)}>
                <X className="w-5 h-5 text-foreground/50 hover:text-foreground/80 transition-colors" />
              </button>
            </div>

            <div className="p-8">
              {!importResult && !isUploading ? (
                <div className="space-y-6">
                  <div className="grid grid-cols-2 gap-4">
                    <div className="bg-secondary p-4 rounded-2xl border border-border group hover:border-blue-200 transition-all">
                      <div className="flex items-center gap-2 mb-2">
                        <ShieldCheck className="w-4 h-4 text-blue-600" />
                        <span className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider">{t('employees.importModal.protocol', 'Format')}</span>
                      </div>
                      <p className="text-xs text-foreground/80 leading-relaxed font-medium">{t('employees.importModal.protocolDesc', 'Mendukung format MASTER (form.xlsx) & template sistem. NIK yang sudah ada otomatis diperbarui, NIK baru ditambahkan.')}</p>
                    </div>
                    <div className="bg-secondary p-4 rounded-2xl border border-border group hover:border-blue-200 transition-all">
                      <div className="flex items-center gap-2 mb-2">
                        <Download className="w-4 h-4 text-blue-600" />
                        <span className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider">{t('employees.importModal.templateLabel', 'Template')}</span>
                      </div>
                      <button onClick={handleDownloadTemplate} className="text-xs text-blue-600 font-bold hover:text-blue-700 transition-colors">{t('employees.importModal.downloadTemplate', 'Unduh Template Excel')}</button>
                    </div>
                  </div>

                  <label className="group block relative cursor-pointer">
                    <input type="file" className="hidden" accept=".xlsx, .xls, .csv" onChange={handleImport} />
                    <div className="border-2 border-dashed border-border rounded-3xl p-12 flex flex-col items-center transition-all group-hover:border-blue-300 group-hover:bg-blue-50/50">
                      <div className="w-16 h-16 bg-card rounded-2xl shadow-sm border border-border flex items-center justify-center mb-4 transition-all group-hover:scale-110">
                        <Upload className="w-8 h-8 text-foreground/50 group-hover:text-blue-600" />
                      </div>
                      <h4 className="font-bold text-foreground text-sm">{t('employees.importModal.selectFile', 'Pilih File Database')}</h4>
                      <p className="text-[10px] text-foreground/50 mt-1 font-semibold uppercase tracking-wider">{t('employees.importModal.supported', 'Format didukung: XLSX, XLS, CSV')}</p>
                      
                      <div className="mt-6 px-6 py-2.5 bg-blue-50 group-hover:bg-blue-600 text-blue-600 group-hover:text-white rounded-xl text-xs font-bold transition-all">
                        Browse Files
                      </div>
                    </div>
                  </label>
                </div>
              ) : isUploading ? (
                <div className="py-16 flex flex-col items-center justify-center">
                  <div className="w-full max-w-xs space-y-6 text-center">
                    <div className="relative inline-block">
                      <div className="w-24 h-24 border-4 border-border rounded-full" />
                      <div className="w-24 h-24 border-4 border-blue-600 border-t-transparent rounded-full animate-spin absolute inset-0" />
                      <div className="absolute inset-0 flex items-center justify-center">
                        <span className="text-xl font-bold text-foreground">{uploadProgress}%</span>
                      </div>
                    </div>
                    <div>
                      <h4 className="font-bold text-foreground text-lg">{t('employees.importModal.processing', 'Memproses Data...')}</h4>
                      <p className="text-[10px] text-foreground/70 mt-1 font-semibold uppercase tracking-wider">{t('employees.importModal.syncing', 'Menyinkronkan dengan server')}</p>
                    </div>
                    <div className="w-full bg-secondary h-2 rounded-full overflow-hidden">
                      <div className="bg-blue-600 h-full transition-all duration-300" style={{ width: `${uploadProgress}%` }} />
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-6">
                  <div className={`p-6 rounded-2xl flex items-center gap-4 border ${importResult.success ? 'bg-emerald-50 border-emerald-200' : 'bg-rose-50 border-rose-200'}`}>
                    <div className={`w-12 h-12 rounded-xl flex items-center justify-center ${importResult.success ? 'bg-emerald-100' : 'bg-rose-100'}`}>
                      {importResult.success ? <CheckCircle2 className="w-6 h-6 text-emerald-600" /> : <AlertCircle className="w-6 h-6 text-rose-600" />}
                    </div>
                    <div>
                      <h4 className="font-bold text-foreground">{t('employees.importModal.complete', 'Impor Selesai')}</h4>
                      <p className="text-xs text-foreground/80 mt-0.5">{importResult.message}</p>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-4">
                    <div className="bg-secondary p-5 rounded-2xl border border-border text-center">
                      <span className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider mb-1 block">{t('employees.importModal.newlyAdded', 'Baru Ditambahkan')}</span>
                      <span className="text-3xl font-bold text-blue-600">{importResult.data?.imported || 0}</span>
                    </div>
                    <div className="bg-secondary p-5 rounded-2xl border border-emerald-200 text-center">
                      <span className="text-[10px] font-bold text-emerald-600 uppercase tracking-wider mb-1 block">{t('employees.importModal.updated', 'Diperbarui')}</span>
                      <span className="text-3xl font-bold text-emerald-600">{importResult.data?.updated || 0}</span>
                    </div>
                    <div className="bg-secondary p-5 rounded-2xl border border-border text-center">
                      <span className="text-[10px] font-bold text-rose-500 uppercase tracking-wider mb-1 block">{t('common.failed', 'Gagal')}</span>
                      <span className="text-3xl font-bold text-rose-500">{importResult.data?.errors?.length || 0}</span>
                    </div>
                  </div>

                  <button 
                    onClick={() => { setImportResult(null); setImportModalOpen(false); }}
                    className="w-full py-3.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-sm font-bold shadow-sm transition-all"
                  >
                    Close Window
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Quick Shift Modal */}
      {isQuickShiftModalOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 print:hidden">
          <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm" onClick={() => setQuickShiftModalOpen(false)}></div>
          <div className="bg-card w-full max-w-md relative z-10 overflow-hidden animate-in zoom-in-95 duration-300 border border-border rounded-3xl shadow-2xl">
            <div className="p-6 border-b border-border flex justify-between items-center bg-secondary">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-blue-50 rounded-xl flex items-center justify-center border border-blue-100">
                  <RefreshCw className="w-5 h-5 text-blue-600" />
                </div>
                <h3 className="font-bold text-foreground text-lg">{t('employees.batchShiftModal.title', 'Ubah Shift Massal')}</h3>
              </div>
              <button onClick={() => setQuickShiftModalOpen(false)} className="w-8 h-8 flex items-center justify-center hover:bg-border rounded-lg transition-all">
                <X className="w-4 h-4 text-foreground/70" />
              </button>
            </div>
            
            <form onSubmit={(e) => { e.preventDefault(); batchShiftMutation.mutate(quickShiftForm); }}>
              <div className="p-6 space-y-5">
                <div className="bg-amber-50 border border-amber-200 p-4 rounded-xl flex gap-3">
                  <AlertCircle className="w-5 h-5 text-amber-600 shrink-0" />
                  <p className="text-xs text-amber-800 font-medium leading-relaxed">
                    {t('employees.batchShiftModal.warning', 'Peringatan: Tindakan ini akan mengubah shift default secara permanen untuk semua karyawan di grup yang dipilih.')}
                  </p>
                </div>

                <div className="space-y-1.5">
                  <label className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider ml-1">{t('employees.batchShiftModal.targetDept', 'Target Departemen')}</label>
                  <div className="relative">
                    <select 
                      required
                      value={quickShiftForm.departmentId}
                      onChange={(e) => setQuickShiftForm({...quickShiftForm, departmentId: e.target.value})}
                      className="w-full bg-card border border-border rounded-xl px-4 py-3 text-sm font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400 appearance-none cursor-pointer pr-10"
                    >
                      <option value="">{t('employees.batchShiftModal.selectTarget', 'Pilih Target...')}</option>
                      <option value="0" className="font-bold text-blue-600">-- {t('common.allDepartments', 'SEMUA DEPARTEMEN')} --</option>
                      {masterOptions.departments.map(d => (
                        <option key={d.id} value={d.id}>{d.name}</option>
                      ))}
                    </select>
                    <div className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none">
                      <ChevronDown className="w-4 h-4 text-foreground/50" />
                    </div>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider ml-1">{t('employees.batchShiftModal.newShift', 'Shift Baru')}</label>
                  <div className="relative">
                    <select 
                      required
                      value={quickShiftForm.shiftId}
                      onChange={(e) => setQuickShiftForm({...quickShiftForm, shiftId: e.target.value})}
                      className="w-full bg-card border border-border rounded-xl px-4 py-3 text-sm font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400 appearance-none cursor-pointer pr-10"
                    >
                      <option value="">{t('employees.batchShiftModal.selectShift', 'Pilih Shift...')}</option>
                      {shifts.map(s => (
                        <option key={s.id} value={s.id}>{s.name} [{s.startTime} - {s.endTime}]</option>
                      ))}
                    </select>
                    <div className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none">
                      <ChevronDown className="w-4 h-4 text-foreground/50" />
                    </div>
                  </div>
                </div>
              </div>
              
              <div className="p-6 bg-secondary border-t border-border flex justify-end gap-3">
                <button 
                  type="button"
                  onClick={() => setQuickShiftModalOpen(false)}
                  className="px-5 py-2.5 text-sm font-bold text-foreground/70 hover:text-foreground hover:bg-border rounded-xl transition-all"
                >
                  {t('common.cancel', 'Batal')}
                </button>
                <button 
                  type="submit"
                  disabled={batchShiftMutation.isPending}
                  className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-bold text-sm rounded-xl transition-all disabled:opacity-50 shadow-sm flex items-center gap-2"
                >
                  {batchShiftMutation.isPending && <Loader2 className="w-4 h-4 animate-spin" />}
                  {batchShiftMutation.isPending ? t('common.updating', 'Memperbarui...') : t('employees.batchShiftModal.confirm', 'Konfirmasi Perubahan')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <EmployeeOnboardingDeviceModal
        isOpen={!!onboardingEmployee}
        employee={onboardingEmployee}
        devices={devices}
        onClose={() => setOnboardingEmployee(null)}
        onSynced={() => invalidateEmployeeStats()}
      />

      </div>

      {/* Hidden Print Container for ID Card */}
      {printIDCardEmp && (
        <div className="hidden print:block fixed inset-0 bg-card z-[9999]">
          <PrintableIDCard 
            employee={printIDCardEmp} 
            company={companySettings} 
            config={idCardConfig} 
          />
        </div>
      )}

      {printBulkIDCards && (
        <div className="hidden print:block fixed inset-0 bg-card z-[9999] bg-card">
          {Array.from({ length: Math.ceil(printBulkIDCards.length / (idCardConfig?.orientation === 'horizontal' ? 10 : 9)) }).map((_, pageIdx) => {
            const isHorizontal = idCardConfig?.orientation === 'horizontal';
            const cardsPerPage = isHorizontal ? 10 : 9;
            const pageCards = printBulkIDCards.slice(pageIdx * cardsPerPage, (pageIdx + 1) * cardsPerPage);
            
            return (
              <div key={pageIdx} style={{ pageBreakAfter: 'always', width: '210mm', height: '290mm', padding: '10mm', margin: '0 auto', boxSizing: 'border-box' }}>
                <div style={{ display: 'grid', gridTemplateColumns: `repeat(${isHorizontal ? 2 : 3}, 1fr)`, gap: isHorizontal ? '8mm' : '5mm' }}>
                  {pageCards.map((emp) => (
                    <div key={emp.id} style={{ display: 'flex', justifyContent: 'center' }}>
                      <PrintableIDCard 
                        employee={emp} 
                        company={companySettings} 
                        config={idCardConfig} 
                        isBulk={true}
                      />
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <style>{`
        .hide-scrollbar::-webkit-scrollbar { display: none; }
        .hide-scrollbar { -ms-overflow-style: none; scrollbar-width: none; }
        
        @keyframes scan {
          0%, 100% { top: 15%; opacity: 0; }
          10% { opacity: 1; }
          90% { opacity: 1; }
          50% { top: 85%; }
        }
      `}</style>
    </div>
  );
};



// Custom styles for CreatableSelect
const customSelectStyles = {
  control: (base, state) => ({
    ...base,
    borderRadius: '0.75rem',
    backgroundColor: 'var(--sys-card)',
    border: state.isFocused ? '1px solid var(--sys-primary)' : '1px solid var(--sys-border)',
    padding: '4px',
    boxShadow: state.isFocused ? '0 0 0 2px var(--sys-primary-light)' : 'none',
    '&:hover': {
      border: state.isFocused ? '1px solid var(--sys-primary)' : '1px solid var(--sys-border)'
    }
  }),
  menu: (base) => ({
    ...base,
    backgroundColor: 'var(--sys-card)',
    borderRadius: '0.75rem',
    border: '1px solid var(--sys-border)',
    boxShadow: 'var(--sys-shadow-lg)',
    overflow: 'hidden',
    padding: '4px',
    zIndex: 50
  }),
  option: (base, state) => ({
    ...base,
    backgroundColor: state.isSelected
      ? 'var(--sys-primary)'
      : state.isFocused
        ? 'var(--sys-primary-soft)'
        : 'transparent',
    color: state.isSelected
      ? 'var(--sys-primary-foreground)'
      : state.isFocused
        ? 'var(--sys-primary-soft-text)'
        : 'var(--sys-text)',
    borderRadius: '0.5rem',
    cursor: 'pointer',
    fontSize: '14px',
    fontWeight: '500',
    padding: '10px 12px',
    '&:active': {
      backgroundColor: 'var(--sys-primary-light)'
    }
  }),
  singleValue: (base) => ({
    ...base,
    color: 'var(--sys-text)',
    fontSize: '14px',
    fontWeight: '500'
  }),
  input: (base) => ({
    ...base,
    color: 'var(--sys-text)'
  }),
  placeholder: (base) => ({
    ...base,
    color: 'var(--sys-text-muted)',
    fontSize: '14px',
    fontWeight: '500'
  }),
  dropdownIndicator: (base) => ({
    ...base,
    color: 'var(--sys-text-muted)'
  }),
  clearIndicator: (base) => ({
    ...base,
    color: 'var(--sys-text-muted)'
  }),
  indicatorSeparator: (base) => ({
    ...base,
    backgroundColor: 'var(--sys-border)'
  }),
  menuPortal: (base) => ({ ...base, zIndex: 9999 })
};

export default Employees;
