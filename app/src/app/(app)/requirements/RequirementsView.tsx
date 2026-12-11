"use client";
import { Fragment, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { deleteRows, saveRows } from "@/app/actions";
import { applyToPlan } from "./actions";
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
function LinkPicker({ products, onPick }: { products: DemandData["products"]; onPick: (id: string) => void }) {
  const [v, setV] = useState("");
  const label = (p: DemandData["products"][number]) => `${p.code} · ${p.name}`;
  const hit = products.find((p) => label(p) === v);
  return (
    <div className="flex min-w-72 gap-1.5">
      <input className="input min-w-0 flex-1 py-1.5 text-xs" list="fg-list" placeholder="Search our part no. / name…" value={v} onChange={(e) => setV(e.target.value)} />
      <button className="btn-primary px-3 py-1.5 text-xs" disabled={!hit} onClick={() => hit && onPick(hit.id)}>Link</button>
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
  const [copied, setCopied] = useState(false);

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

  const copyNew = () => {
    const txt = ["New customer part numbers — please create part no. in our system:", ...uniqNew.map((d) => `${custName.get(d.customer_id)} | ${d.part} | ${d.desc} | ${locationName(locById.get(d.location_id) ?? { city: "", plant: "" })}`)].join("\n");
    navigator.clipboard.writeText(txt).then(() => setCopied(true));
    // copied = sent: they now wait on the R&D page until the EBOM comes back
    const unsent = uniqNew.filter((d) => !linkRow.get(d.customer_id + "|" + partKey(d.part))?.rnd_sent_on);
    if (unsent.length)
      start(async () => {
        const r = await saveRows("customer_parts", unsent.map((d) => ({ customer_id: d.customer_id, customer_part_no: d.part, description: d.desc, rnd_sent_on: today })));
        setMsg(r.ok ? `Copied. ${unsent.length} new part${unsent.length > 1 ? "s" : ""} sent to R&D today: see the R&D page.` : "Error: " + r.error);
        if (r.ok) router.refresh();
      });
  };
  const linkTo = (customer_id: string, customer_part_no: string, description: string, product_id: string) =>
    start(async () => {
      const r = await saveRows("customer_parts", [{ customer_id, customer_part_no, description, product_id }]);
      setMsg(r.ok ? `Linked ${customer_part_no} = ${fg.get(product_id)?.code}.` : "Error: " + r.error);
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
        <Kpi label="New parts (tell R&D)" value={uniqNew.length} tone={uniqNew.length ? "text-rose-600" : "text-slate-900"} />
      </div>

      {uniqNew.length > 0 && (
        <div className="overflow-hidden rounded-2xl border border-rose-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 bg-gradient-to-r from-rose-50 to-white px-5 py-4">
            <div className="flex items-center gap-3">
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-rose-100 text-lg font-bold text-rose-700">{uniqNew.length}</span>
              <div>
                <div className="font-semibold text-rose-900">Customer part{uniqNew.length > 1 ? "s" : ""} not in our system</div>
                <div className="text-xs text-rose-700/80">New part: ask R&amp;D to create it. Already exists under another number? Link it on the right.</div>
              </div>
            </div>
            <button className="btn" onClick={copyNew}>{copied ? "Copied ✓" : "Send to R&D (copy list)"}</button>
          </div>
          <div className="max-h-96 divide-y divide-rose-100 overflow-auto">
            {uniqNew.map((d) => {
              const same = newParts.filter((x) => x.customer_id === d.customer_id && partKey(x.part) === partKey(d.part));
              const where = [...new Set(same.map((x) => locById.get(x.location_id)).filter(Boolean).map((l) => locationName(l!)))];
              const qty = same.reduce((s, x) => s + (x.cells.get(months[0])?.qty ?? 0), 0);
              return (
                <div key={d.customer_id + d.part} className="flex flex-wrap items-center gap-x-6 gap-y-3 px-5 py-3.5">
                  <div className="min-w-60 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="whitespace-nowrap rounded-lg bg-rose-50 px-2 py-1 font-mono text-sm font-semibold text-rose-700 ring-1 ring-rose-200">{d.part}</span>
                      <span className="text-sm font-medium text-slate-800">{custName.get(d.customer_id)}</span>
                      {linkRow.get(d.customer_id + "|" + partKey(d.part))?.rnd_sent_on ? (
                        <Link href="/rnd" className="chip bg-sky-50 text-sky-700 hover:underline">With R&amp;D since {linkRow.get(d.customer_id + "|" + partKey(d.part))!.rnd_sent_on}</Link>
                      ) : (
                        <span className="chip bg-amber-50 text-amber-800">Not sent to R&amp;D</span>
                      )}
                    </div>
                    <div className="mt-1.5 text-sm text-slate-700">{d.desc || <span className="text-slate-400">No description in the mail</span>}</div>
                    <div className="mt-1 text-xs text-slate-500">
                      Delivered to {where.join(", ")}
                      {months[0] && <> · <b className="text-slate-700">{fmt(qty)}</b> in {ymLabel(ymOf(months[0]))}</>}
                    </div>
                  </div>
                  <div className="w-full sm:w-auto">
                    <div className="mb-1 text-[11px] font-medium uppercase tracking-wide text-slate-400">Already exists? Link to our part</div>
                    <LinkPicker products={data.products} onPick={(id) => linkTo(d.customer_id, d.part, d.desc, id)} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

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
                    {!p && <LinkPicker products={data.products} onPick={(id) => linkTo(l.sched.customer_id, l.customer_part_no, l.description ?? "", id)} />}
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
