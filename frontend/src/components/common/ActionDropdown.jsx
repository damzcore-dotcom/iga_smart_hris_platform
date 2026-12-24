import { useState, useRef, useEffect } from 'react';
import { ChevronDown, MoreVertical } from 'lucide-react';

/**
 * Reusable dropdown menu for secondary, export/import, or row overflow actions.
 * Keeps destructive actions safely separated below a divider.
 */
export function ActionDropdown({
  label,
  icon: TriggerIcon,
  items = [],
  variant = 'secondary', // 'secondary' | 'icon' | 'ghost'
  align = 'right', // 'right' | 'left'
  size = 'md', // 'sm' | 'md'
  title,
  className = '',
  menuWidth = 'w-52',
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);

  const visibleItems = items.filter((item) => item && !item.hidden);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    const handleEsc = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [open]);

  if (visibleItems.length === 0) return null;

  const triggerClasses = (() => {
    if (variant === 'icon') {
      return size === 'sm'
        ? 'w-7 h-7 rounded-lg border border-transparent hover:border-border hover:bg-secondary text-foreground/65 hover:text-foreground inline-flex items-center justify-center transition-colors cursor-pointer'
        : 'w-8 h-8 rounded-xl border border-border bg-card hover:bg-secondary text-foreground/70 hover:text-foreground inline-flex items-center justify-center transition-colors cursor-pointer';
    }
    if (variant === 'ghost') {
      return 'inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-foreground/75 hover:text-foreground hover:bg-secondary transition-colors cursor-pointer';
    }
    return size === 'sm'
      ? 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-border bg-card hover:bg-secondary text-foreground text-xs font-semibold transition-colors cursor-pointer shadow-2xs'
      : 'inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-border bg-card hover:bg-secondary text-foreground text-xs font-semibold transition-colors cursor-pointer shadow-2xs';
  })();

  return (
    <div ref={rootRef} className={`relative inline-block text-left ${className}`}>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        title={title || label}
        aria-expanded={open}
        className={triggerClasses}
      >
        {variant === 'icon' ? (
          TriggerIcon ? <TriggerIcon className="w-4 h-4" /> : <MoreVertical className="w-4 h-4" />
        ) : (
          <>
            {TriggerIcon && <TriggerIcon className="w-3.5 h-3.5 text-foreground/65 shrink-0" />}
            <span>{label}</span>
            <ChevronDown className={`w-3.5 h-3.5 text-foreground/50 transition-transform ${open ? 'rotate-180' : ''}`} />
          </>
        )}
      </button>

      {open && (
        <div
          onClick={(e) => e.stopPropagation()}
          className={`absolute ${align === 'left' ? 'left-0 origin-top-left' : 'right-0 origin-top-right'} mt-1.5 ${menuWidth} bg-card border border-border rounded-xl shadow-xl z-50 py-1.5 animate-in fade-in zoom-in-95 duration-150`}
        >
          {visibleItems.map((item, idx) => {
            if (item.divider) {
              return <div key={`div-${idx}`} className="my-1 border-t border-border" />;
            }
            const ItemIcon = item.icon;
            return (
              <button
                key={item.key || item.label || idx}
                type="button"
                disabled={item.disabled}
                onClick={(e) => {
                  e.stopPropagation();
                  setOpen(false);
                  if (!item.disabled && item.onClick) item.onClick(e);
                }}
                className={`w-full flex items-center gap-2.5 px-3 py-2 text-left text-xs font-medium transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                  item.danger
                    ? 'text-rose-600 dark:text-rose-400 hover:bg-rose-500/10'
                    : 'text-foreground/85 hover:text-foreground hover:bg-secondary'
                }`}
              >
                {ItemIcon && (
                  <ItemIcon
                    className={`w-3.5 h-3.5 shrink-0 ${
                      item.danger ? 'text-rose-500' : item.iconClassName || 'text-foreground/55'
                    }`}
                  />
                )}
                <span className="flex-1 truncate">{item.label}</span>
                {item.badge !== undefined && item.badge !== null && (
                  <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-secondary text-foreground/70">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default ActionDropdown;
