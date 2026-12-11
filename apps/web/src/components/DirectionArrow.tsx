export function DirectionArrow({ external = false, rtl = false }: { external?: boolean; rtl?: boolean }) {
  return <svg className="direction-arrow" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><g transform={rtl ? "translate(24 0) scale(-1 1)" : undefined}><path d={external ? "M5 19 19 5M8 5h11v11" : "M4 12h15m-6-6 6 6-6 6"}/></g></svg>;
}
