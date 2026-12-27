import { useProductTabs } from "./product-navigation";
import { useNavigate } from "react-router-dom";



export function ProductTabs({ active }: { active: string }) {
  const navigate = useNavigate();
  const tabs = useProductTabs(); // Umrah only when switched on (D39)
  return <nav data-product-search-navigation aria-label="Product navigation"><div role="group" aria-label="Travelian products" className={`grid ${tabs.length === 4 ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-3"} overflow-x-auto rounded-t-xl border-b border-border bg-muted/40`}>
    {tabs.map(tab => (
      <button key={tab.id} type="button" aria-label={tab.label} aria-pressed={active === tab.id} aria-current={active === tab.id ? "page" : undefined} onClick={() => tab.id !== active && navigate(tab.href)} className={`flex min-h-12 min-w-0  flex-1 shrink-0 items-center justify-center gap-1 sm:gap-2 whitespace-nowrap border-b-2 px-0.5 sm:px-4 text-xs sm:text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary ${active === tab.id ? "border-primary bg-primary/5 text-primary" : "border-transparent text-muted-foreground hover:bg-card/60 hover:text-primary"}`}>
        <tab.icon className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" aria-hidden="true" />{tab.label}
      </button>
    ))}
  </div></nav>;
}
