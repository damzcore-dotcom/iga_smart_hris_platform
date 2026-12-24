/**
 * Responsive sticky save/action bar placed inside <main> flow.
 * Automatically aligns with Editorial, Classic, collapsed sidebar, and mobile widths
 * without hardcoded fixed left offsets (e.g. lg:left-64).
 */
export function StickyActionBar({ children, className = '' }) {
  return (
    <div
      className={`sticky bottom-0 z-30 mt-4 -mx-4 lg:-mx-6 px-4 lg:px-6 py-3 bg-card/95 backdrop-blur-md border-t border-border shadow-[0_-8px_24px_-10px_rgba(0,0,0,0.14)] print:hidden ${className}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        {children}
      </div>
    </div>
  );
}

export default StickyActionBar;
