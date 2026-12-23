import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { correctionAPI } from '../../services/api';
import { 
  Calendar, 
  Clock, 
  CheckCircle2, 
  XCircle, 
  Filter,
  Search,
  MessageSquare,
  Loader2,
  Edit3
} from 'lucide-react';

const AdminCorrections = () => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [filterStatus, setFilterStatus] = useState('PENDING');

  const { data, isLoading } = useQuery({
    queryKey: ['admin-corrections', filterStatus],
    queryFn: () => correctionAPI.getAll({ status: filterStatus }),
  });

  const reviewMutation = useMutation({
    mutationFn: ({ id, status, note }) => correctionAPI.review(id, { status, reviewNote: note }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-corrections'] });
      alert(t('corrections.alertSuccessUpdate'));
    },
    onError: (err) => alert(err.message || t('corrections.alertFailUpdate')),
  });

  const corrections = data?.data || [];

  return (
    <div className="space-y-8 pb-12 animate-in fade-in duration-500">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6 px-1">
        <div className="space-y-1">
          <div className="flex items-center gap-3 text-foreground/70">
            <div className="w-6 h-6 rounded-md bg-card border border-border flex items-center justify-center">
              <Edit3 className="w-3 h-3 text-foreground/50" />
            </div>
            <span className="text-[10px] font-bold uppercase tracking-wider">{t('corrections.adminOversight')}</span>
            <div className="w-1 h-1 rounded-full bg-slate-300" />
            <span className="text-[10px] font-bold text-blue-600 uppercase tracking-wider">{t('corrections.dataCorrections')}</span>
          </div>
          <h1 className="text-3xl font-bold text-foreground tracking-tight flex items-center gap-4">
            {t('corrections.title')}
            <div className="px-3 py-1 rounded-lg bg-blue-50 border border-blue-100 text-blue-600 text-[10px] font-bold uppercase tracking-widest flex items-center gap-2">
              <div className="w-2 h-2 rounded-full bg-blue-500 animate-pulse" />
              {t('leave.globalQueue')}
            </div>
          </h1>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-card p-6 border border-border shadow-sm rounded-3xl">
        <div className="flex flex-wrap items-center justify-between gap-6">
          <div className="space-y-3">
            <label className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider ml-1">{t('corrections.statusFilter')}</label>
            <div className="flex bg-secondary p-1.5 rounded-2xl border border-border">
              {['PENDING', 'APPROVED', 'REJECTED'].map((status) => (
                <button
                  key={status}
                  onClick={() => setFilterStatus(status)}
                  className={`px-6 py-2.5 rounded-xl text-xs font-bold transition-all uppercase tracking-wider ${
                    filterStatus === status 
                      ? 'bg-card text-blue-600 shadow-sm border border-border scale-105 relative z-10' 
                      : 'text-foreground/70 hover:text-foreground'
                  }`}
                >
                  {t('corrections.statusLabels.' + status)}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5">
        {isLoading ? (
          <div className="flex justify-center py-20">
            <Loader2 className="w-10 h-10 animate-spin text-blue-600" />
          </div>
        ) : corrections.length === 0 ? (
          <div className="bg-card border border-border rounded-3xl p-20 text-center flex flex-col items-center gap-4 shadow-sm">
            <div className="w-16 h-16 rounded-2xl bg-secondary border border-border flex items-center justify-center">
              <Edit3 className="w-8 h-8 text-foreground/40" />
            </div>
            <p className="text-xs font-bold text-foreground/70 uppercase tracking-wider">{t('corrections.noRequests')}</p>
          </div>
        ) : corrections.map((item) => (
          <div key={item.id} className="bg-card border border-border rounded-3xl p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6 hover:border-blue-300 hover:shadow-sm transition-all shadow-sm group">
            <div className="flex gap-5">
              <div className="w-12 h-12 rounded-xl bg-blue-50 border border-blue-100 flex items-center justify-center shrink-0">
                <span className="font-bold text-blue-600">{item.employeeName[0]}</span>
              </div>
              <div className="space-y-2">
                <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                  <h4 className="font-bold text-foreground text-base">{item.employeeName}</h4>
                  <span className="text-[9px] bg-secondary border border-border text-foreground/70 px-2.5 py-1 rounded-md font-bold uppercase tracking-wider w-fit">{item.dept}</span>
                </div>
                <div className="flex items-center gap-4 text-xs text-foreground/70 font-semibold uppercase tracking-wider">
                  <span className="flex items-center gap-1.5"><Calendar className="w-3.5 h-3.5" /> {item.date}</span>
                  <span className="flex items-center gap-1.5 font-bold text-blue-600"><Clock className="w-3.5 h-3.5" /> {item.type}: {item.time}</span>
                </div>
                <p className="text-sm text-foreground/80 mt-2 bg-secondary p-4 rounded-2xl border border-border italic leading-relaxed">
                  "{item.reason}"
                </p>
              </div>
            </div>

            {filterStatus === 'PENDING' && (
              <div className="flex gap-3 shrink-0 pt-4 lg:pt-0 border-t lg:border-t-0 border-border mt-4 lg:mt-0">
                <button 
                  onClick={() => {
                    const note = prompt(t('corrections.promptReviewNote'));
                    if (note === null) return;
                    reviewMutation.mutate({ id: item.id, status: 'REJECTED', note });
                  }}
                  disabled={reviewMutation.isPending}
                  className="flex items-center justify-center gap-2 px-5 py-3 text-rose-600 font-bold text-xs uppercase tracking-wider bg-rose-50 hover:bg-rose-100 rounded-xl transition-colors disabled:opacity-50"
                >
                  <XCircle className="w-4 h-4" />
                  {t('corrections.rejectBtn')}
                </button>
                <button 
                  onClick={() => {
                    const note = prompt(t('corrections.promptReviewNote'));
                    if (note === null) return;
                    reviewMutation.mutate({ id: item.id, status: 'APPROVED', note });
                  }}
                  disabled={reviewMutation.isPending}
                  className="flex items-center justify-center gap-2 px-5 py-3 text-white font-bold text-xs uppercase tracking-wider bg-blue-600 hover:bg-blue-700 rounded-xl transition-colors disabled:opacity-50 shadow-sm"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {t('corrections.approveBtn')}
                </button>
              </div>
            )}

            {filterStatus !== 'PENDING' && (
              <div className={`px-4 py-2 rounded-xl text-xs font-bold uppercase tracking-wider border ${
                item.status === 'APPROVED' ? 'bg-emerald-50 text-emerald-600 border-emerald-100' : 'bg-rose-50 text-rose-600 border-rose-100'
              }`}>
                {t('corrections.statusLabels.' + item.status)}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};

export default AdminCorrections;
