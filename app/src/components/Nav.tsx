"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

// ponytail: inline stroke icons (9 paths) instead of an icon library
const ICON: Record<string, string> = {
  dash: "M3 3h7v7H3z M14 3h7v7h-7z M14 14h7v7h-7z M3 14h7v7H3z",
  today: "M9 3h6v3H9z M6 4.5H5V21h14V4.5h-1 M9 14l2 2 4-4.5",
  plans: "M3 5h18v16H3z M3 10h18 M8 3v4 M16 3v4",
  daily: "M4 20V11 M10 20V5 M16 20v-6 M21 20H3",
  products: "M3 7.5l9-4.5 9 4.5-9 4.5z M3 7.5v9l9 4.5 9-4.5v-9 M12 12v9",
  parts: "M12 3l9 5-9 5-9-5z M3 13l9 5 9-5",
  lines: "M3 21V10l6 4v-4l6 4V5h6v16z M7 18h2 M13 18h2",
  import: "M12 15V3 M7 8l5-5 5 5 M4 21h16",
  production: "M3 21V10l6 4v-4l6 4V5h6v16z M7 18h2 M13 18h2",
  sales: "M3 17l6-6 4 4 8-8 M15 7h6v6",
  rupee: "M6 4h12 M6 9h12 M9 4c4 0 6 2 6 5s-2.5 5-6 5H7l8 7",
  gauge: "M12 14l4-4 M3.5 19a9.5 9.5 0 1 1 17 0z",
  alert: "M12 3l10 18H2z M12 10v4 M12 17h.01",
  people: "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M2 21v-1a6 6 0 0 1 12 0v1 M16 3.5a4 4 0 0 1 0 7 M22 21v-1a6 6 0 0 0-4-5.6",
  demand: "M9 4h6v3H9z M6 5.5H5V21h14V5.5h-1 M8.5 11h7 M8.5 14.5h7 M8.5 18h4",
  mail: "M3 5h18v14H3z M3 6l9 7 9-7",
  company: "M4 21V5l6-2v18 M10 8h10v13 M14 12h2 M14 16h2 M6 9h1 M6 13h1 M6 17h1 M3 21h18",
  regular: "M4 7l8-4 8 4v10l-8 4-8-4z M4 7l8 4 8-4 M12 11v10",
  rnd: "M9 3h6 M10 3v6l-5 9a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-9V3 M7.5 15h9",
  stock: "M3 9l9-5 9 5v11H3z M7 20v-7h10v7 M7 16h10",
  guide: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M9.6 9.2a2.5 2.5 0 1 1 3.4 2.3c-.7.3-1 .9-1 1.6 M12 17h.01",
};
export function Icon({ name, className = "h-[18px] w-[18px]" }: { name: string; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <path d={ICON[name]} />
    </svg>
  );
}

const SECTIONS: [string, [string, string, string][]][] = [
  ["Planning", [["/", "Dashboard", "dash"], ["/requirements", "Customer requirements", "demand"], ["/requirements/upload", "Upload schedule", "mail"], ["/regular", "Regular parts", "regular"], ["/rnd", "R&D new parts", "rnd"], ["/today", "Today's plan", "today"], ["/plans", "Plans (S&OP)", "plans"], ["/daily", "Daily production", "daily"], ["/production-plan", "Production planning", "plans"], ["/capacity", "Capacity & manpower", "gauge"], ["/fg-stock/monthly", "Monthly FG stock", "stock"], ["/fg-stock", "Daily FG stock", "stock"]]],
  ["Masters", [["/customers", "Customers & locations", "people"], ["/masters/companies", "Parts by company", "company"], ["/masters/products", "Products & BOM", "products"], ["/masters/parts", "Child parts", "parts"], ["/masters/lines", "Assembly lines", "lines"]]],
  ["Tools", [["/import", "Import Excel", "import"], ["/guide", "How it works", "guide"]]],
];
const HREFS = SECTIONS.flatMap(([, items]) => items.map(([h]) => h));
// the longest matching link wins, so /requirements/upload does not also light up /requirements
const isActive = (path: string, href: string) => href === HREFS.filter((h) => (h === "/" ? path === "/" : path === h || path.startsWith(h + "/"))).sort((a, b) => b.length - a.length)[0];

export function Nav() {
  const path = usePathname();
  return (
    <nav className="space-y-5">
      {SECTIONS.map(([title, items]) => (
        <div key={title}>
          <div className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-white/40">{title}</div>
          <div className="flex flex-col gap-0.5">
            {items.map(([href, label, icon]) => {
              const on = isActive(path, href);
              return (
                <Link
                  key={href}
                  href={href}
                  className={`flex items-center gap-3 rounded-xl px-3 py-2 text-sm transition ${on ? "bg-white/12 font-medium text-white shadow-[inset_0_0_0_1px_rgba(255,255,255,0.06)]" : "text-white/65 hover:bg-white/6 hover:text-white"}`}
                >
                  <span className={on ? "text-brand-300" : ""}><Icon name={icon} /></span>
                  {label}
                </Link>
              );
            })}
          </div>
        </div>
      ))}
    </nav>
  );
}

/** Phone / narrow screens: one scrollable row instead of the sidebar. */
export function MobileNav() {
  const path = usePathname();
  return (
    <nav className="flex gap-1 overflow-x-auto pb-1">
      {SECTIONS.flatMap(([, items]) => items).map(([href, label, icon]) => (
        <Link key={href} href={href} className={`flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs ${isActive(path, href) ? "bg-white/15 text-white" : "text-white/70"}`}>
          <Icon name={icon} className="h-4 w-4" />
          {label}
        </Link>
      ))}
    </nav>
  );
}

export function Tabs({ base, tabs }: { base: string; tabs: [string, string][] }) {
  const path = usePathname();
  return (
    <div className="overflow-x-auto">
      <div className="inline-flex gap-1 rounded-2xl border border-slate-200/70 bg-white p-1 shadow-sm">
        {tabs.map(([seg, label]) => {
          const href = base + seg;
          const active = seg ? path.startsWith(href) : path === base;
          return (
            <Link key={seg} href={href} className={`whitespace-nowrap rounded-xl px-3.5 py-1.5 text-sm transition ${active ? "bg-brand-800 font-medium text-white shadow-sm" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"}`}>
              {label}
            </Link>
          );
        })}
      </div>
    </div>
  );
}
