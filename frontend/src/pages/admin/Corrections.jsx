import { useState, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { correctionAPI } from '../../services/api';
import {
  Calendar,
  Clock,
  CheckCircle2,
  XCircle,
  Search,
  Loader2,
  Edit3,
  X,
} from 'lucide-react';

const AdminCorrections = () => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [filterStatus, setFilterStatus] = useState('PENDING');
  const [searchQuery, setSearchQuery] = useState('');
  const [reviewModal, setReviewModal] = useState(null); // { item, action: 'APPROVED' | 'REJECTED', note: '' }

  const { data, isLoading } = useQuery({
    queryKey: ['admin-corrections', filterStatus],
    queryFn: () => correctionAPI.getAll({ status: filterStatus }),
  });

  const reviewMutation = useMutation({
    mutationFn: ({ id, status, note }) => correctionAPI.review(id, { status, reviewNote: note }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-corrections'] });
      setReviewModal(null);
    },
    onError: (err) => alert(err.message || t('corrections.alertFailUpdate')),
  });

  const corrections = useMemo(() => {
    const list = data?.data || [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (item) =>
        (item.employeeName || '').toLowerCase().includes(q) ||
        (item.dept || '').toLowerCase().includes(q) ||
        (item.reason || '').toLowerCase().includes(q)
    );
  }, [data, searchQuery]);

  return (
    <div className="space-y-5 pb-10 animate-in fade-in duration-500">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-border/80">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-foreground/60">
            <span className="text-[10px] font-bold uppercase tracking-widest">{t('corrections.adminOversight')}</span>
            <span className="w-1 h-1 rounded-full bg-border" />
            <span className="text-[10px] font-bold text-primary uppercase tracking-widest">{t('corrections.dataCorrections')}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl lg:text-2xl font-bold text-foreground tracking-tight">
              {t('corrections.title')}
            </h1>
            <span className="px-2 py-0.5 rounded-md bg-primary-soft border border-primary-soft-border text-primary-soft-text text-[10px] font-bold uppercase tracking-wider">
              {t('leave.globalQueue')}
            </span>
          </div>
        </div>
      </div>

      {/* Compact Single-Row Filter Toolbar */}
      <div className="bg-card p-3.5 border border-border shadow-2xs rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex bg-secondary p-1 rounded-xl border border-border self-start">
          {['PENDING', 'APPROVED', 'REJECTED'].map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => setFilterStatus(status)}
              className={`px-4 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                filterStatus === status
                  ? 'bg-card text-primary shadow-2xs border border-border/80'
                  : 'text-foreground/65 hover:text-foreground'
              }`}
            >
              {t('corrections.statusLabels.' + status)}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-foreground/45" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t('common.search')}
            className="w-full bg-secondary/70 border border-border rounded-xl pl-9 pr-8 py-2 text-xs text-foreground placeholder:text-foreground/45 focus:outline-none focus:ring-1 focus:ring-primary"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-foreground/45 hover:text-foreground cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Queue List */}
      <div className="grid grid-cols-1 gap-3.5">
        {isLoading ? (
          <div className="flex justify-center py-20">
            <Loader2 className="w-8 h-8 animate-spin text-primary" />
          </div>
        ) : corrections.length === 0 ? (
          <div className="bg-card border border-border rounded-2xl p-16 text-center flex flex-col items-center gap-3 shadow-2xs">
            <div className="w-12 h-12 rounded-2xl bg-secondary border border-border flex items-center justify-center">
              <Edit3 className="w-6 h-6 text-foreground/40" />
            </div>
            <p className="text-xs font-bold text-foreground/65 uppercase tracking-wider">{t('corrections.noRequests')}</p>
          </div>
        ) : (
          corrections.map((item) => (
            <div
              key={item.id}
              className="bg-card border border-border rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:border-primary/40 transition-all shadow-2xs"
            >
              <div className="flex gap-4 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-primary-soft border border-primary-soft-border flex items-center justify-center shrink-0">
                  <span className="font-bold text-sm text-primary">{item.employeeName?.[0] || '?'}</span>
                </div>
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h4 className="font-bold text-foreground text-sm">{item.employeeName}</h4>
                    {item.dept && (
                      <span className="text-[10px] bg-secondary border border-border text-foreground/70 px-2 py-0.5 rounded-md font-semibold">
                        {item.dept}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-xs text-foreground/65 font-semibold">
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="w-3.5 h-3.5" /> {item.date}
                    </span>
                    <span className="inline-flex items-center gap-1 font-bold text-primary">
                      <Clock className="w-3.5 h-3.5" /> {item.type}: {item.time}
                    </span>
                  </div>
                  {item.reason && (
                    <p className="text-xs text-foreground/80 bg-secondary/70 px-3.5 py-2.5 rounded-xl border border-border italic leading-relaxed">
                      "{item.reason}"
                    </p>
                  )}
                </div>
              </div>

              {filterStatus === 'PENDING' ? (
                <div className="flex items-center gap-2 shrink-0 pt-3 lg:pt-0 border-t lg:border-t-0 border-border">
                  <button
                    type="button"
                    onClick={() => setReviewModal({ item, action: 'REJECTED', note: '' })}
                    disabled={reviewMutation.isPending}
                    className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-rose-600 font-semibold text-xs bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-xl transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    {t('corrections.rejectBtn')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setReviewModal({ item, action: 'APPROVED', note: '' })}
                    disabled={reviewMutation.isPending}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-white font-bold text-xs bg-emerald-600 hover:bg-emerald-700 rounded-xl transition-colors disabled:opacity-50 shadow-2xs cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {t('corrections.approveBtn')}
                  </button>
                </div>
              ) : (
                <div
                  className={`px-3 py-1.5 rounded-lg text-[11px] font-bold uppercase tracking-wider border self-start lg:self-center shrink-0 ${
                    item.status === 'APPROVED'
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : 'bg-rose-50 text-rose-700 border-rose-200'
                  }`}
                >
                  {t('corrections.statusLabels.' + item.status)}
                </div>
              )}
            </div>
          ))
        )}
      </div>

      {/* Standardized Review Modal (Cancel Left, Confirm Right) */}
      {reviewModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-xs p-4">
          <div className="bg-card border border-border rounded-2xl shadow-2xl w-full max-w-md p-6 space-y-4 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-foreground">
                {reviewModal.action === 'APPROVED' ? t('corrections.approveBtn') : t('corrections.rejectBtn')}
              </h3>
              <button
                type="button"
                onClick={() => setReviewModal(null)}
                className="w-7 h-7 rounded-lg flex items-center justify-center text-foreground/50 hover:text-foreground hover:bg-secondary cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="text-xs text-foreground/75 bg-secondary/70 p-3 rounded-xl border border-border space-y-0.5">
              <p className="font-bold text-foreground">{reviewModal.item.employeeName}</p>
              <p>{reviewModal.item.date} · {reviewModal.item.type}: {reviewModal.item.time}</p>
            </div>
            <div className="space-y-1.5">
              <label className="text-[11px] font-semibold text-foreground/70">{t('corrections.promptReviewNote')}</label>
              <textarea
                rows={3}
                value={reviewModal.note}
                onChange={(e) => setReviewModal((prev) => ({ ...prev, note: e.target.value }))}
                placeholder={t('corrections.promptReviewNote')}
                className="w-full bg-secondary/70 border border-border rounded-xl p-3 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary resize-none"
              />
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setReviewModal(null)}
                className="px-4 py-2 rounded-xl bg-secondary hover:bg-secondary/80 border border-border text-xs font-semibold text-foreground cursor-pointer"
              >
                {t('common.cancel', 'Batal')}
              </button>
              <button
                type="button"
                disabled={reviewMutation.isPending}
                onClick={() =>
                  reviewMutation.mutate({
                    id: reviewModal.item.id,
                    status: reviewModal.action,
                    note: reviewModal.note,
                  })
                }
                className={`px-4 py-2 rounded-xl text-xs font-bold text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${
                  reviewModal.action === 'APPROVED'
                    ? 'bg-emerald-600 hover:bg-emerald-700'
                    : 'bg-rose-600 hover:bg-rose-700'
                }`}
              >
                {reviewMutation.isPending && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {reviewModal.action === 'APPROVED' ? t('corrections.approveBtn') : t('corrections.rejectBtn')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminCorrections;
