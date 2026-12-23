import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { 
  Megaphone, 
  Plus, 
  Search, 
  Filter, 
  MoreVertical, 
  Edit2, 
  Trash2, 
  Calendar,
  User as UserIcon,
  Tag,
  CheckCircle2,
  XCircle,
  Loader2,
  X
} from 'lucide-react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { announcementAPI } from '../../services/api';

const Announcements = () => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [searchTerm, setSearchTerm] = useState('');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  
  const [formData, setFormData] = useState({
    title: '',
    content: '',
    type: 'General',
    author: 'HR Administration',
    isActive: true
  });

  const { data: annData, isLoading } = useQuery({
    queryKey: ['announcements'],
    queryFn: () => announcementAPI.getAll(),
  });

  const createMutation = useMutation({
    mutationFn: (data) => announcementAPI.create(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['announcements'] });
      closeModal();
    }
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, data }) => announcementAPI.update(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['announcements'] });
      closeModal();
    }
  });

  const deleteMutation = useMutation({
    mutationFn: (id) => announcementAPI.remove(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['announcements'] });
    }
  });

  const announcements = annData?.data || [];
  const filteredAnnouncements = announcements.filter(a => 
    a.title.toLowerCase().includes(searchTerm.toLowerCase()) ||
    a.content.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const openModal = (item = null) => {
    if (item) {
      setEditingItem(item);
      setFormData({
        title: item.title,
        content: item.content,
        type: item.type,
        author: item.author,
        isActive: item.isActive
      });
    } else {
      setEditingItem(null);
      setFormData({
        title: '',
        content: '',
        type: 'General',
        author: 'HR Administration',
        isActive: true
      });
    }
    setIsModalOpen(true);
  };

  const closeModal = () => {
    setIsModalOpen(false);
    setEditingItem(null);
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (editingItem) {
      updateMutation.mutate({ id: editingItem.id, data: formData });
    } else {
      createMutation.mutate(formData);
    }
  };

  const getTypeBadge = (type) => {
    switch (type) {
      case 'Urgent': return 'bg-rose-50 text-rose-600 border-rose-200';
      case 'Holiday': return 'bg-amber-50 text-amber-600 border-amber-200';
      default: return 'bg-blue-50 text-blue-600 border-blue-200';
    }
  };

  return (
    <div className="space-y-8 pb-12 animate-in fade-in duration-500">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6 px-1">
        <div className="space-y-1">
          <div className="flex items-center gap-3 text-foreground/70">
            <div className="w-6 h-6 rounded-md bg-card border border-border flex items-center justify-center">
              <Megaphone className="w-3 h-3 text-foreground/50" />
            </div>
            <span className="text-[10px] font-bold uppercase tracking-wider">{t('announcements.subtitle')}</span>
            <div className="w-1 h-1 rounded-full bg-slate-300" />
            <span className="text-[10px] font-bold text-blue-600 uppercase tracking-wider">{t('navigation.announcements')}</span>
          </div>
          <h1 className="text-3xl font-bold text-foreground tracking-tight flex items-center gap-4">
            {t('announcements.title')}
            <div className="px-3 py-1 rounded-lg bg-blue-50 border border-blue-100 text-blue-600 text-[10px] font-bold uppercase tracking-widest flex items-center gap-2">
              <div className="w-2 h-2 rounded-full bg-blue-500 animate-pulse" />
              {t('announcements.liveFeed')}
            </div>
          </h1>
        </div>
        <button 
          onClick={() => openModal()}
          className="bg-blue-600 hover:bg-blue-700 text-white px-6 py-3 rounded-xl text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-2 transition-all shadow-sm active:scale-95 shrink-0"
        >
          <Plus className="w-4 h-4" />
          {t('announcements.postBtn')}
        </button>
      </div>

      {/* Filters & Search */}
      <div className="bg-card p-6 border border-border shadow-sm rounded-3xl">
        <div className="flex flex-col md:flex-row gap-4 items-center justify-between">
          <div className="relative w-full md:w-[400px]">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-foreground/50" />
            <input 
              type="text" 
              placeholder={t('announcements.searchPlaceholder')} 
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full bg-secondary border border-border rounded-xl pl-12 pr-4 py-3 focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500 transition-all font-semibold text-sm text-foreground placeholder:text-foreground/50"
            />
          </div>
        </div>
      </div>

      {/* Announcement List */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {isLoading ? (
          <div className="col-span-2 flex justify-center py-20">
            <Loader2 className="w-10 h-10 animate-spin text-blue-600" />
          </div>
        ) : filteredAnnouncements.length === 0 ? (
          <div className="col-span-2 bg-card border border-border rounded-3xl p-20 text-center space-y-4 shadow-sm">
            <div className="w-16 h-16 bg-secondary border border-border rounded-2xl flex items-center justify-center mx-auto">
              <Megaphone className="w-8 h-8 text-foreground/40" />
            </div>
            <p className="text-xs font-bold text-foreground/70 uppercase tracking-wider">{t('announcements.noAnnouncements')}</p>
          </div>
        ) : filteredAnnouncements.map((item) => (
          <div key={item.id} className="bg-card rounded-3xl border border-border shadow-sm overflow-hidden flex flex-col group hover:border-blue-300 hover:shadow-md transition-all duration-300">
            <div className="p-8 space-y-5 flex-1">
              <div className="flex justify-between items-start">
                <div className={`px-3 py-1.5 rounded-lg text-[9px] font-bold uppercase tracking-wider border ${getTypeBadge(item.type)}`}>
                  {item.type === 'General' ? t('announcements.catGeneral') : item.type === 'Urgent' ? t('announcements.catUrgent') : t('announcements.catHoliday')}
                </div>
                <div className="flex gap-2">
                  <button onClick={() => openModal(item)} className="p-2 text-foreground/50 hover:text-blue-600 transition-colors hover:bg-blue-50 rounded-lg">
                    <Edit2 className="w-4 h-4" />
                  </button>
                  <button 
                    onClick={() => { if(window.confirm('Delete this announcement?')) deleteMutation.mutate(item.id) }}
                    className="p-2 text-foreground/50 hover:text-rose-600 transition-colors hover:bg-rose-50 rounded-lg"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
              
              <div>
                <h3 className="text-lg font-bold text-foreground group-hover:text-blue-600 transition-colors mb-3 leading-tight">
                  {item.title}
                </h3>
                <p className="text-foreground/70 text-sm line-clamp-3 leading-relaxed whitespace-pre-wrap font-medium">
                  {item.content}
                </p>
              </div>
            </div>

            <div className="bg-secondary px-8 py-5 flex items-center justify-between border-t border-border mt-auto">
              <div className="flex items-center gap-4 text-[10px] font-bold text-foreground/70 uppercase tracking-wider">
                <span className="flex items-center gap-1.5">
                  <UserIcon className="w-3.5 h-3.5" />
                  {item.author}
                </span>
                <span className="flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5" />
                  {new Date(item.createdAt).toLocaleDateString()}
                </span>
              </div>
              <div className={`flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider ${item.isActive ? 'text-emerald-600' : 'text-foreground/50'}`}>
                {item.isActive ? <CheckCircle2 className="w-3.5 h-3.5" /> : <XCircle className="w-3.5 h-3.5" />}
                {item.isActive ? t('announcements.active') : t('announcements.draft')}
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Post/Edit Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm animate-in fade-in duration-300" onClick={closeModal}></div>
          <div className="bg-card rounded-3xl w-full max-w-2xl overflow-hidden shadow-2xl relative z-10 animate-in zoom-in-95 duration-300">
            <div className="px-8 py-6 bg-secondary border-b border-border flex justify-between items-center">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 bg-blue-50 rounded-xl flex items-center justify-center border border-blue-100 shadow-sm">
                  <Megaphone className="w-6 h-6 text-blue-600" />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-foreground uppercase tracking-tight">
                    {editingItem ? t('announcementsPage.modal.editTitle', 'Edit Pengumuman') : t('announcementsPage.modal.newTitle', 'Buat Pengumuman Baru')}
                  </h2>
                  <p className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider mt-0.5">{t('announcementsPage.modal.subtitle', 'Siaran Pesan')}</p>
                </div>
              </div>
              <button onClick={closeModal} className="p-2 hover:bg-border rounded-lg transition-colors text-foreground/70">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-8 space-y-6">
              <div className="space-y-6">
                <div>
                  <label className="block text-[10px] font-bold text-foreground/70 uppercase tracking-wider mb-2 ml-1">{t('announcementsPage.modal.titleLabel', 'Judul Pengumuman')}</label>
                  <input 
                    type="text" 
                    required
                    value={formData.title}
                    onChange={(e) => setFormData({...formData, title: e.target.value})}
                    placeholder={t('announcementsPage.modal.titlePlaceholder', 'Misal: Gathering Tahunan Perusahaan 2026')}
                    className="w-full bg-card border border-border rounded-xl px-4 py-3 focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500 transition-all font-semibold text-sm text-foreground placeholder:text-foreground/50 shadow-sm"
                  />
                </div>

                <div className="grid grid-cols-2 gap-5">
                  <div>
                    <label className="block text-[10px] font-bold text-foreground/70 uppercase tracking-wider mb-2 ml-1">{t('announcementsPage.modal.category', 'Kategori')}</label>
                    <div className="relative">
                      <Tag className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-foreground/50" />
                      <select 
                        value={formData.type}
                        onChange={(e) => setFormData({...formData, type: e.target.value})}
                        className="w-full bg-card border border-border rounded-xl pl-11 pr-4 py-3 focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500 appearance-none transition-all font-semibold text-foreground cursor-pointer text-sm shadow-sm"
                      >
                        <option value="General">{t('announcementsPage.modal.catGeneral', 'Berita Umum')}</option>
                        <option value="Urgent">{t('announcementsPage.modal.catUrgent', 'Pemberitahuan Penting')}</option>
                        <option value="Holiday">{t('announcementsPage.modal.catHoliday', 'Pengumuman Libur')}</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold text-foreground/70 uppercase tracking-wider mb-2 ml-1">{t('announcementsPage.modal.postedBy', 'Diposting Oleh')}</label>
                    <div className="relative">
                      <UserIcon className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-foreground/50" />
                      <input 
                        type="text" 
                        value={formData.author}
                        onChange={(e) => setFormData({...formData, author: e.target.value})}
                        className="w-full bg-card border border-border rounded-xl pl-11 pr-4 py-3 focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500 transition-all font-semibold text-foreground text-sm shadow-sm"
                      />
                    </div>
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-foreground/70 uppercase tracking-wider mb-2 ml-1">{t('announcementsPage.modal.contentLabel', 'Isi Pengumuman')}</label>
                  <textarea 
                    required
                    rows={4}
                    value={formData.content}
                    onChange={(e) => setFormData({...formData, content: e.target.value})}
                    placeholder={t('announcementsPage.modal.contentPlaceholder', 'Tulis detail lengkap pengumuman Anda...')}
                    className="w-full bg-card border border-border rounded-xl px-5 py-4 focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500 transition-all font-medium text-foreground resize-none leading-relaxed placeholder:text-foreground/50 text-sm shadow-sm"
                  />
                </div>

                <div className="flex items-center gap-3 bg-secondary p-4 rounded-xl border border-border">
                  <div className="relative flex items-center cursor-pointer">
                    <input 
                      type="checkbox" 
                      id="isActive"
                      checked={formData.isActive}
                      onChange={(e) => setFormData({...formData, isActive: e.target.checked})}
                      className="peer h-4 w-4 cursor-pointer appearance-none rounded-md border border-border bg-card checked:bg-blue-600 checked:border-blue-600 transition-all"
                    />
                    <CheckCircle2 className="absolute h-3 w-3 text-white opacity-0 peer-checked:opacity-100 left-[2px] transition-opacity pointer-events-none" />
                  </div>
                  <label htmlFor="isActive" className="text-xs font-bold text-foreground/80 cursor-pointer select-none">
                    Publish this announcement immediately to all employees
                  </label>
                </div>
              </div>

              <div className="flex gap-4 pt-4 border-t border-border">
                <button 
                  type="button" 
                  onClick={closeModal}
                  className="flex-1 py-3 rounded-xl font-bold bg-secondary text-foreground/70 hover:bg-secondary transition-all text-xs uppercase tracking-wider"
                >
                  Cancel
                </button>
                <button 
                  type="submit" 
                  disabled={createMutation.isPending || updateMutation.isPending}
                  className="flex-[2] py-3 rounded-xl font-bold bg-blue-600 text-white shadow-sm flex items-center justify-center gap-2 hover:bg-blue-700 transition-all disabled:opacity-50 text-xs uppercase tracking-wider"
                >
                  {(createMutation.isPending || updateMutation.isPending) ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <>
                      <Megaphone className="w-4 h-4" />
                      {editingItem ? 'Save Changes' : 'Post Announcement'}
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default Announcements;
