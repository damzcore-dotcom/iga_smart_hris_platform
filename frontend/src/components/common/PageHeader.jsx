import { ChevronLeft } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

/**
 * Standardized PageHeader across Admin, Director, and Manager portals.
 * Keeps title hierarchy crisp and right-aligned actions neatly grouped.
 */
export function PageHeader({
  eyebrow,
  badge,
  title,
  subtitle,
  icon: Icon,
  backTo,
  backLabel,
  onBack,
  actions,
  className = '',
}) {
  const navigate = useNavigate();

  const handleBack = () => {
    if (onBack) onBack();
    else if (backTo) navigate(backTo);
  };

  return (
    <div className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 pb-4 border-b border-border/80 ${className}`}>
      <div className="min-w-0 space-y-1">
        {(backTo || onBack) && (
          <button
            type="button"
            onClick={handleBack}
            className="inline-flex items-center gap-1 text-xs font-semibold text-foreground/60 hover:text-primary transition-colors mb-1 cursor-pointer"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            <span>{backLabel || 'Kembali'}</span>
          </button>
        )}
        {(eyebrow || badge) && (
          <div className="flex flex-wrap items-center gap-2">
            {eyebrow && (
              <span className="text-[10.5px] font-bold uppercase tracking-widest text-foreground/50">
                {eyebrow}
              </span>
            )}
            {badge}
          </div>
        )}
        <div className="flex items-center gap-2.5 min-w-0">
          {Icon && (
            <div className="w-9 h-9 rounded-xl bg-primary-soft text-primary border border-primary-soft-border flex items-center justify-center shrink-0">
              <Icon className="w-4.5 h-4.5" />
            </div>
          )}
          <div className="min-w-0">
            <h1 className="text-xl lg:text-2xl font-bold text-foreground tracking-tight leading-tight truncate">
              {title}
            </h1>
            {subtitle && (
              <p className="text-xs text-foreground/60 mt-0.5 leading-relaxed">
                {subtitle}
              </p>
            )}
          </div>
        </div>
      </div>

      {actions && (
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {actions}
        </div>
      )}
    </div>
  );
}

export default PageHeader;
