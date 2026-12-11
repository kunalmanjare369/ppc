"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const items: [string, string][] = [
  ["/", "Dashboard"],
  ["/plans", "Plans (S&OP)"],
  ["/today", "Today's plan & shortage"],
  ["/daily", "Daily production"],
  ["/masters/products", "Products & BOM"],
  ["/masters/parts", "Child parts"],
  ["/masters/lines", "Assembly lines"],
  ["/import", "Import Excel"],
  ["/guide", "How it works"],
];

export function Nav() {
  const path = usePathname();
  return (
    <nav className="flex flex-col gap-0.5">
      {items.map(([href, label]) => {
        const active = href === "/" ? path === "/" : path.startsWith(href);
        return (
          <Link key={href} href={href} className={`rounded-md px-3 py-1.5 text-sm ${active ? "bg-indigo-50 font-medium text-indigo-700" : "text-slate-600 hover:bg-slate-100"}`}>
            {label}
          </Link>
        );
      })}
    </nav>
  );
}

export function Tabs({ base, tabs }: { base: string; tabs: [string, string][] }) {
  const path = usePathname();
  return (
    <div className="flex gap-1 border-b border-slate-200">
      {tabs.map(([seg, label]) => {
        const href = base + seg;
        const active = seg ? path.startsWith(href) : path === base;
        return (
          <Link key={seg} href={href} className={`-mb-px border-b-2 px-3 py-2 text-sm ${active ? "border-indigo-600 font-medium text-indigo-700" : "border-transparent text-slate-600 hover:text-slate-900"}`}>
            {label}
          </Link>
        );
      })}
    </div>
  );
}
