import { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Upload, FileText, Loader2 } from 'lucide-react';
import { employeeAPI, getFileUrl } from '../../../services/api';

const EmployeeDocumentsTab = ({ employeeId }) => {
  const { t } = useTranslation();
  const [documents, setDocuments] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [name, setName] = useState('');
  const [expiryDate, setExpiryDate] = useState('');
  const [physicalLocator, setPhysicalLocator] = useState('');
  const [file, setFile] = useState(null);

  const fetchDocs = async () => {
    if (!employeeId) return;
    setIsLoading(true);
    try {
      const res = await employeeAPI.getDocuments(employeeId);
      if (res.success) {
        setDocuments(res.data);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchDocs();
  }, [employeeId]);

  const handleUpload = async (e) => {
    e.preventDefault();
    if (!file || !name) return alert('File dan nama dokumen wajib diisi!');
    setUploading(true);
    try {
      const res = await employeeAPI.uploadDocument(employeeId, file, name, expiryDate, physicalLocator);
      if (res.success) {
        alert('Dokumen berhasil diunggah!');
        setName('');
        setExpiryDate('');
        setPhysicalLocator('');
        setFile(null);
        const fileInput = document.getElementById('doc-file-input');
        if (fileInput) fileInput.value = '';
        fetchDocs();
      }
    } catch (err) {
      alert(`Gagal mengunggah: ${err.message}`);
    } finally {
      setUploading(false);
    }
  };

  const handleDelete = async (docId) => {
    if (!window.confirm('Apakah Anda yakin ingin menghapus dokumen ini?')) return;
    try {
      const res = await employeeAPI.deleteDocument(docId);
      if (res.success) {
        alert('Dokumen berhasil dihapus.');
        fetchDocs();
      }
    } catch (err) {
      alert(`Gagal menghapus: ${err.message}`);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-card p-6 rounded-2xl border border-border shadow-sm space-y-4">
        <h4 className="font-bold text-foreground text-sm uppercase tracking-wider flex items-center gap-2">
          <Upload className="w-4 h-4 text-blue-600" /> {t('employeeDocs.uploadTitle', 'Unggah Dokumen Baru')}
        </h4>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div className="space-y-1.5">
            <label className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider block ml-1">{t('employeeDocs.docName', 'Nama Dokumen')}</label>
            <input 
              type="text" 
              placeholder={t('employeeDocs.docNamePlaceholder', 'Contoh: KTP, KK, Kontrak PKWT')} 
              value={name} 
              onChange={e => setName(e.target.value)} 
              className="w-full bg-secondary border border-border rounded-xl px-4 py-2.5 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400"
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider block ml-1">{t('employeeDocs.physicalLocation', 'Lokasi Rak/Arsip Fisik (Opsional)')}</label>
            <input 
              type="text" 
              placeholder={t('employeeDocs.physicalLocationPlaceholder', 'Contoh: Rak A, Baris 2, Map 15')} 
              value={physicalLocator} 
              onChange={e => setPhysicalLocator(e.target.value)} 
              className="w-full bg-secondary border border-border rounded-xl px-4 py-2.5 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400"
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider block ml-1">{t('employeeDocs.expiryDate', 'Masa Berlaku Akhir (Opsional)')}</label>
            <input 
              type="date" 
              value={expiryDate} 
              onChange={e => setExpiryDate(e.target.value)} 
              className="w-full bg-secondary border border-border rounded-xl px-4 py-2.5 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400"
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider block ml-1">{t('employeeDocs.chooseFile', 'Pilih File (PDF, Gambar, Word)')}</label>
            <input
              id="doc-file-input"
              type="file"
              accept=".pdf,.png,.jpg,.jpeg,.doc,.docx"
              onChange={e => {
                const f = e.target.files[0];
                if (!f) { setFile(null); return; }
                const ext = '.' + (f.name.split('.').pop() || '').toLowerCase();
                const allowed = ['.pdf', '.png', '.jpg', '.jpeg', '.doc', '.docx'];
                if (!allowed.includes(ext)) {
                  alert('Format tidak didukung. Hanya PDF, Word (.doc/.docx), atau Gambar (JPG/PNG).');
                  e.target.value = ''; setFile(null); return;
                }
                if (f.size > 10 * 1024 * 1024) {
                  alert(`Ukuran file ${(f.size / 1024 / 1024).toFixed(1)} MB melebihi batas maksimal 10 MB.`);
                  e.target.value = ''; setFile(null); return;
                }
                setFile(f);
              }}
              className="w-full bg-secondary border border-border rounded-xl px-4 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400 file:mr-4 file:py-1 file:px-3 file:rounded-md file:border-0 file:text-xs file:font-semibold file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100"
            />
            <p className="text-[10px] text-foreground/50 mt-1 ml-1">{t('employeeDocs.fileHint', 'Maks. 10 MB · PDF, Word (.doc/.docx), Gambar (JPG/PNG)')}</p>
          </div>
        </div>
        <div className="flex justify-end">
          <button 
            type="button" 
            onClick={handleUpload}
            disabled={uploading || !file || !name}
            className="bg-blue-600 hover:bg-blue-700 text-white px-5 py-2.5 rounded-xl font-bold text-xs uppercase tracking-wider flex items-center gap-2 shadow-sm transition-all disabled:opacity-50"
          >
            {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
            {t('employeeDocs.uploadBtn', 'Unggah Berkas')}
          </button>
        </div>
      </div>

      <div className="bg-card p-6 rounded-2xl border border-border shadow-sm space-y-4">
        <h4 className="font-bold text-foreground text-sm uppercase tracking-wider flex items-center gap-2">
          <FileText className="w-4 h-4 text-blue-600" /> {t('employeeDocs.archiveTitle', 'Arsip Dokumen Karyawan')}
        </h4>
        {isLoading ? (
          <div className="flex justify-center py-8"><Loader2 className="w-8 h-8 animate-spin text-blue-600" /></div>
        ) : documents.length === 0 ? (
          <p className="text-sm text-foreground/50 text-center py-6">{t('employeeDocs.empty', 'Belum ada dokumen yang diunggah.')}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-border text-foreground/70 text-[10px] font-bold uppercase tracking-wider">
                  <th className="py-3 px-4">{t('employeeDocs.docName', 'Nama Dokumen')}</th>
                  <th className="py-3 px-4">{t('employeeDocs.physicalCol', 'Lokasi Fisik Rak')}</th>
                  <th className="py-3 px-4">{t('employeeDocs.uploadDate', 'Tanggal Unggah')}</th>
                  <th className="py-3 px-4">{t('employeeDocs.validity', 'Masa Berlaku')}</th>
                  <th className="py-3 px-4 text-right">{t('common.actions', 'Aksi')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {documents.map(doc => (
                  <tr key={doc.id} className="text-sm text-foreground hover:bg-secondary/50">
                    <td className="py-3 px-4 font-bold text-foreground">
                      <div className="flex items-center gap-2">
                        <FileText className="w-4 h-4 text-foreground/50 shrink-0" />
                        {doc.name}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      {doc.physicalLocator ? (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-amber-50 text-amber-800 border border-amber-100 rounded-lg text-xs font-semibold shadow-sm">
                          <span className="w-1.5 h-1.5 rounded-full bg-amber-500"></span>
                          {doc.physicalLocator}
                        </span>
                      ) : (
                        <span className="text-foreground/50 text-xs italic">{t('employeeDocs.unset', 'Belum ditentukan')}</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-foreground/70">{new Date(doc.createdAt).toLocaleDateString()}</td>
                    <td className="py-3 px-4">
                      {doc.expiryDate ? (
                        <span className={`px-2 py-1 rounded-md text-xs font-semibold ${
                          new Date(doc.expiryDate) < new Date() 
                            ? 'bg-rose-50 text-rose-700 border border-rose-100' 
                            : 'bg-emerald-50 text-emerald-700 border border-emerald-100'
                        }`}>
                          {t('employeeDocs.expiresPrefix', 'Habis')}: {new Date(doc.expiryDate).toLocaleDateString()}
                        </span>
                      ) : (
                        <span className="text-foreground/50 text-xs">{t('employeeDocs.forever', 'Selamanya')}</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right space-x-2">
                      <a 
                        href={getFileUrl(doc.fileUrl)} 
                        target="_blank" 
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 px-3 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-600 rounded-lg text-xs font-bold transition-all"
                      >
                        {t('common.open', 'Buka')}
                      </a>
                      <button 
                        type="button"
                        onClick={() => handleDelete(doc.id)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-600 rounded-lg text-xs font-bold transition-all"
                      >
                        {t('common.delete', 'Hapus')}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

export default EmployeeDocumentsTab;
