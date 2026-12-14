"use client";
import { Fragment, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { saveRows } from "@/app/actions";
import { linkByCode } from "./actions";
import { fgStage } from "@/lib/ebom";
import { latestDemand, locationName, partKey } from "@/lib/demand";
import { ymOf, ymLabel } from "@/lib/mail-schedule";
import { fmt } from "@/lib/format";
import { followLevel, LEVEL_ORDER, type Level } from "@/lib/followup";
import { LinkPicker, type NewPart, type PartLite } from "../requirements/RequirementsView";
import { PoBox, type Po } from "./PoBox";
import { EbomUpload, Stage, type Fg } from "./EbomUpload";
import type { DemandData } from "@/lib/data";

export type { Fg } from "./EbomUpload";

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const days = (d: string) => Math.round((Date.now() - new Date(d).getTime()) / 864e5);


export type Removal = { product_id: string; part_code: string; part_name: string | null; qty: number | null; reason: string; removed_on: string };

export function RndView({ data, fgs, parts, hasAi, pos, removals }: { data: DemandData; fgs: Fg[]; parts: PartLite[]; hasAi: boolean; pos: Po[]; removals: Removal[] }) {
  const posOf = (customer_id: string, no: string) => pos.filter((p) => p.customer_id === customer_id && partKey(p.customer_part_no) === partKey(no));
  const poStage = (code: string) => (/^RFG/i.test(code.trim()) ? "dev" : "mass") as Po["stage"];
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState("");
  const [cf, setCf] = useState(""); // customer filter
  const [view, setView] = useState<"detail" | "list">("detail");
  const [mf, setMf] = useState(""); // model filter: a part name (customer's description or our FG name), "" = all

  const custName = new Map(data.customers.map((c) => [c.id, c.name]));
  const linksOf = (id: string) => data.links.filter((l) => l.product_id === id);
  const byCust = (a: string, b: string) => (custName.get(a) ?? "~").localeCompare(custName.get(b) ?? "~");
  const allWaiting = data.links.filter((l) => l.rnd_sent_on && !l.product_id);
  // from an EBOM, or a part no. R&D mailed for a part we sent them
  const allDone = fgs.filter((f) => f.ebom_ref || data.links.some((l) => l.product_id === f.id && l.rnd_sent_on));
  const doneCust = (f: Fg) => linksOf(f.id)[0]?.customer_id ?? data.customers.find((c) => norm(c.name) === norm(f.customer ?? ""))?.id ?? "";
  // model = the part's name: "Front Cushion Wiring Harness"; an FG answers to its own name and its customer parts' names
  const nm = (x: string | null | undefined) => (x ?? "").trim().replace(/\s+/g, " ").toUpperCase();
  const fgNames = (f: Fg) => [f.name, ...linksOf(f.id).map((l) => l.description)];
  const okModel = (names: (string | null | undefined)[]) => !mf || names.some((x) => nm(x) === mf);
  // customer-wise: grouped by customer, oldest sent first inside each
  const waiting = allWaiting.filter((l) => (!cf || l.customer_id === cf) && okModel([l.description])).sort((a, b) => byCust(a.customer_id, b.customer_id) || a.rnd_sent_on!.localeCompare(b.rnd_sent_on!));
  const done = allDone.filter((f) => (!cf || doneCust(f) === cf) && okModel(fgNames(f))).sort((a, b) => byCust(doneCust(a), doneCust(b)) || a.code.localeCompare(b.code));

  // customer parts in schedules with no FG of ours and not yet sent to R&D
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const nowM = ymOf(today);
  const linkRow = new Map(data.links.map((l) => [l.customer_id + "|" + partKey(l.customer_part_no), l]));
  const locById = new Map(data.locations.map((l) => [l.id, l]));
  const demand = useMemo(() => latestDemand(data.schedules, data.lines), [data.schedules, data.lines]);
  const allNew = useMemo(() => {
    const m = new Map<string, { customer_id: string; part: string; desc: string; where: Set<string>; need: Map<number, number>; dev?: boolean }>();
    // development (trial) schedules are kept out of the regular demand: their new parts come here too
    const devSched = new Map(data.schedules.filter((x) => x.kind === "trial").map((x) => [x.id, x.customer_id]));
    for (const l of data.lines) {
      const customer_id = devSched.get(l.schedule_id);
      if (!customer_id) continue;
      const k = customer_id + "|" + partKey(l.customer_part_no);
      const ln = linkRow.get(k);
      if (ln?.product_id || ln?.rnd_sent_on) continue;
      const x = m.get(k) ?? { customer_id, part: l.customer_part_no, desc: l.description ?? "", where: new Set<string>(), need: new Map<number, number>(), dev: true };
      const loc = locById.get(l.location_id);
      if (loc) x.where.add(locationName(loc));
      x.need.set(ymOf(l.month), (x.need.get(ymOf(l.month)) ?? 0) + l.qty);
      x.desc ||= l.description ?? "";
      m.set(k, x);
    }
    for (const d of demand) {
      const k = d.customer_id + "|" + partKey(d.part);
      const l = linkRow.get(k);
      if (l?.product_id || l?.rnd_sent_on) continue;
      const x = m.get(k) ?? { customer_id: d.customer_id, part: d.part, desc: d.desc, where: new Set<string>(), need: new Map<number, number>() };
      x.dev = false; // in a regular schedule too
      const loc = locById.get(d.location_id);
      if (loc) x.where.add(locationName(loc));
      d.cells.forEach((c, iso) => x.need.set(ymOf(iso), (x.need.get(ymOf(iso)) ?? 0) + c.qty));
      x.desc ||= d.desc;
      m.set(k, x);
    }
    return [...m.values()];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [demand, data.links, data.locations, data.schedules, data.lines]);
  const newParts = allNew.filter((n) => (!cf || n.customer_id === cf) && okModel([n.desc])).sort((a, b) => byCust(a.customer_id, b.customer_id) || a.part.localeCompare(b.part));
  const firstNeed = (n: (typeof allNew)[number]) => [...n.need].filter(([m, q]) => m >= nowM && q > 0).sort((a, b) => a[0] - b[0])[0];

  const sendRnd = (list: typeof newParts) =>
    start(async () => {
      navigator.clipboard?.writeText(["New customer part numbers — please create part no. in our system:", ...list.map((n) => `${custName.get(n.customer_id)} | ${n.part} | ${n.desc} | ${[...n.where].join(", ")}`)].join("\n")).catch(() => {});
      const r = await saveRows("customer_parts", list.map((n) => ({ customer_id: n.customer_id, customer_part_no: n.part, description: n.desc, rnd_sent_on: today })));
      setMsg(r.ok ? `${list.length} part${list.length > 1 ? "s" : ""} sent to R&D (list copied for your mail).` : "Error: " + r.error);
      if (r.ok) router.refresh();
    });
  const linkTo = (customer_id: string, customer_part_no: string, description: string, code: string, extra?: NewPart) =>
    start(async () => {
      const r = await linkByCode({ customer_id, customer_part_no, description, code, extra });
      setMsg(r.ok ? `${r.created ? "Added and linked" : "Linked"}: ${customer_part_no} = ${r.code}. Upload its EBOM to add the BOM.` : "Error: " + r.error);
      if (r.ok) router.refresh();
    });

  // the dropdown: every part name of the chosen customer (all customers when none), with how many parts carry it
  const models = (() => {
    const m = new Map<string, { label: string; n: number }>();
    const add = (names: (string | null | undefined)[]) =>
      [...new Set(names.map(nm).filter(Boolean))].forEach((k) => m.set(k, { label: m.get(k)?.label ?? names.find((x) => nm(x) === k)!.trim(), n: (m.get(k)?.n ?? 0) + 1 }));
    allNew.filter((n) => !cf || n.customer_id === cf).forEach((n) => add([n.desc]));
    allWaiting.filter((l) => !cf || l.customer_id === cf).forEach((l) => add([l.description]));
    allDone.filter((f) => !cf || doneCust(f) === cf).forEach((f) => add(fgNames(f)));
    return [...m].sort((a, b) => a[1].label.localeCompare(b[1].label));
  })();
  const count = (id: string) => allNew.filter((n) => n.customer_id === id).length + allWaiting.filter((l) => l.customer_id === id).length + allDone.filter((f) => doneCust(f) === id).length;


  // ---- daily follow-up (all customers, whatever the filter shows) ----
  const schedCust = new Map(data.schedules.map((x) => [x.id, x.customer_id]));
  const needOf = useMemo(() => {
    const m = new Map<string, { ym: number; qty: number }>(); // first month from now with qty, regular or trial
    for (const l of data.lines) {
      const ym = ymOf(l.month);
      if (ym < nowM || !(l.qty > 0)) continue;
      const k = schedCust.get(l.schedule_id) + "|" + partKey(l.customer_part_no);
      const had = m.get(k);
      if (!had || ym < had.ym) m.set(k, { ym, qty: l.qty });
      else if (ym === had.ym) had.qty += l.qty;
    }
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.lines, data.schedules, nowM]);
  const follow = allWaiting
    .map((l) => {
      const need = needOf.get(l.customer_id + "|" + partKey(l.customer_part_no)) ?? null;
      return { l, need, ...followLevel({ rnd_sent_on: l.rnd_sent_on!, rnd_followup_on: l.rnd_followup_on, rnd_followups: l.rnd_followups }, today, need?.ym ?? null) };
    })
    .sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level] || (a.need?.ym ?? 1e9) - (b.need?.ym ?? 1e9) || b.waiting - a.waiting);
  const due = follow.filter((f) => f.level !== "done");
  const followOf = new Map(follow.map((f) => [f.l.customer_id + "|" + f.l.customer_part_no, f]));
  const [notes, setNotes] = useState<Record<string, string>>({});
  const followUp = (list: typeof follow, label: string) =>
    start(async () => {
      const r = await saveRows("customer_parts", list.map(({ l }) => {
        const k = l.customer_id + "|" + l.customer_part_no;
        return { customer_id: l.customer_id, customer_part_no: l.customer_part_no, rnd_followup_on: today, rnd_followups: (l.rnd_followups ?? 0) + 1, rnd_note: notes[k]?.trim() || l.rnd_note || null };
      }));
      setMsg(r.ok ? label : "Error: " + r.error);
      if (r.ok) { setNotes({}); router.refresh(); }
    });
  const copyMail = () => {
    const txt = [
      "Dear R&D team,",
      "",
      "Gentle reminder: please share our part no. / EBOM for the parts below.",
      "",
      ...due.map(({ l, need, waiting }) => `- ${custName.get(l.customer_id)} | ${l.customer_part_no} | ${l.description ?? ""} | with R&D since ${l.rnd_sent_on} (${waiting} days)${need ? ` | customer needs ${fmt(need.qty)} in ${ymLabel(need.ym)}` : ""}`),
      "",
      "Please confirm the expected date.",
    ].join("\n");
    navigator.clipboard?.writeText(txt).catch(() => {});
    followUp(due, `Follow-up mail copied for ${due.length} part${due.length > 1 ? "s" : ""}; all marked followed up today.`);
  };

  const unsend = (customer_id: string, customer_part_no: string) =>
    start(async () => {
      const r = await saveRows("customer_parts", [{ customer_id, customer_part_no, rnd_sent_on: null }]);
      if (r.ok) router.refresh();
      else setMsg("Error: " + r.error);
    });

  return (
    <div className="space-y-4">
      {/* daily follow-up alert: all companies */}
      {follow.length > 0 && (() => {
        const urgent = due.filter((f) => f.level === "urgent").length;
        const tone = !due.length ? "green" : urgent ? "red" : "amber";
        const T = {
          green: { box: "border-emerald-200 bg-emerald-50", head: "text-emerald-900", sub: "text-emerald-800/80", icon: "bg-emerald-600" },
          amber: { box: "border-amber-300 bg-amber-50", head: "text-amber-950", sub: "text-amber-900/80", icon: "bg-amber-500" },
          red: { box: "border-rose-300 bg-rose-50", head: "text-rose-950", sub: "text-rose-900/80", icon: "bg-rose-600" },
        }[tone];
        const chip: Record<Level, [string, string]> = {
          urgent: ["Urgent: customer needs it soon", "bg-rose-600 text-white"],
          escalate: ["Escalate to R&D head", "bg-orange-500 text-white"],
          due: ["Follow up today", "bg-amber-200 text-amber-950"],
          done: ["Done today", "bg-emerald-100 text-emerald-800"],
        };
        return (
          <div className={`overflow-hidden rounded-2xl border-2 shadow-sm ${T.box}`}>
            <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
              <div className="flex items-center gap-3">
                <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl text-xl font-bold text-white ${T.icon}`}>{due.length ? "!" : "✓"}</span>
                <div>
                  <div className={`text-base font-semibold ${T.head}`}>
                    {due.length ? `Follow up with R&D today: ${due.length} part${due.length > 1 ? "s" : ""}` : `All R&D follow-ups done today (${follow.length})`}
                  </div>
                  <div className={`text-xs ${T.sub}`}>
                    {due.length
                      ? [urgent && `${urgent} urgent`, due.filter((f) => f.level === "escalate").length && `${due.filter((f) => f.level === "escalate").length} to escalate`, "all companies", "until our part no. comes"].filter(Boolean).join(" · ")
                      : "Next follow-up tomorrow. Parts stay here until their EBOM is uploaded."}
                  </div>
                </div>
              </div>
              {due.length > 0 && <button className="btn-primary" disabled={pending} onClick={copyMail}>Copy follow-up mail ({due.length}) &amp; mark done</button>}
            </div>
            {due.length > 0 && (
              <div className="max-h-[28rem] divide-y divide-black/5 overflow-auto border-t border-black/5 bg-white/70">
                {due.map((f) => {
                  const { l, need, waiting, level } = f;
                  const k = l.customer_id + "|" + l.customer_part_no;
                  return (
                    <div key={k} className="flex flex-wrap items-center gap-x-5 gap-y-2 px-5 py-3">
                      <div className="min-w-64 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-lg bg-white px-2 py-0.5 font-mono text-sm font-semibold text-slate-900 ring-1 ring-slate-300">{l.customer_part_no}</span>
                          <span className="text-sm font-medium text-slate-800">{custName.get(l.customer_id)}</span>
                          <span className={`chip ${chip[level][1]}`}>{chip[level][0]}</span>
                        </div>
                        <div className="mt-1 text-sm text-slate-700">{l.description || "—"}</div>
                        <div className="mt-0.5 text-xs text-slate-500">
                          With R&amp;D <b className={waiting > 7 ? "text-rose-700" : "text-slate-700"}>{waiting} day{waiting === 1 ? "" : "s"}</b> (sent {l.rnd_sent_on})
                          {" · "}followed up {l.rnd_followups ?? 0}×{l.rnd_followup_on ? `, last ${l.rnd_followup_on}` : ""}
                          {need && <> · customer needs <b className="text-slate-700">{fmt(need.qty)}</b> in {ymLabel(need.ym)}</>}
                        </div>
                        {l.rnd_note && <div className="mt-1 text-xs italic text-slate-600">R&amp;D said: “{l.rnd_note}”</div>}
                      </div>
                      <div className="flex w-full gap-2 sm:w-auto">
                        <input className="input min-w-0 flex-1 py-1.5 text-xs sm:w-56" placeholder="R&D reply (optional)" value={notes[k] ?? ""} onChange={(x) => setNotes({ ...notes, [k]: x.target.value })} onKeyDown={(x) => x.key === "Enter" && followUp([f], `Followed up ${l.customer_part_no}.`)} />
                        <button className="btn shrink-0 border-emerald-300 bg-white text-emerald-800 hover:bg-emerald-50" disabled={pending} onClick={() => followUp([f], `Followed up ${l.customer_part_no}.`)}>Followed up ✓</button>
                      </div>
                      <div className="w-full sm:w-auto">
                        <LinkPicker products={data.products} parts={parts} disabled={pending} desc={l.description ?? ""} onLink={(code, extra) => linkTo(l.customer_id, l.customer_part_no, l.description ?? "", code, extra)} />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })()}

      <div className="card flex flex-wrap items-end gap-3 p-4">
        <label className="space-y-1 text-xs font-medium text-slate-600">
          Customer
          <select className="input block min-w-64" value={cf} onChange={(x) => { setCf(x.target.value); setMf(""); }}>
            <option value="">All customers ({allNew.length + allWaiting.length + allDone.length})</option>
            {data.customers.filter((c) => count(c.id)).map((c) => <option key={c.id} value={c.id}>{c.name} ({count(c.id)})</option>)}
          </select>
        </label>
        <label className="space-y-1 text-xs font-medium text-slate-600">
          Model
          <select className="input block min-w-72 max-w-md" value={mf} onChange={(x) => setMf(x.target.value)}>
            <option value="">All models ({models.length})</option>
            {models.map(([k, m]) => <option key={k} value={k}>{m.label} ({m.n})</option>)}
          </select>
        </label>
        {(cf || mf) && <button className="btn" onClick={() => { setCf(""); setMf(""); }}>Show all</button>}
        <div className="ml-auto space-y-1 text-xs font-medium text-slate-600">
          View
          <div className="flex rounded-xl bg-slate-100 p-1">
            {(["detail", "list"] as const).map((v) => (
              <button key={v} type="button" onClick={() => setView(v)}
                className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${view === v ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800"}`}>
                {v === "detail" ? "▤ Detailed" : "☰ List"}
              </button>
            ))}
          </div>
        </div>
      </div>
      <datalist id="part-list">
        {parts.map((p) => <option key={p.code} value={p.code}>{p.name}</option>)}
      </datalist>
      <datalist id="fg-list">
        {data.products.map((p) => <option key={p.id} value={`${p.code} · ${p.name}`} />)}
      </datalist>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="card p-4"><div className="text-xs font-medium text-slate-500">New: not sent to R&amp;D</div><div className={`mt-1 text-2xl font-bold ${newParts.length ? "text-rose-600" : "text-slate-900"}`}>{newParts.length}</div></div>
        <div className="card p-4"><div className="text-xs font-medium text-slate-500">With R&amp;D (waiting)</div><div className={`mt-1 text-2xl font-bold ${waiting.length ? "text-sky-700" : "text-slate-900"}`}>{waiting.length}</div></div>
        <div className="card p-4"><div className="text-xs font-medium text-slate-500">In development (RFG)</div><div className="mt-1 text-2xl font-bold text-amber-700">{done.filter((f) => fgStage(f.code) === "Development").length}</div></div>
        <div className="card p-4"><div className="text-xs font-medium text-slate-500">Mass production (FG)</div><div className="mt-1 text-2xl font-bold text-brand-700">{done.filter((f) => fgStage(f.code) === "Mass production").length}</div></div>
      </div>

      {view === "list" ? (
        <RndList
          onOpen={(customer_id, name) => { setCf(customer_id); setMf(nm(name)); setView("detail"); }}
          rows={[
            ...newParts.map((n) => {
              const need = firstNeed(n);
              return { tone: "rose", status: n.dev ? "New · development" : "New · not sent", customer_id: n.customer_id, no: n.part, name: n.desc, fg: "", info: need ? `${fmt(need[1])} needed in ${ymLabel(need[0])}` : [...n.where].join(", ") };
            }),
            ...waiting.map((l) => ({ tone: "sky", status: "With R&D", customer_id: l.customer_id, no: l.customer_part_no, name: l.description ?? "", fg: "", info: `sent ${l.rnd_sent_on} · ${days(l.rnd_sent_on!)} days · followed up ${l.rnd_followups ?? 0}×` })),
            ...done.map((f) => ({
              tone: fgStage(f.code) === "Development" ? "amber" : "brand", status: fgStage(f.code), customer_id: doneCust(f),
              no: linksOf(f.id).map((l) => l.customer_part_no).join(", ") || f.customer_part_no || "—", name: f.name, fg: f.code,
              info: f.bom ? `BOM ${f.bom} parts${f.ebom_ref ? " · " + f.ebom_ref : ""}` : "BOM missing",
            })),
          ]}
          custName={custName}
        />
      ) : (
        <>
      {newParts.length > 0 && (
        <div className="overflow-hidden rounded-2xl border border-rose-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 bg-gradient-to-r from-rose-50 to-white px-5 py-4">
            <div className="flex items-center gap-3">
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-rose-100 text-lg font-bold text-rose-700">{newParts.length}</span>
              <div>
                <div className="font-semibold text-rose-900">Customer part{newParts.length > 1 ? "s" : ""} not in our system</div>
                <div className="text-xs text-rose-700/80">From customer schedules. New part: send to R&amp;D. Already exists under another number? Link it on the right.</div>
              </div>
            </div>
            <button className="btn-primary" disabled={pending} onClick={() => sendRnd(newParts)}>Send all {newParts.length} to R&amp;D (copy list)</button>
          </div>
          <div className="max-h-[32rem] divide-y divide-rose-100 overflow-auto">
            {newParts.map((n, i) => {
              const need = firstNeed(n);
              return (
                <div key={n.customer_id + n.part}>
                  {!cf && (i === 0 || newParts[i - 1].customer_id !== n.customer_id) && <div className="bg-rose-50/60 px-5 py-1.5 text-xs font-semibold uppercase tracking-wide text-rose-800">{custName.get(n.customer_id)} · {newParts.filter((x) => x.customer_id === n.customer_id).length}</div>}
                  <div className="flex flex-wrap items-center gap-x-6 gap-y-3 px-5 py-3.5">
                    <div className="min-w-60 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="whitespace-nowrap rounded-lg bg-rose-50 px-2 py-1 font-mono text-sm font-semibold text-rose-700 ring-1 ring-rose-200">{n.part}</span>
                        <span className="text-sm font-medium text-slate-800">{custName.get(n.customer_id)}</span>
                        {n.dev && <span className="chip bg-amber-100 text-amber-800">Development</span>}
                      </div>
                      <div className="mt-1.5 text-sm text-slate-700">{n.desc || <span className="text-slate-400">No description in the mail</span>}</div>
                      <div className="mt-1 text-xs text-slate-500">
                        Delivered to {[...n.where].join(", ")}
                        {need && <> · <b className="text-slate-700">{fmt(need[1])}</b> needed in {ymLabel(need[0])}</>}
                      </div>
                    </div>
                    <div className="flex w-full flex-wrap items-end gap-3 sm:w-auto">
                      <button className="btn border-sky-300 text-sky-800" disabled={pending} onClick={() => sendRnd([n])}>Send to R&amp;D</button>
                      <div>
                        <div className="mb-1 text-[11px] font-medium uppercase tracking-wide text-slate-400">Already exists? Link to our part</div>
                        <LinkPicker products={data.products} parts={parts} disabled={pending} desc={n.desc} onLink={(code, extra) => linkTo(n.customer_id, n.part, n.desc, code, extra)} />
                      </div>
                    </div>
                  </div>
                  <div className="px-5 pb-3">
                    <EbomUpload data={data} fgs={fgs} parts={parts} hasAi={hasAi} pos={pos} target={{ customer_id: n.customer_id, no: n.part }} label="⬆ Upload EBOM" hint={`R&D already sent the EBOM for ${n.part}? Upload it: the FG and BOM are made and linked`} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* waiting */}
      <div className="card overflow-hidden">
        <div className="border-b border-slate-100 px-5 py-4">
          <h2 className="font-semibold text-slate-900">With R&amp;D: waiting for EBOM ({waiting.length})</h2>
          <p className="text-xs text-slate-500">Parts you sent from Customer requirements (new parts and trials). They leave this list when their EBOM is uploaded.</p>
        </div>
        {waiting.length ? (
          <div className="divide-y divide-slate-100">
            {waiting.map((l, i) => (
              <div key={l.customer_id + l.customer_part_no}>
              {(i === 0 || waiting[i - 1].customer_id !== l.customer_id) && <div className="bg-slate-50 px-5 py-1.5 text-xs font-semibold uppercase tracking-wide text-slate-600">{custName.get(l.customer_id)} · {waiting.filter((x) => x.customer_id === l.customer_id).length}</div>}
              <div className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
                <span className="rounded-lg bg-sky-50 px-2 py-1 font-mono text-xs font-semibold text-sky-800 ring-1 ring-sky-200">{l.customer_part_no}</span>
                <div className="min-w-60 flex-1">
                  <div className="font-medium text-slate-900">{l.description || "—"}</div>
                  <div className="text-xs text-slate-500">{custName.get(l.customer_id)} · sent {l.rnd_sent_on} · {days(l.rnd_sent_on!)} days waiting · followed up {l.rnd_followups ?? 0}×{l.rnd_followup_on ? `, last ${l.rnd_followup_on}` : ""}</div>
                  {l.rnd_note && <div className="text-xs italic text-slate-600">R&amp;D said: “{l.rnd_note}”</div>}
                </div>
                <div className="w-full sm:w-auto">
                  <div className="mb-1 text-[11px] font-medium uppercase tracking-wide text-slate-400">R&amp;D mailed the part no.? Add it</div>
                  <LinkPicker products={data.products} parts={parts} disabled={pending} desc={l.description ?? ""} onLink={(code, extra) => linkTo(l.customer_id, l.customer_part_no, l.description ?? "", code, extra)} />
                </div>
                {followOf.get(l.customer_id + "|" + l.customer_part_no)?.level === "done" ? <span className="chip bg-emerald-50 text-emerald-700">Followed up today</span> : <span className="chip bg-amber-50 text-amber-800">Follow-up due</span>}
                <button className="text-xs text-slate-400 hover:text-rose-600 hover:underline" onClick={() => unsend(l.customer_id, l.customer_part_no)}>Remove from R&amp;D list</button>
              </div>
              <div className="px-5 pb-3">
                <EbomUpload data={data} fgs={fgs} parts={parts} hasAi={hasAi} pos={pos} target={{ customer_id: l.customer_id, no: l.customer_part_no }} label="⬆ Upload EBOM" hint={`R&D's Excel (or PDF) for ${l.customer_part_no}`} />
              </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="px-5 py-6 text-sm text-slate-500">Nothing with R&amp;D. Send new parts from <Link className="text-brand-700 underline" href="/requirements">Customer requirements</Link>.</p>
        )}
      </div>

      {/* done */}
      <div className="card overflow-hidden">
        <div className="border-b border-slate-100 px-5 py-4">
          <h2 className="font-semibold text-slate-900">Part no. received from R&amp;D ({done.length})</h2>
          <p className="text-xs text-slate-500">Customer part no. = our FG, with its BOM. Upload a newer EBOM (new revision, or FG code for mass production) to update it.</p>
        </div>
        {done.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs text-slate-500">
                <tr><th className="px-5 py-2">Customer part no.</th><th className="px-3 py-2">Our FG</th><th className="px-3 py-2">Dev. / Prod. no.</th><th className="px-3 py-2 text-right">BOM</th><th className="px-3 py-2">EBOM</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {done.map((f, i) => (
                  <Fragment key={f.id}>
                  {(i === 0 || doneCust(done[i - 1]) !== doneCust(f)) && (
                    <tr><td colSpan={5} className="bg-slate-50 px-5 py-1.5 text-xs font-semibold uppercase tracking-wide text-slate-600">{custName.get(doneCust(f)) ?? f.customer ?? "No customer"} · {done.filter((x) => doneCust(x) === doneCust(f)).length}</td></tr>
                  )}
                  <tr className="border-b-0">
                    <td className="px-5 py-2">
                      {(linksOf(f.id).length ? linksOf(f.id) : [{ customer_id: "", customer_part_no: f.customer_part_no ?? "—" }]).map((l) => (
                        <div key={l.customer_id + l.customer_part_no}><span className="font-mono text-xs">{l.customer_part_no}</span> <span className="text-xs text-slate-500">{custName.get(l.customer_id) ?? f.customer}</span></div>
                      ))}
                    </td>
                    <td className="px-3 py-2"><div className="font-mono text-xs font-semibold">{f.code}</div><div className="text-xs text-slate-600">{f.name}</div><Stage code={f.code} />
                      {removals.filter((r) => r.product_id === f.id).map((r) => (
                        <div key={r.part_code + r.removed_on} className="mt-1 max-w-72 rounded-lg bg-rose-50 px-2 py-1 text-[11px] text-rose-900">
                          🗑 <span className="font-mono">{r.part_code}</span> {r.part_name} deleted {r.removed_on.split("-").reverse().join(".")}: <i>{r.reason}</i>
                        </div>
                      ))}
                    </td>
                    <td className="px-3 py-2 font-mono text-xs text-slate-600">{f.dev_no}<div>{f.prod_no}</div></td>
                    <td className="px-3 py-2 text-right tabular-nums">{f.bom ? `${f.bom} parts` : <span className="chip bg-amber-50 text-amber-800">No BOM yet</span>}</td>
                    <td className="px-3 py-2 text-xs text-slate-500">{f.ebom_ref ?? "Part no. from R&D mail: upload the EBOM for the BOM"}</td>
                  </tr>
                  {linksOf(f.id).map((l) => (
                    <tr key={"po" + l.customer_part_no} className="!border-t-0">
                      <td colSpan={5} className="px-5 pb-3 pt-0">
                        <div className="flex flex-wrap items-start gap-3 rounded-xl bg-slate-50 px-3 py-2">
                          <span className="pt-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Customer PO{linksOf(f.id).length > 1 ? ` · ${l.customer_part_no}` : ""}</span>
                          <div className="min-w-0 flex-1"><PoBox customerId={l.customer_id} custPartNo={l.customer_part_no} pos={posOf(l.customer_id, l.customer_part_no)} hasAi={hasAi} stage={poStage(f.code)} /></div>
                        </div>
                        <div className="mt-2"><EbomUpload data={data} fgs={fgs} parts={parts} hasAi={hasAi} pos={pos} target={{ customer_id: l.customer_id, no: l.customer_part_no }} label="⬆ Upload new EBOM" hint="New revision from R&D" /></div>
                      </td>
                    </tr>
                  ))}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="px-5 py-6 text-sm text-slate-500">No EBOM uploaded yet.</p>
        )}
      </div>
        </>
      )}

      {/* EBOM for a part not in the lists */}
      <div className="card space-y-3 p-4">
        <EbomUpload data={data} fgs={fgs} parts={parts} hasAi={hasAi} pos={pos} target={null} label="⬆ Upload EBOM (other part)" hint="EBOM for a part that is not in the lists above (Excel, or PDF read by AI)" />
      </div>

      {msg && <div className="fixed bottom-4 right-4 z-50 max-w-md rounded-xl bg-slate-900 px-4 py-3 text-sm text-white shadow-lg" onClick={() => setMsg("")}>{msg}</div>}
    </div>
  );
}

type ListRow = { tone: string; status: string; customer_id: string; no: string; name: string; fg: string; info: string };
const TONE: Record<string, string> = { rose: "bg-rose-100 text-rose-700", sky: "bg-sky-100 text-sky-800", amber: "bg-amber-100 text-amber-800", brand: "bg-brand-100 text-brand-800" };

/** Compact view: every part on one line; Details opens it in the detailed view. */
function RndList({ rows, custName, onOpen }: { rows: ListRow[]; custName: Map<string, string>; onOpen: (customer_id: string, name: string) => void }) {
  if (!rows.length) return <div className="card p-6 text-sm text-slate-500">Nothing matches the filter.</div>;
  return (
    <div className="card overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
            <th className="px-4 py-2">Status</th><th className="px-3">Customer</th><th className="px-3">Customer part no.</th><th className="px-3">Part name</th><th className="px-3">Our FG</th><th className="px-3">Need / progress</th><th />
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-t border-slate-100 hover:bg-slate-50">
              <td className="whitespace-nowrap px-4 py-2"><span className={`chip ${TONE[r.tone]}`}>{r.status}</span></td>
              <td className="whitespace-nowrap px-3 text-xs text-slate-700">{custName.get(r.customer_id) ?? "—"}</td>
              <td className="px-3 font-mono text-xs font-semibold">{r.no}</td>
              <td className="px-3 text-slate-800">{r.name || <span className="text-slate-400">—</span>}</td>
              <td className="whitespace-nowrap px-3 font-mono text-xs">{r.fg || <span className="text-slate-400">—</span>}</td>
              <td className="px-3 text-xs text-slate-500">{r.info}</td>
              <td className="px-3 text-right"><button type="button" className="btn whitespace-nowrap py-1 text-xs" onClick={() => onOpen(r.customer_id, r.name)}>Details →</button></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
