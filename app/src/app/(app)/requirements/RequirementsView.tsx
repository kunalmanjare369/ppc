"use client";
import { Fragment, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { deleteRows, saveRows } from "@/app/actions";
import { applyToPlan } from "./actions";
import { linkByCode } from "../rnd/actions";
import { latestDemand, locationName, partKey } from "@/lib/demand";
import { ymOf, ymIso, ymLabel } from "@/lib/mail-schedule";
import type { DemandData } from "@/lib/data";
import { fmt } from "@/lib/format";

type PlanLite = { id: string; name: string; start_month: string; n: number };

function Kpi({ label, value, tone, sub }: { label: string; value: string | number; tone: string; sub?: string }) {
  return (
    <div className="card p-4">
      <div className="text-xs font-medium text-slate-500">{label}</div>
      <div className={`mt-1 text-2xl font-bold tabular-nums ${tone}`}>{value}</div>
      {sub && <div className="mt-0.5 text-xs text-slate-400">{sub}</div>}
    </div>
  );
}

/** Type part of our code or name, pick from the list, press Link. */
export type ChildRow = { code: string; name: string; qty: string; unit: string; make: string };
export type NewPart = { name: string; description: string; mfr_part_no: string; supplier: string; added_on: string; children: { code: string; name: string; qty: number; unit: string; make: string }[] };
export type PartLite = { code: string; name: string; supplier: string | null; uom: string };
const blankChild = (): ChildRow => ({ code: "", name: "", qty: "1", unit: "Nos", make: "" });

/**
 * Pick our part from the list, or type its code. A code not in the system (e.g. R&D just mailed it) opens a form:
 * R&D's description, name, manufacturer part no., supplier, date, and its child parts (BOM), as many rows as needed.
 */
export function LinkPicker({ products, onLink, disabled, desc = "", parts = [] }: { products: DemandData["products"]; onLink: (code: string, extra?: NewPart) => void; disabled?: boolean; desc?: string; parts?: PartLite[] }) {
  const [v, setV] = useState("");
  const [d, setD] = useState<Omit<NewPart, "children"> | null>(null);
  const [kids, setKids] = useState<ChildRow[]>([blankChild()]);
  const [open, setOpen] = useState(false);
  const t = v.trim();
  const hit = products.find((p) => `${p.code} · ${p.name}` === v || p.code.toUpperCase() === t.toUpperCase());
  const code = hit ? hit.code : t.split(" · ")[0].trim();
  const isNew = !!t && !hit;
  const form = d ?? { name: desc, description: desc, mfr_part_no: "", supplier: "", added_on: new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }) };
  const known = new Map(parts.map((p) => [p.code.toUpperCase(), p]));
  const filled = kids.filter((k) => k.code.trim());
  const reset = () => { setV(""); setD(null); setKids([blankChild()]); setOpen(false); };
  const go = () => {
    if (!code || (isNew && !form.name.trim())) return;
    onLink(code, isNew ? { ...form, children: filled.map((k) => ({ code: k.code.trim(), name: k.name.trim(), qty: Number(k.qty) || 0, unit: k.unit.trim() || "Nos", make: k.make.trim() })) } : undefined);
    reset();
  };
  // typing a known child code fills name, supplier and unit
  const setKid = (i: number, k: Partial<ChildRow>) =>
    setKids(kids.map((x, j) => {
      if (j !== i) return x;
      const n = { ...x, ...k };
      const p = k.code !== undefined ? known.get(k.code.trim().replace(/^'+/, "").toUpperCase()) : undefined;
      return p ? { ...n, name: n.name || p.name, make: n.make || (p.supplier ?? ""), unit: p.uom || n.unit } : n;
    }));
  // paste rows from Excel: code, name, qty, supplier
  const paste = (i: number, e: React.ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData.getData("text");
    if (!/[\t\n]/.test(text.trim())) return;
    e.preventDefault();
    const rows = text.trim().split(/\r?\n/).map((l) => l.split("\t").map((c) => c.trim().replace(/^'+/, "")));
    const add = rows.filter((r) => r[0]).map((r): ChildRow => {
      const p = known.get(r[0].toUpperCase());
      return { code: r[0], name: r[1] || p?.name || "", qty: r[2] && !isNaN(Number(r[2])) ? r[2] : "1", unit: p?.uom || "Nos", make: r[3] || p?.supplier || "" };
    });
    setKids([...kids.slice(0, i), ...add, ...kids.slice(i + 1)].filter((k, j, a) => k.code.trim() || j === a.length - 1));
  };
  const lbl = "space-y-0.5 text-[11px] font-medium text-slate-600";
  return (
    <div className="space-y-1.5">
      <div className="flex min-w-72 gap-1.5">
        <input className="input min-w-0 flex-1 py-1.5 text-xs" list="fg-list" placeholder="Our part no. (pick, or type R&D's number)" value={v} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => e.key === "Enter" && (isNew ? setOpen(true) : go())} />
        {isNew ? (
          <button className="btn shrink-0 border-violet-300 px-3 py-1.5 text-xs text-violet-800" disabled={disabled} onClick={() => setOpen(true)}>New part…</button>
        ) : (
          <button className="btn-primary shrink-0 px-3 py-1.5 text-xs" disabled={!hit || disabled} onClick={go}>Link</button>
        )}
      </div>
      {hit && <div className="text-[11px] text-brand-700">✓ {hit.code} · {hit.name}</div>}
      {isNew && !open && <div className="text-[11px] text-violet-700">Not in the system: press New part… to add its details and child parts</div>}
      {isNew && open && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 p-4" onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}>
        <div className="max-h-[92vh] w-full max-w-3xl space-y-3 overflow-auto rounded-2xl bg-white p-5 shadow-2xl">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-base font-semibold text-slate-900">New part <span className="rounded-md bg-violet-50 px-1.5 font-mono text-violet-800 ring-1 ring-violet-200">{code.toUpperCase()}</span></div>
              <div className="text-xs text-slate-500">Details and child parts from R&amp;D. Saved as our FG with its BOM, and linked.</div>
            </div>
            <button type="button" className="grid h-8 w-8 place-items-center rounded-full text-slate-400 hover:bg-slate-100" title="Close" onClick={() => setOpen(false)}>✕</button>
          </div>
          <label className={lbl + " block"}>
            Description (given by R&amp;D)
            <textarea className="input w-full py-1.5 text-xs" rows={2} value={form.description} onChange={(e) => setD({ ...form, description: e.target.value })} />
          </label>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className={lbl + " sm:col-span-2"}>
              Part name *
              <input className="input w-full py-1.5 text-xs" value={form.name} onChange={(e) => setD({ ...form, name: e.target.value })} />
            </label>
            <label className={lbl}>
              Manufacturer part no.
              <input className="input w-full py-1.5 font-mono text-xs" placeholder="e.g. 190750112100986" value={form.mfr_part_no} onChange={(e) => setD({ ...form, mfr_part_no: e.target.value })} />
            </label>
            <label className={lbl}>
              Supplier name
              <input className="input w-full py-1.5 text-xs" value={form.supplier} onChange={(e) => setD({ ...form, supplier: e.target.value })} />
            </label>
            <label className={lbl}>
              Date
              <input type="date" className="input w-full py-1.5 text-xs" value={form.added_on} onChange={(e) => setD({ ...form, added_on: e.target.value })} />
            </label>
          </div>

          <div className="space-y-1.5 rounded-xl border border-violet-200 bg-violet-50/40 p-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div className="text-xs font-semibold text-slate-800">Child parts (BOM) <span className="font-normal text-slate-500">· {filled.length} added</span></div>
              <div className="text-[11px] text-slate-500">Tip: paste rows from Excel into a code box (code, name, qty, supplier)</div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[36rem] text-xs">
                <thead className="text-left text-[10px] uppercase tracking-wide text-slate-400">
                  <tr><th className="w-6 py-1"></th><th className="py-1 pr-1">Child part code</th><th className="py-1 pr-1">Name</th><th className="w-16 py-1 pr-1">Qty / FG</th><th className="w-16 py-1 pr-1">Unit</th><th className="py-1 pr-1">Supplier</th><th className="w-6"></th></tr>
                </thead>
                <tbody>
                  {kids.map((k, i) => {
                    const isKnown = known.has(k.code.trim().replace(/^'+/, "").toUpperCase());
                    return (
                      <tr key={i}>
                        <td className="py-0.5 text-[10px] text-slate-400">{i + 1}</td>
                        <td className="py-0.5 pr-1">
                          <input className={`input w-full py-1 font-mono text-xs ${k.code.trim() ? (isKnown ? "ring-1 ring-brand-300" : "ring-1 ring-violet-300") : ""}`} list="part-list" placeholder="e.g. A72SW01588" value={k.code} onChange={(e) => setKid(i, { code: e.target.value })} onPaste={(e) => paste(i, e)} title={k.code.trim() ? (isKnown ? "In Child parts" : "New child part: will be added") : ""} />
                        </td>
                        <td className="py-0.5 pr-1"><input className="input w-full py-1 text-xs" value={k.name} onChange={(e) => setKid(i, { name: e.target.value })} /></td>
                        <td className="py-0.5 pr-1"><input className="input w-full py-1 text-right text-xs" inputMode="decimal" value={k.qty} onChange={(e) => setKid(i, { qty: e.target.value })} /></td>
                        <td className="py-0.5 pr-1"><input className="input w-full py-1 text-xs" value={k.unit} onChange={(e) => setKid(i, { unit: e.target.value })} /></td>
                        <td className="py-0.5 pr-1"><input className="input w-full py-1 text-xs" value={k.make} onChange={(e) => setKid(i, { make: e.target.value })} /></td>
                        <td className="py-0.5">
                          <button type="button" className="grid h-6 w-6 place-items-center rounded-full text-slate-400 hover:bg-rose-50 hover:text-rose-600" title="Remove row" onClick={() => setKids(kids.length > 1 ? kids.filter((_, j) => j !== i) : [blankChild()])}>✕</button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <button type="button" className="btn border-dashed border-violet-300 px-3 py-1 text-xs text-violet-800" onClick={() => setKids([...kids, blankChild()])}>+ Add child part</button>
            {filled.some((k) => !(Number(k.qty) > 0)) && <div className="text-[11px] text-amber-700">Rows with qty 0 or blank are skipped.</div>}
          </div>

          <div className="flex gap-2">
            <button className="btn-primary px-3 py-1.5 text-xs" disabled={disabled || !form.name.trim()} onClick={go}>Add &amp; link{filled.length ? ` with ${filled.length} child part${filled.length > 1 ? "s" : ""}` : ""}</button>
            <button className="btn px-3 py-1.5 text-xs" onClick={reset}>Cancel</button>
          </div>
        </div>
        </div>
      )}
    </div>
  );
}

export function RequirementsView({ data, plans }: { data: DemandData; plans: PlanLite[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [cust, setCust] = useState("");
  const [loc, setLoc] = useState("");
  const [q, setQ] = useState("");
  const [onlyNew, setOnlyNew] = useState(false);
  const [planId, setPlanId] = useState(plans[0]?.id ?? "");
  const [msg, setMsg] = useState("");

  const custName = new Map(data.customers.map((c) => [c.id, c.name]));
  const locById = new Map(data.locations.map((l) => [l.id, l]));
  const link = new Map(data.links.map((l) => [l.customer_id + "|" + partKey(l.customer_part_no), l.product_id]));
  const fg = new Map(data.products.map((p) => [p.id, p]));
  const demand = useMemo(() => latestDemand(data.schedules, data.lines), [data.schedules, data.lines]);
  const fgOf = (d: { customer_id: string; part: string }) => link.get(d.customer_id + "|" + partKey(d.part)) ?? null;

  // months: this month onwards (max 6); if nothing is ahead, the last 6 that have figures
  const nowM = ymOf(new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }));
  const all = [...new Set(demand.flatMap((d) => [...d.cells.keys()]))].map(ymOf).sort((a, b) => a - b);
  const ahead = all.filter((m) => m >= nowM);
  const months = (ahead.length ? ahead.slice(0, 6) : all.slice(-6)).map(ymIso);

  const ql = q.trim().toLowerCase();
  const rows = demand
    .filter((d) => (!cust || d.customer_id === cust) && (!loc || d.location_id === loc) && (!onlyNew || !fgOf(d)))
    .filter((d) => {
      if (!ql) return true;
      const p = fg.get(fgOf(d) ?? "");
      return [d.part, d.desc, p?.code, p?.name].some((s) => s?.toLowerCase().includes(ql));
    })
    .sort((a, b) => (custName.get(a.customer_id) ?? "").localeCompare(custName.get(b.customer_id) ?? "") || a.location_id.localeCompare(b.location_id) || a.part.localeCompare(b.part));
  const groups = new Map<string, typeof rows>();
  // one group per plant and dispatch-to company
  rows.forEach((d) => {
    const g = d.location_id + "|" + (d.ship_to_id ?? "");
    groups.set(g, [...(groups.get(g) ?? []), d]);
  });
  const shipById = new Map(data.shipTos.map((x) => [x.id, x]));

  const scoped = demand.filter((d) => (!cust || d.customer_id === cust) && (!loc || d.location_id === loc));
  const newParts = scoped.filter((d) => !fgOf(d));
  const uniqNew = [...new Map(newParts.map((d) => [d.customer_id + "|" + partKey(d.part), d])).values()];
  const firstMonthTotal = months[0] ? scoped.reduce((s, d) => s + (d.cells.get(months[0])?.qty ?? 0), 0) : 0;

  // total by our FG across every customer and location
  const byFg = new Map<string, number[]>();
  for (const d of scoped) {
    const id = fgOf(d);
    if (!id) continue;
    const row = byFg.get(id) ?? months.map(() => 0);
    months.forEach((m, j) => (row[j] += d.cells.get(m)?.qty ?? 0));
    byFg.set(id, row);
  }
  const fgRows = [...byFg].filter(([, r]) => r.some(Boolean)).sort((a, b) => (fg.get(a[0])?.code ?? "").localeCompare(fg.get(b[0])?.code ?? ""));

  // trial parts from marketing: listed apart, with where each stands with R&D
  const trialIds = new Set(data.schedules.filter((x) => x.kind === "trial").map((x) => x.id));
  const schedById = new Map(data.schedules.map((x) => [x.id, x]));
  const linkRow = new Map(data.links.map((l) => [l.customer_id + "|" + partKey(l.customer_part_no), l]));
  const trials = data.lines
    .filter((l) => trialIds.has(l.schedule_id))
    .map((l) => ({ ...l, sched: schedById.get(l.schedule_id)! }))
    .filter((l) => (!cust || l.sched.customer_id === cust) && (!loc || l.location_id === loc))
    .sort((a, b) => b.sched.received_on.localeCompare(a.sched.received_on) || a.customer_part_no.localeCompare(b.customer_part_no));
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const waitingRnd = trials.filter((l) => { const k = linkRow.get(l.sched.customer_id + "|" + partKey(l.customer_part_no)); return !k?.product_id && !k?.rnd_sent_on; });
  const copyTrials = () => {
    const list = trials.filter((l) => !linkRow.get(l.sched.customer_id + "|" + partKey(l.customer_part_no))?.product_id);
    const txt = ["Trial parts — please create our part numbers:", ...list.map((l) => `${custName.get(l.sched.customer_id)} | ${l.customer_part_no} | ${l.description ?? ""} | trial qty ${l.qty} | needed by ${ymLabel(ymOf(l.month))}`)].join("\n");
    navigator.clipboard.writeText(txt);
    const unsent = [...new Map(waitingRnd.map((l) => [l.sched.customer_id + "|" + partKey(l.customer_part_no), l])).values()];
    if (unsent.length)
      start(async () => {
        const r = await saveRows("customer_parts", unsent.map((l) => ({ customer_id: l.sched.customer_id, customer_part_no: l.customer_part_no, description: l.description, rnd_sent_on: today })));
        setMsg(r.ok ? `Copied. ${unsent.length} trial part${unsent.length > 1 ? "s" : ""} marked as sent to R&D today.` : "Error: " + r.error);
        if (r.ok) router.refresh();
      });
    else setMsg("Copied.");
  };

  const maps = data.links
    .filter((m) => (!cust || m.customer_id === cust) && (!ql || [m.customer_part_no, m.description, fg.get(m.product_id ?? "")?.code, fg.get(m.product_id ?? "")?.name].some((x) => x?.toLowerCase().includes(ql))))
    .sort((a, b) => Number(!!a.product_id) - Number(!!b.product_id) || (custName.get(a.customer_id) ?? "").localeCompare(custName.get(b.customer_id) ?? "") || a.customer_part_no.localeCompare(b.customer_part_no));

  const linkTo = (customer_id: string, customer_part_no: string, description: string, code: string, extra?: NewPart) =>
    start(async () => {
      const r = await linkByCode({ customer_id, customer_part_no, description, code, extra });
      setMsg(r.ok ? `${r.created ? "Added and linked" : "Linked"}: ${customer_part_no} = ${r.code}.` : "Error: " + r.error);
      if (r.ok) router.refresh();
    });
  const send = () =>
    start(async () => {
      const plan = plans.find((p) => p.id === planId);
      if (!plan || !confirm(`Replace the sales figures in "${plan.name}" with these customer totals, for every linked FG and month the schedules cover?`)) return;
      const r = await applyToPlan(planId);
      setMsg(r.ok ? `Updated sales of ${r.count} FGs in ${plan.name}.` : "Error: " + r.error);
      if (r.ok) router.refresh();
    });

  if (!data.customers.length)
    return (
      <div className="card mx-auto max-w-xl space-y-3 text-center">
        <p className="font-medium">No customers yet.</p>
        <p className="muted">Upload the first schedule mail: you add the customer and its location once, and next time they are picked automatically.</p>
        <Link href="/requirements/upload" className="btn-primary">Upload first schedule</Link>
      </div>
    );

  return (
    <div className="space-y-5">
      <datalist id="fg-list">
        {data.products.map((p) => <option key={p.id} value={`${p.code} · ${p.name}`} />)}
      </datalist>
      {msg && (
        <button onClick={() => setMsg("")} className="fixed bottom-5 right-5 z-50 max-w-sm rounded-xl bg-slate-900 px-4 py-2.5 text-left text-sm text-white shadow-lg" title="Close">
          {msg}
        </button>
      )}
      <div className="card flex flex-wrap items-end gap-3 border-brand-200 bg-gradient-to-r from-brand-50 to-white p-4">
        <label className="min-w-56 flex-1 space-y-1">
          <span className="text-xs font-semibold uppercase tracking-wide text-brand-800">Company (customer)</span>
          <select className="input w-full text-base font-medium" value={cust} onChange={(e) => { setCust(e.target.value); setLoc(""); }}>
            <option value="">All companies ({data.customers.length})</option>
            {data.customers.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </label>
        <label className="min-w-56 flex-1 space-y-1">
          <span className="text-xs font-semibold uppercase tracking-wide text-brand-800">Delivery location</span>
          <select className="input w-full text-base" value={loc} onChange={(e) => setLoc(e.target.value)}>
            <option value="">All locations{cust ? ` of ${custName.get(cust)}` : ""}</option>
            {data.locations.filter((l) => !cust || l.customer_id === cust).map((l) => (
              <option key={l.id} value={l.id}>{cust ? "" : custName.get(l.customer_id) + " · "}{locationName(l)}</option>
            ))}
          </select>
        </label>
        <Link href={`/requirements/upload${cust ? "?c=" + cust : ""}`} className="btn-primary py-2.5">+ Add schedule{cust ? ` for ${custName.get(cust)}` : ""}</Link>
        {(cust || loc) && <button className="btn py-2.5" onClick={() => { setCust(""); setLoc(""); }}>Show all</button>}
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Kpi label={cust ? "Company" : "Customers"} value={cust ? custName.get(cust)! : data.customers.length} tone="text-slate-900" />
        <Kpi label="Delivery locations" value={data.locations.filter((l) => (!cust || l.customer_id === cust) && (!loc || l.id === loc)).length} tone="text-sky-700" />
        <Kpi label="Part nos. in demand" value={new Set(scoped.map((d) => d.customer_id + partKey(d.part))).size} tone="text-violet-700" />
        <Kpi label={`Total qty ${months[0] ? ymLabel(ymOf(months[0])) : ""}`} value={fmt(firstMonthTotal)} tone="text-brand-700" sub={cust ? (loc ? locationName(locById.get(loc)!) : "all its locations") : "all customers, all locations"} />
        <Link href="/rnd" className="rounded-2xl transition hover:ring-2 hover:ring-rose-200">
          <Kpi label="New parts → R&D page" value={uniqNew.length} tone={uniqNew.length ? "text-rose-600" : "text-slate-900"} sub={uniqNew.length ? "Open R&D to send or link them" : undefined} />
        </Link>
      </div>

      <div className="card space-y-3 p-0">
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 p-4">
          <input className="input min-w-48 flex-1" placeholder="Search part no., description, FG…" value={q} onChange={(e) => setQ(e.target.value)} />
          <label className="flex items-center gap-2 text-sm text-slate-600">
            <input type="checkbox" checked={onlyNew} onChange={(e) => setOnlyNew(e.target.checked)} className="accent-rose-600" /> New parts only
          </label>
        </div>
        <div className="max-h-[70vh] overflow-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 z-10 bg-slate-50 text-left text-xs text-slate-500">
              <tr>
                <th className="p-2 pl-4">Customer part no. &amp; description</th>
                <th className="w-8 p-2" />
                <th className="p-2">Our part no. &amp; description</th>
                {months.map((m, j) => (
                  <th key={m} className="whitespace-nowrap p-2 text-right">{ymLabel(ymOf(m))}{j === 0 && <div className="text-[10px] font-normal text-slate-400">this month</div>}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[...groups].map(([lid, list]) => {
                const l = locById.get(list[0].location_id);
                return (
                  <Fragment key={lid}>
                    <tr className="bg-brand-50/60">
                      <td colSpan={3 + months.length} className="px-4 py-2">
                        <span className="font-semibold text-slate-900">{custName.get(list[0].customer_id)}</span>
                        <span className="text-slate-400"> › </span>
                        <span className="font-medium text-brand-800">{l ? locationName(l) : "?"}</span>
                        {l?.state && <span className="text-xs text-slate-500"> · {l.state}</span>}
                        {(() => {
                          const sh = shipById.get(list[0].ship_to_id ?? "");
                          return sh ? (
                            <span className="chip ml-2 bg-violet-50 text-violet-700" title={[sh.address, sh.gstin && "GSTIN " + sh.gstin].filter(Boolean).join("\n")}>
                              dispatch to {sh.company}{sh.address ? ` · ${sh.address.split("\n")[0].slice(0, 40)}` : ""}
                            </span>
                          ) : null;
                        })()}
                        <span className="ml-2 text-xs text-slate-400">last mail {list.map((d) => d.received_on).sort().pop()}</span>
                      </td>
                    </tr>
                    {list.map((d) => {
                      const p = fg.get(fgOf(d) ?? "");
                      return (
                        <tr key={d.part} className="border-t border-slate-100">
                          <td className="p-2 pl-4">
                            <span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-xs font-semibold text-slate-800">{d.part}</span>
                            <div className="mt-1 max-w-64 truncate text-xs text-slate-500" title={d.desc}>{d.desc}</div>
                          </td>
                          <td className="p-2 text-center"><span className={`grid h-6 w-6 place-items-center rounded-full text-xs font-bold ${p ? "bg-brand-100 text-brand-800" : "bg-rose-100 text-rose-600"}`}>{p ? "=" : "?"}</span></td>
                          <td className="p-2">
                            {p ? (
                              <>
                                <span className="rounded-md bg-brand-50 px-1.5 py-0.5 font-mono text-xs font-semibold text-brand-800">{p.code}</span>
                                <div className="mt-1 max-w-64 truncate text-xs text-slate-500" title={p.name}>{p.name}</div>
                              </>
                            ) : (
                              <span className="chip bg-rose-100 text-rose-700">New part — not in system</span>
                            )}
                          </td>
                          {months.map((m) => {
                            const c = d.cells.get(m);
                            return (
                              <td key={m} className={`p-2 text-right tabular-nums ${c?.firm ? "font-semibold text-slate-900" : "text-slate-600"}`} title={c?.firm ? "Firm (confirmed month)" : c ? "Tentative forecast" : ""}>
                                {!c ? <span className="text-slate-300">–</span> : c.cutoff ? <span className="chip bg-slate-100 text-slate-500">Cutoff</span> : fmt(c.qty)}
                                {c?.prev != null && <div className={`text-[10px] ${c.qty > c.prev ? "text-brand-700" : "text-rose-600"}`}>was {fmt(c.prev)}</div>}
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })}
                    <tr className="border-t border-slate-200 text-xs text-slate-500">
                      <td colSpan={3} className="p-2 pl-4 text-right">Location total</td>
                      {months.map((m) => (
                        <td key={m} className="p-2 text-right font-medium tabular-nums">{fmt(list.reduce((s, d) => s + (d.cells.get(m)?.qty ?? 0), 0))}</td>
                      ))}
                    </tr>
                  </Fragment>
                );
              })}
            </tbody>
          </table>
          {!rows.length && <p className="muted p-4">{demand.length ? "Nothing matches these filters." : "No schedules uploaded yet."}</p>}
        </div>
      </div>

      <div id="trials" className="scroll-mt-4 overflow-hidden rounded-2xl border border-amber-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 bg-gradient-to-r from-amber-50 to-white px-5 py-4">
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-amber-100 text-lg font-bold text-amber-800">{trials.length}</span>
            <div>
              <div className="flex items-center gap-2 font-semibold text-amber-950">Trial parts <span className="chip bg-amber-100 text-amber-800">from marketing</span></div>
              <div className="text-xs text-amber-800/80">Kept apart from regular demand and the plan. Give the part no. to R&amp;D; link it once our part no. is created.</div>
            </div>
          </div>
          <div className="flex gap-2">
            {trials.length > 0 && <button className="btn" onClick={copyTrials}>Copy for R&amp;D{waitingRnd.length ? ` (${new Set(waitingRnd.map((l) => l.customer_part_no)).size} new)` : ""}</button>}
            <Link href={`/requirements/upload?kind=trial${cust ? "&c=" + cust : ""}`} className="btn-primary bg-amber-600 hover:bg-amber-700">+ Add trial</Link>
          </div>
        </div>
        {trials.length ? (
          <div className="max-h-[28rem] divide-y divide-amber-100 overflow-auto">
            {trials.map((l) => {
              const k = linkRow.get(l.sched.customer_id + "|" + partKey(l.customer_part_no));
              const p = fg.get(k?.product_id ?? "");
              const where = locById.get(l.location_id);
              return (
                <div key={l.schedule_id + l.location_id + l.customer_part_no + l.month} className="flex flex-wrap items-center gap-x-6 gap-y-3 px-5 py-3.5">
                  <div className="min-w-60 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="whitespace-nowrap rounded-lg bg-amber-50 px-2 py-1 font-mono text-sm font-semibold text-amber-800 ring-1 ring-amber-200">{l.customer_part_no}</span>
                      <span className="text-sm font-medium text-slate-800">{custName.get(l.sched.customer_id)}</span>
                    </div>
                    <div className="mt-1.5 text-sm text-slate-700">{l.description || <span className="text-slate-400">No description</span>}</div>
                    <div className="mt-1 text-xs text-slate-500">
                      Trial qty <b className="text-slate-800">{fmt(l.qty)}</b> · needed by <b className="text-slate-800">{ymLabel(ymOf(l.month))}</b> · {where ? locationName(where) : ""} · mail {l.sched.received_on}
                    </div>
                  </div>
                  <div className="w-full space-y-1.5 sm:w-auto">
                    {p ? (
                      <span className="chip bg-brand-50 text-brand-700">✓ Our part no. {p.code}</span>
                    ) : k?.rnd_sent_on ? (
                      <span className="chip bg-sky-50 text-sky-700">Sent to R&amp;D on {k.rnd_sent_on}</span>
                    ) : (
                      <span className="chip bg-amber-100 text-amber-800">Waiting: send to R&amp;D</span>
                    )}
                    {!p && <LinkPicker products={data.products} disabled={pending} desc={l.description ?? ""} onLink={(code, extra) => linkTo(l.sched.customer_id, l.customer_part_no, l.description ?? "", code, extra)} />}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="muted px-5 py-4">No trial parts{cust ? ` for ${custName.get(cust)}` : ""}. When marketing sends a trial mail, use + Add trial.</p>
        )}
      </div>

      <div className="card space-y-3 p-0">
        <div className="flex flex-wrap items-end justify-between gap-2 p-4 pb-0">
          <div>
            <h2 className="font-semibold text-slate-900">Part number mapping</h2>
            <p className="muted">Customer part no. = our part no., with both descriptions. Change a link in Customers &amp; locations.</p>
          </div>
          <span className="chip bg-brand-50 text-brand-700">{maps.filter((m) => m.product_id).length} linked</span>
        </div>
        <div className="max-h-[50vh] overflow-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-slate-50 text-left text-xs text-slate-500">
              <tr><th className="p-2 pl-4">Customer</th><th className="p-2">Customer part no.</th><th className="p-2">Customer description</th><th className="w-8 p-2" /><th className="p-2">Our part no.</th><th className="p-2 pr-4">Our description</th></tr>
            </thead>
            <tbody>
              {maps.map((m) => {
                const p = fg.get(m.product_id ?? "");
                return (
                  <tr key={m.customer_id + m.customer_part_no} className="border-t border-slate-100">
                    <td className="p-2 pl-4 text-xs font-medium text-slate-700">{custName.get(m.customer_id)}</td>
                    <td className="p-2"><span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-xs font-semibold text-slate-800">{m.customer_part_no}</span></td>
                    <td className="p-2 text-xs text-slate-600">{m.description}</td>
                    <td className="p-2 text-center"><span className={`grid h-6 w-6 place-items-center rounded-full text-xs font-bold ${p ? "bg-brand-100 text-brand-800" : "bg-rose-100 text-rose-600"}`}>{p ? "=" : "?"}</span></td>
                    <td className="p-2">{p ? <span className="rounded-md bg-brand-50 px-1.5 py-0.5 font-mono text-xs font-semibold text-brand-800">{p.code}</span> : <span className="chip bg-rose-100 text-rose-700">New part</span>}</td>
                    <td className="p-2 pr-4 text-xs text-slate-600">{p?.name}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!maps.length && <p className="muted p-4">No part numbers yet.</p>}
        </div>
      </div>

      <div className="grid gap-5 xl:grid-cols-[1fr_360px]">
        <div className="card space-y-3 p-0">
          <div className="p-4 pb-0">
            <h2 className="font-semibold text-slate-900">What to make: total by our FG</h2>
            <p className="muted">All customers and locations added together.</p>
          </div>
          <div className="max-h-[50vh] overflow-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-slate-50 text-left text-xs text-slate-500">
                <tr>
                  <th className="p-2 pl-4">FG</th>
                  {months.map((m) => <th key={m} className="whitespace-nowrap p-2 text-right">{ymLabel(ymOf(m))}</th>)}
                </tr>
              </thead>
              <tbody>
                {fgRows.map(([id, r]) => (
                  <tr key={id} className="border-t border-slate-100">
                    <td className="p-2 pl-4 text-xs"><span className="font-medium">{fg.get(id)?.code}</span> <span className="text-slate-500">{fg.get(id)?.name}</span></td>
                    {r.map((v, j) => <td key={j} className="p-2 text-right tabular-nums">{v ? fmt(v) : <span className="text-slate-300">–</span>}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
            {!fgRows.length && <p className="muted p-4">No linked FGs yet.</p>}
          </div>
        </div>
        <div className="space-y-5">
          <div className="card space-y-3">
            <h2 className="font-semibold text-slate-900">Send to plan</h2>
            <p className="muted">Puts these FG totals into the plan&apos;s sales, for the months the mails cover. Other FGs and months stay as they are.</p>
            <select className="input w-full" value={planId} onChange={(e) => setPlanId(e.target.value)}>
              {plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <button className="btn-primary w-full" disabled={pending || !planId || !fgRows.length} onClick={send}>{pending ? "Updating…" : "Update plan sales"}</button>
            {msg && <p className="text-sm text-slate-600">{msg}</p>}
          </div>
          <div className="card space-y-2">
            <h2 className="font-semibold text-slate-900">Uploaded mails</h2>
            <div className="max-h-72 space-y-1 overflow-y-auto">
              {data.schedules.map((s) => (
                <div key={s.id} className="flex items-start justify-between gap-2 rounded-xl px-2 py-1.5 text-xs hover:bg-slate-50">
                  <div className="min-w-0">
                    <div className="font-medium text-slate-800">{custName.get(s.customer_id)} · {s.received_on}{s.kind === "trial" && <span className="chip ml-1.5 bg-amber-100 text-amber-800">Trial</span>}</div>
                    <div className="truncate text-slate-500" title={s.subject ?? ""}>{s.subject || "(no subject)"} · {data.lines.filter((l) => l.schedule_id === s.id).length} lines</div>
                  </div>
                  <button className="shrink-0 text-red-600 hover:underline" onClick={() => confirm("Delete this uploaded schedule? Older mails take its place again.") && start(async () => { await deleteRows("schedules", [{ id: s.id }]); router.refresh(); })}>Delete</button>
                </div>
              ))}
              {!data.schedules.length && <p className="muted">None yet.</p>}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
