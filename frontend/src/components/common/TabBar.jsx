/**
 * Unified scrollable TabBar ('underline' | 'segmented') that never overflows horizontally on laptop/mobile screens.
 */
export function TabBar({
  tabs = [],
  activeTab,
  onChange,
  variant = 'underline', // 'underline' | 'segmented'
  className = '',
}) {
  if (variant === 'segmented') {
    return (
      <div className={`inline-flex max-w-full items-center gap-1 p-1 rounded-xl bg-secondary border border-border overflow-x-auto no-scrollbar ${className}`}>
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onChange(tab.id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-all cursor-pointer shrink-0 ${
                isActive
                  ? 'bg-card text-foreground shadow-xs border border-border/80'
                  : 'text-foreground/65 hover:text-foreground'
              }`}
            >
              {Icon && <Icon className={`w-3.5 h-3.5 shrink-0 ${isActive ? 'text-primary' : 'text-foreground/50'}`} />}
              <span>{tab.label}</span>
              {tab.badge !== undefined && tab.badge !== null && (
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                    isActive ? 'bg-primary-soft text-primary-soft-text' : 'bg-card/80 text-foreground/60'
                  }`}
                >
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div className={`flex items-center gap-1 border-b border-border overflow-x-auto no-scrollbar ${className}`}>
      {tabs.map((tab) => {
        const Icon = tab.icon;
        const isActive = activeTab === tab.id;
        return (
          <button
            key={tab.id}
            type="button"
            onClick={() => onChange(tab.id)}
            className={`relative inline-flex items-center gap-2 px-3.5 py-2.5 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer shrink-0 border-b-2 -mb-px ${
              isActive
                ? 'border-primary text-primary'
                : 'border-transparent text-foreground/60 hover:text-foreground hover:border-border'
            }`}
          >
            {Icon && <Icon className={`w-3.5 h-3.5 shrink-0 ${isActive ? 'text-primary' : 'text-foreground/45'}`} />}
            <span>{tab.label}</span>
            {tab.badge !== undefined && tab.badge !== null && (
              <span
                className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                  isActive ? 'bg-primary-soft text-primary-soft-text' : 'bg-secondary text-foreground/60'
                }`}
              >
                {tab.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export default TabBar;
