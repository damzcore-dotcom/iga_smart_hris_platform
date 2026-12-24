import React, { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Trash2, Plus, RefreshCw, Wifi, Download, Users, MonitorSmartphone, Clock, CheckCircle, AlertTriangle, Info, Pencil, Eraser, FileText } from 'lucide-react';
import api from '../../services/api';
import { getStatusLabel, getStatusColor } from '../../utils/statusUtils';
import { toJakartaDateString } from '../../utils/dateUtils';

const DeviceSettings = () => {
  const { t } = useTranslation();
  const [devices, setDevices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [newDevice, setNewDevice] = useState({ name: '', ipAddress: '', port: 4370 });
  const [editingDevice, setEditingDevice] = useState(null);
  const [selectedDeviceIds, setSelectedDeviceIds] = useState([]);
  const [bulkProgress, setBulkProgress] = useState(null);
  const [syncing, setSyncing] = useState(null);
  const [syncProgress, setSyncProgress] = useState(null);
  const [previewData, setPreviewData] = useState(null);
  const [previewDiagnostics, setPreviewDiagnostics] = useState(null);
  const [activeDeviceId, setActiveDeviceId] = useState(null);
  const [syncToken, setSyncToken] = useState(null);
  const [syncPersonnelResult, setSyncPersonnelResult] = useState(null);
  const [syncPersonnelFilter, setSyncPersonnelFilter] = useState('ALL');
  const [syncDiagnostics, setSyncDiagnostics] = useState(null);
  const [selectedPersonnel, setSelectedPersonnel] = useState({}); // Toggles for the personnel checkbox
  const [viewMode, setViewMode] = useState('card');
  const [syncLogs, setSyncLogs] = useState([]);
  const [loadingLogs, setLoadingLogs] = useState(true);

  const fetchSyncLogs = async () => {
    try {
      const { data } = await api.get('/devices/sync-logs');
      if (data.success) {
        setSyncLogs(data.data);
      }
    } catch (err) {
      console.error('Failed to fetch sync logs:', err);
    } finally {
      setLoadingLogs(false);
    }
  };
  
  const now = new Date();
  const today = toJakartaDateString(now);
  // Jika masih tanggal 1 s/d 5 di awal bulan baru, otomatis mundurkan default startDate ke awal bulan lalu
  // agar tarikan absen di awal bulan tidak memotong data akhir bulan sebelumnya.
  const defaultStartBase = now.getDate() <= 5
    ? new Date(now.getFullYear(), now.getMonth() - 1, 1)
    : new Date(now.getFullYear(), now.getMonth(), 1);
  const firstOfMonth = `${defaultStartBase.getFullYear()}-${String(defaultStartBase.getMonth() + 1).padStart(2, '0')}-01`;
  const [syncDates, setSyncDates] = useState({
    startDate: firstOfMonth,
    endDate: today,
  });

  const fetchDevices = async () => {
    try {
      const { data } = await api.get('/devices');
      if (data.success) {
        setDevices(data.data);
        // Initialize/update selected device IDs
        setSelectedDeviceIds(prev => {
          const validIds = data.data.map(d => d.id);
          return prev.filter(id => validIds.includes(id));
        });
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const toggleDeviceSelection = (id) => {
    setSelectedDeviceIds(prev => 
      prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
    );
  };

  const toggleAllDevices = () => {
    if (selectedDeviceIds.length === devices.length) {
      setSelectedDeviceIds([]);
    } else {
      setSelectedDeviceIds(devices.map(d => d.id));
    }
  };

  useEffect(() => {
    fetchDevices();
    fetchSyncLogs();
  }, []);

  const handleAdd = async (e) => {
    e.preventDefault();
    try {
      await api.post('/devices', newDevice);
      setNewDevice({ name: '', ipAddress: '', port: 4370 });
      fetchDevices();
      fetchSyncLogs();
      alert('Device added successfully!');
    } catch (err) {
      alert(err.message || 'Failed to add device');
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Delete this device?')) return;
    try {
      await api.delete(`/devices/${id}`);
      fetchDevices();
      fetchSyncLogs();
    } catch (err) {
      alert('Failed to delete');
    }
  };

  const testConnection = async (device) => {
    try {
      setSyncing('test-' + device.id);
      const { data } = await api.post('/devices/test-connection', { 
        id: device.id, ipAddress: device.ipAddress, port: device.port 
      });
      alert(data.message || 'Connection Successful!');
      fetchDevices(); 
      fetchSyncLogs();
    } catch (err) {
      alert(err.response?.data?.message || 'Connection Failed');
      fetchSyncLogs();
    } finally {
      setSyncing(null);
    }
  };

  const handleUpdate = async (id, data) => {
    try {
      await api.put(`/devices/${id}`, data);
      fetchDevices();
    } catch (err) {
      alert(err.response?.data?.message || err.message || 'Failed to update device');
    }
  };

  const handleEditSubmit = async (e) => {
    e.preventDefault();
    if (!editingDevice) return;
    try {
      await api.put(`/devices/${editingDevice.id}`, {
        name: editingDevice.name,
        ipAddress: editingDevice.ipAddress,
        port: editingDevice.port
      });
      setEditingDevice(null);
      fetchDevices();
      alert('Device updated successfully!');
    } catch (err) {
      alert(err.response?.data?.message || err.message || 'Failed to update device');
    }
  };

  const runBulkAction = async (actionType) => {
    if (selectedDeviceIds.length === 0) {
      alert(t('deviceSettings.alerts.selectAtLeastOne'));
      return;
    }

    const selectedDevices = devices.filter(d => selectedDeviceIds.includes(d.id));
    
    // Initialize bulkProgress state
    const initialStatuses = {};
    selectedDevices.forEach(d => {
      initialStatuses[d.id] = {
        name: d.name,
        ipAddress: d.ipAddress,
        port: d.port,
        status: 'pending',
        message: 'Menunggu antrean...'
      };
    });

    let actionTitle = 'Aksi Massal';
    if (actionType === 'test') actionTitle = 'Test Koneksi Massal';
    if (actionType === 'sync-users') actionTitle = 'Sync Karyawan Massal';
    if (actionType === 'sync-attendance') actionTitle = 'Tarik Absensi Massal';

    setBulkProgress({
      isOpen: true,
      title: actionTitle,
      deviceStatuses: initialStatuses,
      isRunning: true
    });

    // Execute sequentially
    for (let i = 0; i < selectedDevices.length; i++) {
      const device = selectedDevices[i];
      
      // Update status to running
      setBulkProgress(prev => {
        if (!prev) return null;
        const newStatuses = { ...prev.deviceStatuses };
        newStatuses[device.id] = {
          ...newStatuses[device.id],
          status: 'running',
          message: actionType === 'test' ? t('deviceSettings.connecting') 
                 : actionType === 'sync-users' ? t('deviceSettings.scanningUsers') 
                 : t('deviceSettings.pullingLogs')
        };
        return { ...prev, deviceStatuses: newStatuses };
      });

      try {
        if (actionType === 'test') {
          const { data } = await api.post('/devices/test-connection', { 
            id: device.id, ipAddress: device.ipAddress, port: device.port 
          });
          setBulkProgress(prev => {
            if (!prev) return null;
            const newStatuses = { ...prev.deviceStatuses };
            newStatuses[device.id] = {
              ...newStatuses[device.id],
              status: 'success',
              message: data.message || t('deviceSettings.connectionSuccess')
            };
            return { ...prev, deviceStatuses: newStatuses };
          });
        } 
        else if (actionType === 'sync-users') {
          // Step 1: Preview to see if there are any new/linked users
          const { data: previewData } = await api.post(`/devices/${device.id}/sync-users?preview=true`);
          const detailsToCommit = (previewData.data?.details || []).filter(item => item.status === 'new' || item.status === 'linked');
          
          if (detailsToCommit.length > 0) {
            // Update message that we are saving X users
            setBulkProgress(prev => {
              if (!prev) return null;
              const newStatuses = { ...prev.deviceStatuses };
              newStatuses[device.id] = {
                ...newStatuses[device.id],
                message: `Menyimpan ${detailsToCommit.length} karyawan baru...`
              };
              return { ...prev, deviceStatuses: newStatuses };
            });

            // Step 2: Commit
            const { data: commitData } = await api.post(`/devices/${device.id}/sync-users?preview=false`, {
              selectedUsers: detailsToCommit
            });

            setBulkProgress(prev => {
              if (!prev) return null;
              const newStatuses = { ...prev.deviceStatuses };
              newStatuses[device.id] = {
                ...newStatuses[device.id],
                status: 'success',
                message: commitData.message || t('deviceSettings.syncPersonnelSuccess')
              };
              return { ...prev, deviceStatuses: newStatuses };
            });
          } else {
            setBulkProgress(prev => {
              if (!prev) return null;
              const newStatuses = { ...prev.deviceStatuses };
              newStatuses[device.id] = {
                ...newStatuses[device.id],
                status: 'success',
                message: 'Sukses (Tidak ada data karyawan baru untuk disinkronkan)'
              };
              return { ...prev, deviceStatuses: newStatuses };
            });
          }
        } 
        else if (actionType === 'sync-attendance') {
          // Direct commit
          const { data } = await api.post(`/devices/${device.id}/sync-attendance?preview=false&start=${syncDates.startDate}&end=${syncDates.endDate}`);
          setBulkProgress(prev => {
            if (!prev) return null;
            const newStatuses = { ...prev.deviceStatuses };
            newStatuses[device.id] = {
              ...newStatuses[device.id],
              status: 'success',
              message: data.message || t('deviceSettings.fetchAttendanceSuccess'),
              savedCount: data.savedCount || 0,
              employeeCount: data.employeeCount || 0
            };
            return { ...prev, deviceStatuses: newStatuses };
          });
        }
      } catch (err) {
        console.error(err);
        const errMsg = err.response?.data?.message || err.message || 'Gagal memproses aksi.';
        setBulkProgress(prev => {
          if (!prev) return null;
          const newStatuses = { ...prev.deviceStatuses };
          newStatuses[device.id] = {
            ...newStatuses[device.id],
            status: 'error',
            message: errMsg
          };
          return { ...prev, deviceStatuses: newStatuses };
        });
      }
    }

    // Mark as not running
    setBulkProgress(prev => {
      if (!prev) return null;
      return { ...prev, isRunning: false };
    });

    // Refresh devices list
    fetchDevices();
    fetchSyncLogs();
  };

  const syncUsers = async (id) => {
    try {
      setSyncing('users-' + id);
      const { data } = await api.post(`/devices/${id}/sync-users?preview=true`);
      setSyncPersonnelResult(data);
      
      // Select all 'new' and 'linked' by default
      const initialSelected = {};
      data.data?.details?.forEach(item => {
        if (item.status === 'new' || item.status === 'linked') {
          initialSelected[item.acNo] = true;
        }
      });
      setSelectedPersonnel(initialSelected);
    } catch (err) {
      alert(err.response?.data?.message || 'Gagal mengambil data karyawan');
    } finally {
      setSyncing(null);
    }
  };

  const commitPersonnel = async () => {
    if (!syncPersonnelResult) return;
    try {
      setSyncing('commit-users');
      // Filter the allowed details
      const detailsToCommit = syncPersonnelResult.data.details.filter(d => selectedPersonnel[d.acNo]);
      
      const { data } = await api.post(`/devices/${activeDeviceId || syncPersonnelResult.deviceId}/sync-users?preview=false`, {
        selectedUsers: detailsToCommit
      });
      alert(data.message);
      setSyncPersonnelResult(null);
      fetchDevices();
    } catch (err) {
      alert(err.response?.data?.message || 'Gagal menyimpan data karyawan');
    } finally {
      setSyncing(null);
    }
  };

  const syncAttendance = async (id) => {
    let pollTimer = null;
    try {
      setSyncing('attend-' + id);
      setSyncProgress({ percent: 0, phase: 'connecting', message: 'Menghubungkan ke mesin...' });
      // Polling progres unduhan dari mesin
      pollTimer = setInterval(async () => {
        try {
          const { data: p } = await api.get(`/devices/${id}/sync-progress`);
          if (p?.progress) setSyncProgress(p.progress);
        } catch (e) { /* abaikan polling error */ }
      }, 800);
      // Fetch preview first with date filters
      const { data } = await api.post(`/devices/${id}/sync-attendance?preview=true&start=${syncDates.startDate}&end=${syncDates.endDate}`);

      if (data.rawRecords === 0) {
        const diag = data.diagnostics;
        if (diag) {
          // Always show diagnostics modal when we have diagnostic info
          setSyncDiagnostics({
            message: data.message,
            ...diag
          });
        } else {
          alert(data.message || t('deviceSettings.alerts.noNewLogs'));
        }
        return;
      }

      setPreviewData(data.data);
      setPreviewDiagnostics(data.diagnostics || null);
      setSyncToken(data.syncToken); // <-- Store sync token
      setActiveDeviceId(id);
    } catch (err) {
      alert(err.response?.data?.message || t('deviceSettings.alerts.fetchPreviewFail'));
    } finally {
      if (pollTimer) clearInterval(pollTimer);
      setSyncProgress(null);
      setSyncing(null);
    }
  };

  const commitSyncAttendance = async () => {
    if (!activeDeviceId || !syncToken) return;
    try {
      setSyncing('commit-' + activeDeviceId);
      // Send the syncToken to the commit endpoint
      const { data } = await api.post(`/devices/${activeDeviceId}/commit-attendance`, {
        syncToken: syncToken
      });
      alert(data.message);
      setPreviewData(null);
      setSyncToken(null);
      setActiveDeviceId(null);
      fetchDevices();
      fetchSyncLogs();
    } catch (err) {
      alert(err.response?.data?.message || t('deviceSettings.alerts.saveFail'));
      fetchSyncLogs();
    } finally {
      setSyncing(null);
    }
  };

  const clearLogs = async (device) => {
    if (!window.confirm(`⚠️ PERINGATAN KELAS BERBAHAYA:\nTindakan ini akan menghapus SELURUH data log absensi di dalam mesin "${device.name}" (${device.ipAddress}).\n\nPastikan semua data absensi penting sudah ditarik/disinkronkan terlebih dahulu ke database. Data yang telah terhapus dari mesin TIDAK dapat dikembalikan.\n\nApakah Anda yakin ingin melanjutkan?`)) {
      return;
    }
    if (!window.confirm(`Konfirmasi Akhir: Apakah Anda benar-benar yakin ingin menghapus seluruh data log absensi pada mesin "${device.name}"?`)) {
      return;
    }

    try {
      setSyncing('clear-' + device.id);
      const { data } = await api.post(`/devices/${device.id}/clear-logs`);
      alert(data.message || t('deviceSettings.alerts.clearLogSuccess'));
      fetchDevices();
    } catch (err) {
      alert(err.response?.data?.message || err.message || t('deviceSettings.alerts.clearLogFail'));
    } finally {
      setSyncing(null);
    }
  };

  return (
    <div className="space-y-8 pb-12 animate-in fade-in duration-500">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6 px-1">
        <div className="space-y-1">
          <div className="flex items-center gap-3 text-foreground/70">
            <div className="w-6 h-6 rounded-md bg-card border border-border flex items-center justify-center">
              <MonitorSmartphone className="w-3 h-3 text-foreground/50" />
            </div>
            <span className="text-[10px] font-bold uppercase tracking-wider">{t('deviceSettings.hardwareIntegration')}</span>
            <div className="w-1 h-1 rounded-full bg-slate-300" />
            <span className="text-[10px] font-bold text-blue-600 uppercase tracking-wider">{t('deviceSettings.machineSettings')}</span>
          </div>
          <h1 className="text-3xl font-bold text-foreground tracking-tight flex items-center gap-4">
            {t('deviceSettings.attendanceMachineManagement')}
            <div className="px-3 py-1 rounded-lg bg-blue-50 border border-blue-100 text-blue-600 text-[10px] font-bold uppercase tracking-widest flex items-center gap-2">
              <div className="w-2 h-2 rounded-full bg-blue-500 animate-pulse" />
              {t('deviceSettings.syncMachine')}
            </div>
          </h1>
        </div>
      </div>

      <div className="flex flex-col lg:flex-row gap-8">
        {/* Form Tambah / Edit */}
        <div className="w-full lg:w-1/3 shrink-0 space-y-6">
          <div className="bg-card p-8 rounded-3xl shadow-sm border border-border">
            {editingDevice ? (
              <>
                <h3 className="font-bold text-foreground mb-6 uppercase tracking-tight flex items-center justify-between">
                  <span>{t('deviceSettings.editMachine')}</span>
                  <button 
                    onClick={() => setEditingDevice(null)}
                    className="text-xs text-foreground/50 hover:text-foreground/80 font-semibold"
                  >
                    {t('common.cancel')}
                  </button>
                </h3>
                <form onSubmit={handleEditSubmit} className="space-y-5">
                  <div className="space-y-2">
                    <label className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider ml-1">{t('deviceSettings.machineName')}</label>
                    <input 
                      required 
                      value={editingDevice.name} 
                      onChange={e => setEditingDevice({...editingDevice, name: e.target.value})} 
                      placeholder={t('deviceSettings.locationPlaceholder', 'Lobi Utama')} 
                      className="w-full bg-secondary border border-border rounded-xl px-4 py-3.5 text-sm font-semibold text-foreground focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500 transition-all shadow-sm placeholder:text-foreground/50"
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider ml-1">{t('deviceSettings.ipAddress')}</label>
                    <input 
                      required 
                      value={editingDevice.ipAddress} 
                      onChange={e => setEditingDevice({...editingDevice, ipAddress: e.target.value})} 
                      placeholder="192.168.1.201" 
                      className="w-full bg-secondary border border-border rounded-xl px-4 py-3.5 text-sm font-semibold text-foreground focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500 transition-all shadow-sm placeholder:text-foreground/50"
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider ml-1">{t('deviceSettings.portDefault')}</label>
                    <input 
                      type="number" 
                      required 
                      value={editingDevice.port} 
                      onChange={e => setEditingDevice({...editingDevice, port: parseInt(e.target.value) || 0})} 
                      className="w-full bg-secondary border border-border rounded-xl px-4 py-3.5 text-sm font-semibold text-foreground focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500 transition-all shadow-sm placeholder:text-foreground/50"
                    />
                  </div>
                  <div className="flex gap-3">
                    <button 
                      type="button" 
                      onClick={() => setEditingDevice(null)}
                      className="flex-1 bg-secondary hover:bg-border text-foreground/80 font-bold py-4 rounded-xl flex items-center justify-center text-xs uppercase tracking-wider transition-all"
                    >
                      {t('common.cancel')}
                    </button>
                    <button 
                      type="submit" 
                      className="flex-[2] bg-blue-600 text-white font-bold py-4 rounded-xl shadow-sm flex items-center justify-center gap-2 hover:bg-blue-700 transition-all active:scale-95 text-xs uppercase tracking-wider"
                    >
                      <CheckCircle className="w-4 h-4" />
                      {t('common.save')}
                    </button>
                  </div>
                </form>
              </>
            ) : (
              <>
                <h3 className="font-bold text-foreground mb-6 uppercase tracking-tight">{t('deviceSettings.registerNewMachine')}</h3>
                <form onSubmit={handleAdd} className="space-y-5">
                  <div className="space-y-2">
                    <label className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider ml-1">{t('deviceSettings.machineName')}</label>
                    <input 
                      required 
                      value={newDevice.name} 
                      onChange={e => setNewDevice({...newDevice, name: e.target.value})} 
                      placeholder={t('deviceSettings.locationPlaceholder', 'Lobi Utama')} 
                      className="w-full bg-secondary border border-border rounded-xl px-4 py-3.5 text-sm font-semibold text-foreground focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500 transition-all shadow-sm placeholder:text-foreground/50"
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider ml-1">{t('deviceSettings.ipAddress')}</label>
                    <input 
                      required 
                      value={newDevice.ipAddress} 
                      onChange={e => setNewDevice({...newDevice, ipAddress: e.target.value})} 
                      placeholder="192.168.1.201" 
                      className="w-full bg-secondary border border-border rounded-xl px-4 py-3.5 text-sm font-semibold text-foreground focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500 transition-all shadow-sm placeholder:text-foreground/50"
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider ml-1">{t('deviceSettings.portDefault')}</label>
                    <input 
                      type="number" 
                      required 
                      value={newDevice.port} 
                      onChange={e => setNewDevice({...newDevice, port: parseInt(e.target.value) || 0})} 
                      className="w-full bg-secondary border border-border rounded-xl px-4 py-3.5 text-sm font-semibold text-foreground focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500 transition-all shadow-sm placeholder:text-foreground/50"
                    />
                  </div>
                  <button type="submit" className="w-full bg-blue-600 text-white font-bold py-4 rounded-xl shadow-sm flex items-center justify-center gap-2 hover:bg-blue-700 transition-all active:scale-95 text-xs uppercase tracking-wider mt-2">
                    <Plus className="w-4 h-4" />
                    {t('deviceSettings.btnRegisterMachine')}
                  </button>
                </form>
              </>
            )}
          </div>

          {/* Log Aktivitas Mesin Card */}
          <div className="bg-card p-8 rounded-3xl shadow-sm border border-border">
            <h3 className="font-bold text-foreground mb-6 uppercase tracking-tight flex items-center justify-between">
              <span>{t('deviceSettings.activityLog')}</span>
              <button 
                type="button"
                onClick={fetchSyncLogs}
                className="text-xs text-blue-600 hover:text-blue-700 font-bold uppercase tracking-wider flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingLogs && 'animate-spin'}`} />
                {t('deviceSettings.refresh')}
              </button>
            </h3>
            
            {loadingLogs ? (
              <div className="py-12 text-center text-foreground/50 font-semibold text-xs uppercase tracking-wider animate-pulse">
                {t('deviceSettings.loadingLogs')}
              </div>
            ) : syncLogs.length === 0 ? (
              <div className="py-12 text-center text-foreground/50 font-semibold text-xs uppercase tracking-wider border-2 border-dashed border-border rounded-2xl">
                {t('deviceSettings.noActivity')}
              </div>
            ) : (
              <div className="space-y-4 max-h-[350px] overflow-y-auto pr-1">
                {syncLogs.map(log => {
                  const isSync = log.action === 'SYNC';
                  const isSuccess = log.details.status === 'SUCCESS' || log.action === 'SYNC';
                  
                  const logDate = new Date(log.createdAt);
                  const timeStr = logDate.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
                  const dateStr = logDate.toLocaleDateString('id-ID', { day: '2-digit', month: '2-digit' });

                  return (
                    <div key={log.id} className="p-3.5 rounded-2xl border border-border bg-secondary/50 hover:bg-secondary transition-all flex items-start justify-between gap-3 text-xs">
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-1.5">
                          <span className={`px-2 py-0.5 rounded text-[9px] font-extrabold uppercase tracking-wider ${
                            isSync 
                              ? 'bg-blue-50 text-blue-600 border border-blue-100' 
                              : isSuccess 
                                ? 'bg-emerald-50 text-emerald-600 border border-emerald-100' 
                                : 'bg-rose-50 text-rose-600 border border-rose-100'
                          }`}>
                            {isSync ? t('deviceSettings.logTypeSync', 'Tarik Absen') : t('deviceSettings.logTypeConn', 'Koneksi')}
                          </span>
                          <span className="font-bold text-foreground truncate">
                            {log.details.device || log.details.name || 'Mesin'}
                          </span>
                        </div>
                        <p className="text-foreground/70 font-medium">
                          {isSync 
                            ? `Berhasil memperbarui ${log.details.recordsSaved || 0} record.`
                            : log.details.message || (isSuccess ? 'Koneksi Sukses' : 'Koneksi Gagal')
                          }
                        </p>
                        <div className="text-[10px] text-foreground/50 font-medium flex items-center gap-2">
                          <span>{t('deviceSettings.byLabel', 'Oleh:')} <strong className="text-foreground/70">{log.username}</strong></span>
                          <span>•</span>
                          <span>{dateStr} {timeStr}</span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Daftar Mesin */}
        <div className="flex-1">
          <div className="bg-card p-8 rounded-3xl shadow-sm border border-border">
            <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-4 mb-6 pb-4 border-b border-border">
              <h3 className="font-bold text-foreground uppercase tracking-tight">{t('deviceSettings.machineList')}</h3>
              <div className="flex items-center gap-1 bg-secondary p-1 rounded-xl">
                <button
                  type="button"
                  onClick={() => setViewMode('card')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                    viewMode === 'card'
                      ? 'bg-card text-foreground shadow-sm'
                      : 'text-foreground/70 hover:text-foreground'
                  }`}
                >
                  {t('deviceSettings.cardView')}
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('list')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                    viewMode === 'list'
                      ? 'bg-card text-foreground shadow-sm'
                      : 'text-foreground/70 hover:text-foreground'
                  }`}
                >
                  {t('deviceSettings.tableView')}
                </button>
              </div>
            </div>

            {viewMode === 'list' && devices.length > 0 && (
              <div className="flex flex-col sm:flex-row gap-3 items-center bg-secondary p-4 rounded-2xl border border-border mb-6 text-xs font-bold">
                <span className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider whitespace-nowrap">{t('deviceSettings.pullRangeGlobal')}</span>
                <div className="flex items-center gap-2 w-full sm:w-auto">
                  <input 
                    type="date"
                    value={syncDates.startDate}
                    onChange={(e) => setSyncDates({...syncDates, startDate: e.target.value})}
                    className="w-full sm:w-auto bg-card border border-border rounded-lg px-3 py-2 font-bold text-foreground outline-none focus:border-blue-500"
                  />
                  <span className="text-[10px] font-bold text-foreground/50">S/D</span>
                  <input 
                    type="date"
                    value={syncDates.endDate}
                    onChange={(e) => setSyncDates({...syncDates, endDate: e.target.value})}
                    className="w-full sm:w-auto bg-card border border-border rounded-lg px-3 py-2 font-bold text-foreground outline-none focus:border-blue-500"
                  />
                </div>
              </div>
            )}

            {devices.length > 0 && (
              <div className="bg-secondary border border-border p-4 rounded-2xl mb-6 flex flex-col md:flex-row md:items-center justify-between gap-4 animate-in fade-in slide-in-from-top-2 duration-300">
                <div className="flex items-center gap-3">
                  <div className="w-2.5 h-2.5 rounded-full bg-blue-600 animate-pulse" />
                  <span className="text-xs font-bold text-foreground uppercase tracking-wider">
                    {t('deviceSettings.bulkAction')} ({selectedDeviceIds.length} {t('deviceSettings.of')} {devices.length} {t('deviceSettings.machinesSelected')})
                  </span>
                </div>
                
                <div className="flex flex-wrap gap-2">
                  <button 
                    onClick={() => runBulkAction('test')}
                    disabled={selectedDeviceIds.length === 0}
                    className="bg-card border border-border text-blue-600 hover:border-blue-300 font-bold py-2.5 px-4 rounded-xl flex items-center gap-2 text-xs uppercase tracking-wider shadow-sm transition-all disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <Wifi className="w-3.5 h-3.5" />
                    {t('deviceSettings.testConnection')}
                  </button>
                  
                  <button 
                    onClick={() => runBulkAction('sync-users')}
                    disabled={selectedDeviceIds.length === 0}
                    className="bg-card border border-border text-foreground hover:border-border font-bold py-2.5 px-4 rounded-xl flex items-center gap-2 text-xs uppercase tracking-wider shadow-sm transition-all disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <Users className="w-3.5 h-3.5" />
                    {t('deviceSettings.syncUsers')}
                  </button>
                  
                  <button 
                    onClick={() => runBulkAction('sync-attendance')}
                    disabled={selectedDeviceIds.length === 0}
                    className="bg-blue-600 text-white hover:bg-blue-700 font-bold py-2.5 px-4 rounded-xl flex items-center gap-2 text-xs uppercase tracking-wider shadow-sm transition-all disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    {t('deviceSettings.fetchAttendance')}
                  </button>
                </div>
              </div>
            )}

            {loading ? (
              <div className="flex justify-center py-20">
                <RefreshCw className="w-8 h-8 animate-spin text-blue-600" />
              </div>
            ) : devices.length === 0 ? (
              <div className="text-center py-20 bg-secondary border border-border rounded-2xl flex flex-col items-center gap-4">
                <div className="w-16 h-16 bg-card rounded-2xl border border-border flex items-center justify-center">
                  <MonitorSmartphone className="w-8 h-8 text-foreground/40" />
                </div>
                <p className="text-xs font-bold text-foreground/70 uppercase tracking-wider">{t('deviceSettings.noRegisteredDevices')}</p>
              </div>
            ) : viewMode === 'card' ? (
              <div className="space-y-5">
                {devices.map(device => (
                  <div key={device.id} className="p-6 border border-border rounded-2xl hover:border-blue-300 hover:shadow-sm transition-all bg-card group">
                    <div className="flex flex-col sm:flex-row justify-between sm:items-start gap-4 mb-6">
                      <div className="flex items-start gap-4">
                        <div className="flex items-center gap-3 shrink-0">
                          <input 
                            type="checkbox" 
                            checked={selectedDeviceIds.includes(device.id)}
                            onChange={() => toggleDeviceSelection(device.id)}
                            className="w-4.5 h-4.5 text-blue-600 rounded border-border focus:ring-blue-500 cursor-pointer shadow-sm shrink-0"
                          />
                          <div className="w-12 h-12 bg-secondary border border-border rounded-xl flex items-center justify-center shrink-0">
                            <MonitorSmartphone className="w-6 h-6 text-foreground/50 group-hover:text-blue-600 transition-colors" />
                          </div>
                        </div>
                        <div>
                          <h4 className="font-bold text-foreground flex items-center gap-3 text-lg">
                            {device.name}
                            <span className={`text-[9px] px-2.5 py-1 rounded-md font-bold uppercase tracking-wider ${device.status === 'ONLINE' ? 'bg-emerald-50 text-emerald-600 border border-emerald-100' : 'bg-secondary text-foreground/70 border border-border'}`}>
                              {device.status}
                            </span>
                          </h4>
                          <p className="text-xs font-semibold text-foreground/70 flex items-center gap-1.5 mt-2 uppercase tracking-wider">
                            <Wifi className="w-3.5 h-3.5" />
                            {device.ipAddress}:{device.port}
                          </p>
                          <p className="text-[10px] font-bold text-foreground/50 mt-1 uppercase tracking-wider">
                            {t('deviceSettings.lastSync')} {device.lastSync ? new Date(device.lastSync).toLocaleString('id-ID', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }) : t('deviceSettings.neverSynced')}
                          </p>
                          <div className="flex items-center gap-3 mt-3 p-2 bg-secondary border border-border rounded-xl">
                            <label className="flex items-center gap-2 cursor-pointer">
                              <input 
                                type="checkbox" 
                                checked={device.autoSyncEnabled} 
                                onChange={(e) => handleUpdate(device.id, { ...device, autoSyncEnabled: e.target.checked })}
                                className="w-4 h-4 text-blue-600 rounded focus:ring-blue-500 cursor-pointer"
                              />
                              <span className="text-[10px] font-bold text-foreground/80 uppercase tracking-widest">{t('deviceSettings.autoSync')}</span>
                            </label>
                            {device.autoSyncEnabled && (
                              <div className="flex items-center gap-2 border-l border-border pl-3">
                                <Clock className="w-3.5 h-3.5 text-foreground/50" />
                                <input 
                                  type="time" 
                                  value={device.autoSyncTime || ''}
                                  onChange={(e) => handleUpdate(device.id, { ...device, autoSyncTime: e.target.value })}
                                  className="bg-card border border-border rounded-md px-2 py-1 text-xs font-bold text-foreground outline-none focus:border-blue-500"
                                />
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                      
                      <div className="flex gap-2 shrink-0">
                        <button 
                          onClick={() => testConnection(device)}
                          disabled={syncing === 'test-' + device.id}
                          className="p-3 text-blue-600 bg-blue-50 hover:bg-blue-100 rounded-xl flex items-center justify-center transition-colors border border-blue-200 animate-pulse-slow"
                          title={t('deviceSettings.testConnection')}
                        >
                          <Wifi className={`w-4 h-4 ${syncing === 'test-' + device.id ? 'animate-pulse' : ''}`} />
                        </button>
                        <button 
                          onClick={() => setEditingDevice({ ...device })}
                          className="p-3 text-foreground/80 bg-secondary hover:bg-secondary rounded-xl flex items-center justify-center transition-colors border border-border"
                          title={t('deviceSettings.editMachine')}
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button 
                          onClick={() => handleDelete(device.id)}
                          className="p-3 text-rose-600 bg-rose-50 hover:bg-rose-100 rounded-xl flex items-center justify-center transition-colors border border-rose-200"
                          title={t('deviceSettings.deleteDevice')}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                    
                    {/* Aksi Sinkronisasi */}
                    <div className="pt-5 border-t border-border space-y-4">
                      {/* Date Filter */}
                      <div className="flex flex-col sm:flex-row gap-3 items-center bg-secondary p-3 rounded-xl border border-border">
                        <span className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider whitespace-nowrap">{t('deviceSettings.pullData')}</span>
                        <input 
                          type="date"
                          value={syncDates.startDate}
                          onChange={(e) => setSyncDates({...syncDates, startDate: e.target.value})}
                          className="w-full text-xs bg-card border border-border rounded-lg px-3 py-2 font-bold text-foreground outline-none focus:border-blue-500"
                        />
                        <span className="text-[10px] font-bold text-foreground/50">S/D</span>
                        <input 
                          type="date"
                          value={syncDates.endDate}
                          onChange={(e) => setSyncDates({...syncDates, endDate: e.target.value})}
                          className="w-full text-xs bg-card border border-border rounded-lg px-3 py-2 font-bold text-foreground outline-none focus:border-blue-500"
                        />
                      </div>
                      
                      <div className="flex flex-col sm:flex-row gap-3">
                      <button 
                        onClick={() => syncUsers(device.id)}
                        disabled={syncing !== null}
                        className="flex-1 bg-card border border-border text-foreground/80 hover:border-blue-300 hover:text-blue-600 font-bold py-3 px-4 rounded-xl flex items-center justify-center gap-2 text-xs uppercase tracking-wider transition-all shadow-sm disabled:opacity-50 cursor-pointer"
                      >
                        {syncing === 'users-' + device.id ? (
                          <RefreshCw className="w-4 h-4 animate-spin" />
                        ) : (
                          <Users className="w-4 h-4" />
                        )}
                        {t('deviceSettings.syncUsers')}
                      </button>
                      
                      <button 
                        onClick={() => syncAttendance(device.id)}
                        disabled={syncing !== null}
                        className="flex-1 bg-blue-600 text-white hover:bg-blue-700 font-bold py-3 px-4 rounded-xl flex items-center justify-center gap-2 text-xs uppercase tracking-wider shadow-sm transition-all disabled:opacity-50 active:scale-95 cursor-pointer"
                      >
                        {syncing === 'attend-' + device.id ? (
                          <RefreshCw className="w-4 h-4 animate-spin" />
                        ) : (
                          <Download className="w-4 h-4" />
                        )}
                        {t('deviceSettings.fetchAttendance')}
                      </button>

                      <button 
                        onClick={() => clearLogs(device)}
                        disabled={syncing !== null}
                        className="flex-1 bg-rose-50 border border-rose-200 text-rose-600 hover:bg-rose-100 font-bold py-3 px-4 rounded-xl flex items-center justify-center gap-2 text-xs uppercase tracking-wider transition-all shadow-sm disabled:opacity-50 active:scale-95 cursor-pointer"
                      >
                        {syncing === 'clear-' + device.id ? (
                          <RefreshCw className="w-4 h-4 animate-spin" />
                        ) : (
                          <Eraser className="w-4 h-4" />
                        )}
                        {t('deviceSettings.clearMachineLog')}
                      </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="border border-border rounded-2xl overflow-hidden overflow-x-auto shadow-sm bg-card">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-secondary border-b border-border text-[10px] font-bold text-foreground/70 uppercase tracking-wider">
                      <th className="px-5 py-4 w-12 text-center">
                        <input 
                          type="checkbox"
                          checked={devices.length > 0 && selectedDeviceIds.length === devices.length}
                          onChange={toggleAllDevices}
                          className="w-4 h-4 text-blue-600 rounded border-border focus:ring-blue-500 cursor-pointer"
                        />
                      </th>
                      <th className="px-5 py-4">{t('deviceSettings.machineName')}</th>
                      <th className="px-5 py-4">{t('deviceSettings.table.ipPort', 'IP & Port')}</th>
                      <th className="px-5 py-4">{t('deviceSettings.table.autoSync', 'Auto Sync')}</th>
                      <th className="px-5 py-4">{t('deviceSettings.table.lastSync', 'Terakhir Sync')}</th>
                      <th className="px-5 py-4 text-right">{t('common.actions', 'Aksi')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {devices.map(device => (
                      <tr key={device.id} className="hover:bg-secondary/50 transition-colors">
                        <td className="px-5 py-4 w-12 text-center">
                          <input 
                            type="checkbox"
                            checked={selectedDeviceIds.includes(device.id)}
                            onChange={() => toggleDeviceSelection(device.id)}
                            className="w-4 h-4 text-blue-600 rounded border-border focus:ring-blue-500 cursor-pointer"
                          />
                        </td>
                        <td className="px-5 py-4 font-bold text-foreground">
                          <div className="flex items-center gap-2">
                            {device.name}
                            <span className={`text-[8px] px-1.5 py-0.5 rounded font-bold uppercase tracking-wider ${device.status === 'ONLINE' ? 'bg-emerald-50 text-emerald-600 border border-emerald-100' : 'bg-secondary text-foreground/70 border border-border'}`}>
                              {device.status}
                            </span>
                          </div>
                        </td>
                        <td className="px-5 py-4 text-foreground/80 font-semibold font-mono">
                          {device.ipAddress}:{device.port}
                        </td>
                        <td className="px-5 py-4">
                          <div className="flex items-center gap-2">
                            <input 
                              type="checkbox" 
                              checked={device.autoSyncEnabled} 
                              onChange={(e) => handleUpdate(device.id, { ...device, autoSyncEnabled: e.target.checked })}
                              className="w-3.5 h-3.5 text-blue-600 rounded focus:ring-blue-500 cursor-pointer"
                            />
                            {device.autoSyncEnabled ? (
                              <input 
                                type="time" 
                                value={device.autoSyncTime || ''}
                                onChange={(e) => handleUpdate(device.id, { ...device, autoSyncTime: e.target.value })}
                                className="bg-secondary border border-border rounded px-1.5 py-0.5 text-[10px] font-bold text-foreground outline-none focus:border-blue-500"
                              />
                            ) : (
                              <span className="text-[10px] font-bold text-foreground/50 uppercase tracking-widest">OFF</span>
                            )}
                          </div>
                        </td>
                        <td className="px-5 py-4 text-[10px] font-bold text-foreground/70 uppercase tracking-wider">
                          {device.lastSync ? new Date(device.lastSync).toLocaleString('id-ID', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }) : t('deviceSettings.neverSynced')}
                        </td>
                        <td className="px-5 py-4 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              onClick={() => testConnection(device)}
                              disabled={syncing === 'test-' + device.id}
                              className="p-2 text-blue-600 bg-blue-50 hover:bg-blue-100 rounded-lg flex items-center justify-center transition-colors border border-blue-100 cursor-pointer"
                              title={t('deviceSettings.testConnection')}
                            >
                              <Wifi className={`w-3.5 h-3.5 ${syncing === 'test-' + device.id ? 'animate-pulse' : ''}`} />
                            </button>
                            <button
                              onClick={() => syncUsers(device.id)}
                              disabled={syncing !== null}
                              className="p-2 text-foreground/80 bg-secondary hover:bg-secondary rounded-lg flex items-center justify-center transition-colors border border-border cursor-pointer"
                              title={t('deviceSettings.syncUsers')}
                            >
                              {syncing === 'users-' + device.id ? (
                                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Users className="w-3.5 h-3.5" />
                              )}
                            </button>
                            <button
                              onClick={() => syncAttendance(device.id)}
                              disabled={syncing !== null}
                              className="p-2 text-white bg-blue-600 hover:bg-blue-700 rounded-lg flex items-center justify-center transition-colors shadow-sm cursor-pointer"
                              title={t('deviceSettings.fetchAttendance')}
                            >
                              {syncing === 'attend-' + device.id ? (
                                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Download className="w-3.5 h-3.5" />
                              )}
                            </button>
                            <button
                              onClick={() => clearLogs(device)}
                              disabled={syncing !== null}
                              className="p-2 text-rose-600 bg-rose-50 hover:bg-rose-100 rounded-lg flex items-center justify-center transition-colors border border-rose-100 cursor-pointer"
                              title={t('deviceSettings.clearMachineLog')}
                            >
                              {syncing === 'clear-' + device.id ? (
                                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Eraser className="w-3.5 h-3.5" />
                              )}
                            </button>
                            <button
                              onClick={() => setEditingDevice({ ...device })}
                              className="p-2 text-foreground/80 bg-secondary hover:bg-secondary rounded-lg flex items-center justify-center transition-colors border border-border cursor-pointer"
                              title={t('deviceSettings.editMachine')}
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => handleDelete(device.id)}
                              className="p-2 text-rose-700 hover:bg-secondary rounded-lg flex items-center justify-center transition-colors ml-1.5 cursor-pointer"
                              title={t('deviceSettings.deleteDevice')}
                            >
                              <Trash2 className="w-3.5 h-3.5 text-foreground/50 hover:text-rose-600" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
      {/* Progress Tarik Absensi */}
      {syncProgress && (
        <div className="fixed inset-0 z-[60] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-card rounded-3xl shadow-2xl w-full max-w-md p-8 animate-in zoom-in-95 duration-200">
            <div className="flex items-center gap-3 mb-5">
              <div className={`w-11 h-11 rounded-2xl flex items-center justify-center ${syncProgress.phase === 'error' ? 'bg-rose-100 text-rose-600' : 'bg-blue-100 text-blue-600'}`}>
                <Download className={`w-6 h-6 ${syncProgress.phase !== 'error' && syncProgress.phase !== 'done' ? 'animate-bounce' : ''}`} />
              </div>
              <div>
                <p className="font-bold text-foreground">{syncProgress.phase === 'error' ? t('deviceSettings.pullFailed', 'Gagal Menarik Data') : t('deviceSettings.pullingAttendance', 'Menarik Data Absensi')}</p>
                <p className="text-xs text-foreground/70 mt-0.5">{syncProgress.message || t('common.processing', 'Memproses...')}</p>
              </div>
            </div>
            <div className="w-full h-3 bg-secondary rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-500 ${syncProgress.phase === 'error' ? 'bg-rose-500' : 'bg-blue-600'}`}
                style={{ width: `${syncProgress.percent || 0}%` }}
              />
            </div>
            <div className="flex items-center justify-between mt-2">
              <span className="text-[11px] font-semibold text-foreground/50 uppercase tracking-wider">{syncProgress.phase}</span>
              <span className="text-sm font-bold text-foreground">{syncProgress.percent || 0}%</span>
            </div>
            <p className="text-[11px] text-foreground/50 mt-4 text-center">{t('deviceSettings.largeLogNote', 'Untuk log sangat besar, proses bisa memakan beberapa menit. Jangan tutup halaman ini.')}</p>
          </div>
        </div>
      )}

      {previewData && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-card rounded-3xl shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-200">
            <div className="p-6 border-b border-border flex items-center justify-between bg-card">
              <div>
                <h3 className="text-xl font-bold text-foreground">{t('deviceSettings.previewModal.title', 'Preview Data Absensi Baru')}</h3>
                <p className="text-sm text-foreground/70 mt-1">{t('deviceSettings.previewModal.foundCount', { count: previewData.length, defaultValue: `Ditemukan ${previewData.length} record absensi dari mesin fingerprint.` })}</p>
              </div>
              <button 
                onClick={() => { setPreviewData(null); setSyncToken(null); }}
                className="w-8 h-8 flex items-center justify-center rounded-full bg-secondary hover:bg-border text-foreground/70 transition-colors"
              >
                ✕
              </button>
            </div>
            
            <div className="flex-1 overflow-auto p-6 bg-secondary space-y-4">
              {previewDiagnostics && (
                <div className="bg-card border border-border rounded-2xl p-4 text-xs flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className={`px-2.5 py-1 rounded-lg font-bold ${previewDiagnostics.truncated ? 'bg-rose-100 text-rose-700' : 'bg-emerald-100 text-emerald-700'}`}>
                      {previewDiagnostics.truncated ? '⚠️ Terpotong' : '✅ 100% Utuh'}: {previewDiagnostics.totalLogsFromDevice}{previewDiagnostics.deviceReportedCount != null ? ` / ${previewDiagnostics.deviceReportedCount}` : ''} log
                    </span>
                    {previewDiagnostics.protocol && (
                      <span className="px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 font-mono font-semibold">
                        Engine: {previewDiagnostics.protocol}
                      </span>
                    )}
                    <span className="text-foreground/70">
                      Dalam rentang: <strong className="text-foreground">{previewDiagnostics.logsInRange}</strong> · Cocok karyawan: <strong className="text-foreground">{previewDiagnostics.logsMatchedEmployee}</strong>
                    </span>
                  </div>
                  {previewDiagnostics.deviceDateRange && (
                    <span className="text-[11px] font-mono text-foreground/60">
                      Log Mesin: {new Date(previewDiagnostics.deviceDateRange.earliest).toLocaleDateString('id-ID')} → {new Date(previewDiagnostics.deviceDateRange.latest).toLocaleString('id-ID')}
                    </span>
                  )}
                </div>
              )}
              {previewDiagnostics && (previewDiagnostics.unmatchedPinCount > 0 || previewDiagnostics.truncated) && (
                <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 text-xs text-amber-800 space-y-1.5">
                  {previewDiagnostics.truncated && (
                    <p className="font-bold text-rose-700">
                      ⚠️ Peringatan: Hanya {previewDiagnostics.totalLogsFromDevice} dari {previewDiagnostics.deviceReportedCount} log mesin yang tertarik. Disarankan tarik ulang jika belum lengkap.
                    </p>
                  )}
                  {previewDiagnostics.unmatchedPinCount > 0 && (
                    <div>
                      <p className="font-bold">
                        ℹ️ Terdapat {previewDiagnostics.unmatchedPinCount} PIN di mesin yang belum terhubung ke karyawan di database (dilewati):
                      </p>
                      <p className="text-[11px] text-amber-700 mt-1 font-mono">
                        {(previewDiagnostics.unmatchedPins || []).slice(0, 10).map(u => `PIN ${u.pin} (${u.name})`).join(', ')}
                        {previewDiagnostics.unmatchedPinCount > 10 ? ` ...dan ${previewDiagnostics.unmatchedPinCount - 10} lainnya.` : ''}
                      </p>
                    </div>
                  )}
                </div>
              )}
              <div className="bg-card border border-border rounded-2xl overflow-hidden shadow-sm">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-secondary border-b border-border text-[10px] font-bold text-foreground/70 uppercase tracking-wider">
                      <th className="px-6 py-4">{t('common.employee', 'Karyawan')}</th>
                      <th className="px-6 py-4">{t('common.date', 'Tanggal')}</th>
                      <th className="px-6 py-4">{t('attendancePage.colCheckIn', 'Check In')}</th>
                      <th className="px-6 py-4">{t('attendancePage.colCheckOut', 'Check Out')}</th>
                      <th className="px-6 py-4">{t('common.status', 'Status')}</th>
                    </tr>
                  </thead>
                  <tbody className="text-sm divide-y divide-border">
                    {previewData.map((record, idx) => (
                      <tr key={idx} className="hover:bg-secondary/50 transition-colors">
                        <td className="px-6 py-4">
                          <div className="font-bold text-foreground">{record.employeeName}</div>
                          <div className="text-xs text-foreground/70">NIK: {record.employeeCode}</div>
                        </td>
                        <td className="px-6 py-4 text-foreground/80">
                          {new Date(record.date).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' })}
                        </td>
                        <td className="px-6 py-4 font-medium text-foreground">
                          {record.checkIn ? new Date(record.checkIn).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) : <span className="text-foreground/50">—</span>}
                        </td>
                        <td className="px-6 py-4 font-medium text-foreground">
                          {record.checkOut ? new Date(record.checkOut).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) : <span className="text-foreground/50">—</span>}
                        </td>
                        <td className="px-6 py-4">
                          <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider ${getStatusColor(record.status)}`}>
                            {getStatusLabel(record.status)}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="p-6 border-t border-border bg-card flex justify-end gap-3 shrink-0">
              <button 
                onClick={() => { setPreviewData(null); setSyncToken(null); }}
                className="px-6 py-2.5 rounded-xl font-bold text-sm text-foreground/70 hover:text-foreground hover:bg-secondary transition-all"
              >
                {t('common.cancel', 'Batal')}
              </button>
              <button 
                onClick={commitSyncAttendance}
                disabled={syncing === 'commit-' + activeDeviceId}
                className="bg-blue-600 hover:bg-blue-700 text-white px-6 py-2.5 rounded-xl font-bold text-sm flex items-center gap-2 shadow-sm transition-all disabled:opacity-50"
              >
                {syncing === 'commit-' + activeDeviceId ? (
                  <RefreshCw className="w-4 h-4 animate-spin" />
                ) : (
                  <Download className="w-4 h-4" />
                )}
                Simpan {previewData.length} Data Absen
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Sync Personnel Result Modal */}
      {syncPersonnelResult && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-card rounded-3xl shadow-2xl w-full max-w-5xl max-h-[90vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-200">
            <div className="p-6 border-b border-border flex items-center justify-between bg-card">
              <div>
                <h3 className="text-xl font-bold text-foreground">📋 Detail {t('deviceSettings.syncPersonnel')} — {t('deviceSettings.personnelModal.subtitle', 'Data Mesin Fingerprint')}</h3>
                <p className="text-sm text-foreground/70 mt-1">
                  Preview Data: Silakan centang karyawan yang ingin disinkronkan ke database.
                </p>
              </div>
              <button 
                onClick={() => { setSyncPersonnelResult(null); fetchDevices(); }}
                className="w-8 h-8 flex items-center justify-center rounded-full bg-secondary hover:bg-border text-foreground/70 transition-colors"
              >
                ✕
              </button>
            </div>

            {/* Summary Cards */}
            <div className="p-4 bg-secondary border-b border-border grid grid-cols-5 gap-3">
              <div 
                onClick={() => setSyncPersonnelFilter('ALL')}
                className={`bg-card rounded-xl p-3 border text-center cursor-pointer transition-all ${syncPersonnelFilter === 'ALL' ? 'border-slate-800 shadow-md ring-2 ring-slate-800/20' : 'border-border hover:border-slate-400 opacity-60 hover:opacity-100'}`}>
                <div className="text-2xl font-black text-foreground">{syncPersonnelResult.data?.totalMachine || 0}</div>
                <div className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider mt-1">{t('deviceSettings.totalOnMachine')}</div>
              </div>
              <div 
                onClick={() => setSyncPersonnelFilter('linked')}
                className={`bg-emerald-50 rounded-xl p-3 border text-center cursor-pointer transition-all ${syncPersonnelFilter === 'linked' ? 'border-emerald-500 shadow-md ring-2 ring-emerald-500/20' : 'border-emerald-200 hover:border-emerald-400 opacity-60 hover:opacity-100'}`}>
                <div className="text-2xl font-black text-emerald-600">{syncPersonnelResult.data?.linked || 0}</div>
                <div className="text-[10px] font-bold text-emerald-600 uppercase tracking-wider mt-1">{t('deviceSettings.personnelModal.autoLink', 'Auto-Link')}</div>
              </div>
              <div 
                onClick={() => setSyncPersonnelFilter('new')}
                className={`bg-blue-50 rounded-xl p-3 border text-center cursor-pointer transition-all ${syncPersonnelFilter === 'new' ? 'border-blue-500 shadow-md ring-2 ring-blue-500/20' : 'border-blue-200 hover:border-blue-400 opacity-60 hover:opacity-100'}`}>
                <div className="text-2xl font-black text-blue-600">{syncPersonnelResult.data?.new || 0}</div>
                <div className="text-[10px] font-bold text-blue-600 uppercase tracking-wider mt-1">{t('deviceSettings.personnelModal.newLabel', 'Baru')}</div>
              </div>
              <div 
                onClick={() => setSyncPersonnelFilter('already_linked')}
                className={`bg-secondary rounded-xl p-3 border text-center cursor-pointer transition-all ${syncPersonnelFilter === 'already_linked' ? 'border-slate-500 shadow-md ring-2 ring-slate-500/20' : 'border-border hover:border-slate-400 opacity-60 hover:opacity-100'}`}>
                <div className="text-2xl font-black text-foreground/80">{syncPersonnelResult.data?.alreadyLinked || 0}</div>
                <div className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider mt-1">{t('deviceSettings.personnelModal.alreadyLinked', 'Sudah Terlink')}</div>
              </div>
              <div 
                onClick={() => setSyncPersonnelFilter('inactive_ignored')}
                className={`bg-amber-50 rounded-xl p-3 border text-center cursor-pointer transition-all ${syncPersonnelFilter === 'inactive_ignored' ? 'border-amber-500 shadow-md ring-2 ring-amber-500/20' : 'border-amber-200 hover:border-amber-400 opacity-60 hover:opacity-100'}`}>
                <div className="text-2xl font-black text-amber-600">{syncPersonnelResult.data?.inactive || 0}</div>
                <div className="text-[10px] font-bold text-amber-600 uppercase tracking-wider mt-1">{t('deviceSettings.personnelModal.ignored', 'Diabaikan')}</div>
              </div>
            </div>
            
            <div className="flex-1 overflow-auto p-6 bg-secondary space-y-4">
              {previewDiagnostics && (
                <div className="bg-card border border-border rounded-2xl p-4 text-xs flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className={`px-2.5 py-1 rounded-lg font-bold ${previewDiagnostics.truncated ? 'bg-rose-100 text-rose-700' : 'bg-emerald-100 text-emerald-700'}`}>
                      {previewDiagnostics.truncated ? '⚠️ Terpotong' : '✅ 100% Utuh'}: {previewDiagnostics.totalLogsFromDevice}{previewDiagnostics.deviceReportedCount != null ? ` / ${previewDiagnostics.deviceReportedCount}` : ''} log
                    </span>
                    {previewDiagnostics.protocol && (
                      <span className="px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 font-mono font-semibold">
                        Engine: {previewDiagnostics.protocol}
                      </span>
                    )}
                    <span className="text-foreground/70">
                      Dalam rentang: <strong className="text-foreground">{previewDiagnostics.logsInRange}</strong> · Cocok karyawan: <strong className="text-foreground">{previewDiagnostics.logsMatchedEmployee}</strong>
                    </span>
                  </div>
                  {previewDiagnostics.deviceDateRange && (
                    <span className="text-[11px] font-mono text-foreground/60">
                      Log Mesin: {new Date(previewDiagnostics.deviceDateRange.earliest).toLocaleDateString('id-ID')} → {new Date(previewDiagnostics.deviceDateRange.latest).toLocaleString('id-ID')}
                    </span>
                  )}
                </div>
              )}
              {previewDiagnostics && (previewDiagnostics.unmatchedPinCount > 0 || previewDiagnostics.truncated) && (
                <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 text-xs text-amber-800 space-y-1.5">
                  {previewDiagnostics.truncated && (
                    <p className="font-bold text-rose-700">
                      ⚠️ Peringatan: Hanya {previewDiagnostics.totalLogsFromDevice} dari {previewDiagnostics.deviceReportedCount} log mesin yang tertarik. Disarankan tarik ulang jika belum lengkap.
                    </p>
                  )}
                  {previewDiagnostics.unmatchedPinCount > 0 && (
                    <div>
                      <p className="font-bold">
                        ℹ️ Terdapat {previewDiagnostics.unmatchedPinCount} PIN di mesin yang belum terhubung ke karyawan di database (dilewati):
                      </p>
                      <p className="text-[11px] text-amber-700 mt-1 font-mono">
                        {(previewDiagnostics.unmatchedPins || []).slice(0, 10).map(u => `PIN ${u.pin} (${u.name})`).join(', ')}
                        {previewDiagnostics.unmatchedPinCount > 10 ? ` ...dan ${previewDiagnostics.unmatchedPinCount - 10} lainnya.` : ''}
                      </p>
                    </div>
                  )}
                </div>
              )}
              <div className="bg-card border border-border rounded-2xl overflow-hidden shadow-sm">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-secondary border-b border-border text-[10px] font-bold text-foreground/70 uppercase tracking-wider">
                      <th className="px-4 py-3 text-center">
                        <input 
                          type="checkbox" 
                          className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500"
                          onChange={(e) => {
                            const val = e.target.checked;
                            const newObj = { ...selectedPersonnel };
                            syncPersonnelResult.data.details.forEach(item => {
                              if (syncPersonnelFilter === 'ALL' || item.status === syncPersonnelFilter) {
                                if (item.status === 'new' || item.status === 'linked') newObj[item.acNo] = val;
                              }
                            });
                            setSelectedPersonnel(newObj);
                          }}
                        />
                      </th>
                      <th className="px-4 py-3">{t('deviceSettings.acNoMachine')}</th>
                      <th className="px-4 py-3">{t('deviceSettings.nameOnMachine')}</th>
                      <th className="px-4 py-3">{t('deviceSettings.personnelModal.nameInDb', 'Nama di Database')}</th>
                      <th className="px-4 py-3">{t('common.status', 'Status')}</th>
                    </tr>
                  </thead>
                  <tbody className="text-sm divide-y divide-border">
                    {(syncPersonnelResult.data?.details || [])
                      .filter(item => syncPersonnelFilter === 'ALL' || item.status === syncPersonnelFilter)
                      .map((item, idx) => (
                      <tr key={idx} className="hover:bg-secondary/50 transition-colors">
                        <td className="px-4 py-3 text-center">
                           {(item.status === 'new' || item.status === 'linked') ? (
                             <input 
                               type="checkbox" 
                               checked={!!selectedPersonnel[item.acNo]} 
                               onChange={(e) => setSelectedPersonnel({...selectedPersonnel, [item.acNo]: e.target.checked})}
                               className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500 cursor-pointer"
                             />
                           ) : (
                             <span className="text-foreground/40">-</span>
                           )}
                        </td>
                        <td className="px-4 py-3 font-bold text-foreground font-mono">{item.acNo}</td>
                        <td className="px-4 py-3 text-foreground font-medium">{item.machineName || '-'}</td>
                        <td className="px-4 py-3 text-foreground">{item.dbName}</td>
                        <td className="px-4 py-3">
                          <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                            item.status === 'linked' ? 'bg-emerald-100 text-emerald-700' :
                            item.status === 'new' ? 'bg-blue-100 text-blue-700' :
                            'bg-secondary text-foreground/80'
                          }`}>
                            {item.statusText}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="p-6 border-t border-border bg-card flex justify-end gap-3 shrink-0">
               <button 
                 onClick={() => { setSyncPersonnelResult(null); fetchDevices(); }}
                 className="px-6 py-2.5 rounded-xl font-bold text-sm text-foreground/70 hover:text-foreground hover:bg-secondary transition-all"
               >
                 {t('common.cancel', 'Batal')}
               </button>
              <button 
                onClick={commitPersonnel}
                disabled={syncing === 'commit-users'}
                className="bg-blue-600 hover:bg-blue-700 text-white px-6 py-2.5 rounded-xl font-bold text-sm flex items-center gap-2 shadow-sm transition-all disabled:opacity-50"
              >
                {syncing === 'commit-users' ? <RefreshCw className="w-4 h-4 animate-spin" /> : <CheckCircle className="w-4 h-4" />}
                {t('deviceSettings.saveAndSyncEmp', 'Simpan & Sync Karyawan')}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Sync Diagnostics Modal */}
      {syncDiagnostics && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-card rounded-3xl shadow-2xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-200">
            <div className="p-6 border-b border-border flex items-center justify-between bg-amber-50">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-amber-100 rounded-xl flex items-center justify-center">
                  <AlertTriangle className="w-5 h-5 text-amber-600" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-foreground">{t('deviceSettings.diagModal.title', 'Sync Gagal — Data Tidak Cocok')}</h3>
                  <p className="text-xs text-amber-700 font-semibold mt-0.5">{t('deviceSettings.unlinkedEmployeeWarning')}</p>
                </div>
              </div>
              <button 
                onClick={() => setSyncDiagnostics(null)}
                className="w-8 h-8 flex items-center justify-center rounded-full bg-card hover:bg-secondary text-foreground/70 transition-colors"
              >
                ✕
              </button>
            </div>

            {/* Summary Cards */}
            <div className="p-4 bg-secondary border-b border-border grid grid-cols-2 md:grid-cols-4 gap-3">
              <div className="bg-card rounded-xl p-3 border border-border text-center">
                <div className="text-2xl font-black text-foreground">{syncDiagnostics.totalLogsFromDevice || 0}</div>
                <div className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider mt-1">{t('deviceSettings.logOnMachine')}</div>
              </div>
              <div className="bg-blue-50 rounded-xl p-3 border border-blue-200 text-center">
                <div className="text-2xl font-black text-blue-600">{syncDiagnostics.logsInRange || 0}</div>
                <div className="text-[10px] font-bold text-blue-600 uppercase tracking-wider mt-1">{t('deviceSettings.diagModal.inRange', 'Dalam Range')}</div>
              </div>
              <div className="bg-rose-50 rounded-xl p-3 border border-rose-200 text-center">
                <div className="text-2xl font-black text-rose-600">{syncDiagnostics.unmatchedPinCount || 0}</div>
                <div className="text-[10px] font-bold text-rose-600 uppercase tracking-wider mt-1">{t('deviceSettings.diagModal.unmatchedPins', 'PIN Tidak Cocok')}</div>
              </div>
              <div className="bg-emerald-50 rounded-xl p-3 border border-emerald-200 text-center">
                <div className="text-2xl font-black text-emerald-600">{syncDiagnostics.linkedEmployeeCount || 0}</div>
                <div className="text-[10px] font-bold text-emerald-600 uppercase tracking-wider mt-1">{t('deviceSettings.diagModal.linkedEmployees', 'Karyawan Terlink')}</div>
              </div>
            </div>

            <div className="flex-1 overflow-auto p-6">
              {/* Explanation - Dynamic based on scenario */}
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 mb-5">
                <div className="flex items-start gap-3">
                  <Info className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                  <div className="text-sm text-amber-900">
                    <p className="font-bold mb-1">{t('deviceSettings.diagModal.whyNoData', 'Mengapa tidak ada data yang di-sync?')}</p>
                    
                    {/* Scenario 1: Device has logs but none in date range (old data) */}
                    {syncDiagnostics.totalLogsFromDevice > 0 && syncDiagnostics.logsInRange === 0 && (
                      <>
                        <p className="text-amber-800">Mesin memiliki <strong>{syncDiagnostics.totalLogsFromDevice.toLocaleString()}</strong> log absensi, tapi <strong>tidak ada satupun</strong> yang masuk dalam range tanggal yang dipilih.</p>
                        {syncDiagnostics.deviceDateRange && (
                          <div className="mt-2 p-3 bg-card border border-amber-300 rounded-lg">
                            <p className="text-xs font-bold text-amber-700 uppercase tracking-wider mb-1">{t('deviceSettings.diagModal.dataOnMachine', 'Data di Mesin:')}</p>
                            <p className="text-amber-900 font-semibold">
                              {new Date(syncDiagnostics.deviceDateRange.earliest).toLocaleDateString('id-ID', { day: '2-digit', month: 'long', year: 'numeric' })}
                              {' '}s/d{' '}
                              {new Date(syncDiagnostics.deviceDateRange.latest).toLocaleDateString('id-ID', { day: '2-digit', month: 'long', year: 'numeric' })}
                            </p>
                          </div>
                        )}
                        <p className="mt-2 font-bold text-amber-900">{"→"} Data log di mesin ini sudah lama / tidak sesuai dengan range tanggal yang dipilih. Pastikan mesin menyimpan data absensi terbaru.</p>
                      </>
                    )}
                    
                    {/* Scenario 2: Logs in range but no employee match */}
                    {syncDiagnostics.logsInRange > 0 && syncDiagnostics.unmatchedPinCount > 0 && (
                      <>
                        <p className="text-amber-800">Mesin memiliki <strong>{syncDiagnostics.logsInRange.toLocaleString()}</strong> log dalam range tanggal, tapi <strong>{syncDiagnostics.unmatchedPinCount}</strong> PIN tidak cocok dengan karyawan manapun.</p>
                        <p className="mt-2 text-amber-800">Saat ini <strong>{syncDiagnostics.linkedEmployeeCount || 0} dari {syncDiagnostics.totalEmployees || 0}</strong> karyawan yang sudah terhubung.</p>
                        <p className="mt-2 font-bold text-amber-900">{"→"} Klik tombol <strong>"SYNC PERSONNEL"</strong> terlebih dahulu untuk menghubungkan data karyawan di mesin dengan database!</p>
                      </>
                    )}

                    {/* Scenario 3: No logs at all */}
                    {syncDiagnostics.totalLogsFromDevice === 0 && (
                      <p className="text-amber-800">{t('deviceSettings.noLogsWarning')}</p>
                    )}
                  </div>
                </div>
              </div>

              {/* Unmatched PINs Table */}
              {syncDiagnostics.unmatchedPins && syncDiagnostics.unmatchedPins.length > 0 && (
                <div>
                  <h4 className="text-xs font-bold text-foreground/70 uppercase tracking-wider mb-3">{t('deviceSettings.unmatchedPinTitle')}</h4>
                  <div className="bg-card border border-border rounded-xl overflow-hidden">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-secondary border-b border-border text-[10px] font-bold text-foreground/70 uppercase tracking-wider">
                          <th className="px-4 py-3">No</th>
                          <th className="px-4 py-3">PIN (AC No.)</th>
                          <th className="px-4 py-3">{t('deviceSettings.nameOnMachine')}</th>
                        </tr>
                      </thead>
                      <tbody className="text-sm divide-y divide-border">
                        {syncDiagnostics.unmatchedPins.map((item, idx) => (
                          <tr key={idx} className="hover:bg-secondary/50">
                            <td className="px-4 py-2.5 text-foreground/70">{idx + 1}</td>
                            <td className="px-4 py-2.5 font-bold text-foreground font-mono">{item.pin}</td>
                            <td className="px-4 py-2.5 text-foreground">{item.name}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>

            <div className="p-6 border-t border-border bg-card flex justify-end gap-3 shrink-0">
              <button 
                onClick={() => setSyncDiagnostics(null)}
                className="px-5 py-2.5 rounded-xl font-bold text-sm text-foreground/70 hover:text-foreground hover:bg-secondary transition-all"
              >
                {t('common.close', 'Tutup')}
              </button>
              <button 
                onClick={() => { setSyncDiagnostics(null); /* Trigger sync personnel for the first device */ if(devices.length > 0) syncUsers(devices[0].id); }}
                className="bg-blue-600 hover:bg-blue-700 text-white px-5 py-2.5 rounded-xl font-bold text-sm flex items-center gap-2 shadow-sm transition-all"
              >
                <Users className="w-4 h-4" />
                {t('deviceSettings.runEmpSync', 'Jalankan Sinkronisasi Karyawan')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bulk Progress Modal */}
      {bulkProgress && bulkProgress.isOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-card rounded-3xl shadow-2xl w-full max-w-2xl max-h-[85vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-200">
            <div className="p-6 border-b border-border flex items-center justify-between bg-secondary">
              <div>
                <h3 className="text-xl font-bold text-foreground">{bulkProgress.title}</h3>
                <p className="text-sm text-foreground/70 mt-1">
                  {bulkProgress.isRunning ? t('deviceSettings.bulkProcessing') : t('deviceSettings.bulkFinished')}
                </p>
              </div>
              {!bulkProgress.isRunning && (
                <button 
                  onClick={() => setBulkProgress(null)}
                  className="w-8 h-8 flex items-center justify-center rounded-full bg-secondary hover:bg-border text-foreground/70 transition-colors cursor-pointer"
                >
                  ✕
                </button>
              )}
            </div>
            
            {/* Summary Cards */}
            <div className={`px-6 py-4 bg-secondary/50 grid gap-4 border-b border-border ${
              bulkProgress.title === 'Tarik Absensi Massal' ? 'grid-cols-2 md:grid-cols-4' : 'grid-cols-2'
            }`}>
              <div className="bg-emerald-50 border border-emerald-200/60 rounded-2xl p-4 flex items-center gap-3 shadow-sm">
                <div className="w-10 h-10 rounded-xl bg-emerald-500/10 text-emerald-600 flex items-center justify-center font-bold text-base border border-emerald-200">
                  ✓
                </div>
                <div>
                  <p className="text-[10px] font-bold text-emerald-600 uppercase tracking-wider">{t('common.success', 'Berhasil')}</p>
                  <p className="text-xl font-bold text-emerald-800 mt-0.5 flex items-baseline gap-1">
                    {Object.values(bulkProgress.deviceStatuses).filter(s => s.status === 'success').length}
                    <span className="text-xs font-normal text-emerald-600">/ {Object.keys(bulkProgress.deviceStatuses).length} {t('common.machine', 'Mesin')}</span>
                  </p>
                </div>
              </div>
              <div className="bg-rose-50 border border-rose-200/60 rounded-2xl p-4 flex items-center gap-3 shadow-sm">
                <div className="w-10 h-10 rounded-xl bg-rose-500/10 text-rose-600 flex items-center justify-center font-bold text-base border border-rose-200">
                  ✕
                </div>
                <div>
                  <p className="text-[10px] font-bold text-rose-600 uppercase tracking-wider">{t('common.failed', 'Gagal')}</p>
                  <p className="text-xl font-bold text-rose-800 mt-0.5 flex items-baseline gap-1">
                    {Object.values(bulkProgress.deviceStatuses).filter(s => s.status === 'error').length}
                    <span className="text-xs font-normal text-rose-600">/ {Object.keys(bulkProgress.deviceStatuses).length} {t('common.machine', 'Mesin')}</span>
                  </p>
                </div>
              </div>
              {bulkProgress.title === 'Tarik Absensi Massal' && (
                <>
                  <div className="bg-blue-50 border border-blue-200/60 rounded-2xl p-4 flex items-center gap-3 shadow-sm">
                    <div className="w-10 h-10 rounded-xl bg-blue-500/10 text-blue-600 flex items-center justify-center border border-blue-200">
                      <FileText className="w-5 h-5" />
                    </div>
                    <div>
                      <p className="text-[10px] font-bold text-blue-600 uppercase tracking-wider">{t('deviceSettings.bulkModal.totalRecords', 'Total Record')}</p>
                      <p className="text-xl font-bold text-blue-800 mt-0.5 flex items-baseline gap-1">
                        {Object.values(bulkProgress.deviceStatuses).reduce((sum, s) => sum + (s.savedCount || 0), 0)}
                        <span className="text-xs font-normal text-blue-600">{t('deviceSettings.bulkModal.logUnit', 'Log')}</span>
                      </p>
                    </div>
                  </div>
                  <div className="bg-violet-50 border border-violet-200/60 rounded-2xl p-4 flex items-center gap-3 shadow-sm">
                    <div className="w-10 h-10 rounded-xl bg-violet-500/10 text-violet-600 flex items-center justify-center border border-violet-200">
                      <Users className="w-5 h-5" />
                    </div>
                    <div>
                      <p className="text-[10px] font-bold text-violet-600 uppercase tracking-wider">{t('common.employees', 'Karyawan')}</p>
                      <p className="text-xl font-bold text-violet-800 mt-0.5 flex items-baseline gap-1">
                        {Object.values(bulkProgress.deviceStatuses).reduce((sum, s) => sum + (s.employeeCount || 0), 0)}
                        <span className="text-xs font-normal text-violet-600">{t('common.people', 'Orang')}</span>
                      </p>
                    </div>
                  </div>
                </>
              )}
            </div>
            
            <div className="flex-1 overflow-auto p-6 bg-secondary space-y-4">
              {Object.entries(bulkProgress.deviceStatuses).map(([id, item]) => (
                <div key={id} className="bg-card p-4 rounded-2xl border border-border flex items-center justify-between gap-4 shadow-sm">
                  <div className="min-w-0">
                    <h4 className="font-bold text-foreground truncate">{item.name}</h4>
                    <p className="text-xs text-foreground/70 font-mono mt-0.5">{item.ipAddress}:{item.port}</p>
                    <p className={`text-xs mt-1.5 font-medium ${
                      item.status === 'success' ? 'text-emerald-600' :
                      item.status === 'error' ? 'text-rose-600 font-semibold' :
                      item.status === 'running' ? 'text-blue-600 animate-pulse' :
                      'text-foreground/50'
                    }`}>
                      {item.message}
                    </p>
                  </div>
                  
                  <div className="shrink-0">
                    {item.status === 'success' && (
                      <span className="w-8 h-8 rounded-full bg-emerald-50 text-emerald-600 border border-emerald-200 flex items-center justify-center font-bold text-sm">✓</span>
                    )}
                    {item.status === 'error' && (
                      <span className="w-8 h-8 rounded-full bg-rose-50 text-rose-600 border border-rose-200 flex items-center justify-center font-bold text-sm">✕</span>
                    )}
                    {item.status === 'running' && (
                      <RefreshCw className="w-5 h-5 text-blue-600 animate-spin" />
                    )}
                    {item.status === 'pending' && (
                      <span className="w-8 h-8 rounded-full bg-secondary text-foreground/50 border border-border flex items-center justify-center font-medium text-xs">...</span>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <div className="p-6 border-t border-border bg-card flex justify-end shrink-0">
              <button 
                onClick={() => setBulkProgress(null)}
                disabled={bulkProgress.isRunning}
                className="w-full sm:w-auto bg-blue-600 hover:bg-blue-700 text-white disabled:bg-slate-300 disabled:text-foreground/70 disabled:cursor-not-allowed px-8 py-3 rounded-xl font-bold text-sm shadow-sm transition-all text-center cursor-pointer"
              >
                {bulkProgress.isRunning ? t('deviceSettings.processing') : t('deviceSettings.close')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default DeviceSettings;
