"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { deleteRows, saveRows } from "@/app/actions";
import { fmt } from "@/lib/format";

export type Row = { product_id: string; kind: Kind; qty: number; as_on: string };
type Kind = "fg" | "wip" | "wh" | "tr"; // wh: warehouse stock, tr: in transit (SAP "Stock in Transit"): monthly page only
const LABEL = { fg: "FG stock", wip: "WIP (in production)", wh: "Warehouse stock", tr: "In transit" };
const QTY = { fg: "FG qty", wip: "WIP qty", wh: "Warehouse qty", tr: "In-transit qty" };
type P = { id: string; code: string; name: string; customer: string | null; price?: number | null };
export type Remark = { code: string; remark: string; updated_at: string; kind: "note" | "move" | "rfg_add"; due_on: string | null; our_code: string | null };
/** one stock row of a dropped file: its code as written, ours, qty, storage location.
 *  how: same = our code; move = SAP has the FG code, ours is still RFG (taken into the RFG, needs a promise to move);
 *  rfg = the file's RFG code of an FG of ours (taken only when ticked, with a comment) */
type Line = { code: string; our: P | null; qty: number; loc: string; how: "same" | "move" | "rfg" };
type Read = { file: string; col: string | null; lines: Line[] };
const BAD_LOC = /reject|scrap|block/i;
const TRANSIT = "In transit";

const inr = (n: number) => "₹" + Math.round(n).toLocaleString("en-IN");
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
const dmy = (d: string) => d.split("-").reverse().join(".");
const key = (s: string) => s.toUpperCase().replace(/^'/, "").replace(/[^A-Z0-9]/g, "");
const core = (c: string) => key(c).replace(/^R?FG/, ""); // FG-ADT-6153370-LH and RFG-ADT-6153370-LH → ADT6153370LH
const isRfg = (c: string) => /^RFG/.test(key(c));
const DAYS = [1, 2, 3, 4, 5, 7, 10, 15];
const addDays = (n: number) => new Date(Date.parse(today()) + n * 864e5).toISOString().slice(0, 10);
const daysTo = (d: string) => Math.round((Date.parse(d) - Date.parse(today())) / 864e5);

/** monthly: the opening stock for the customer requirement calculation (uploaded ~1st and ~20th), saved as mfg / mwip apart from the daily fg / wip */
export function FgStockView({ products, stock, remarks, poRate = {}, monthly = false }: { products: P[]; stock: Row[]; remarks: Remark[]; poRate?: Record<string, number>; monthly?: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [kind, setKind] = useState<Kind>("fg");
  const [q, setQ] = useState("");
  const [edit, setEdit] = useState<Record<string, string>>({}); // product_id → typed qty
  const [paste, setPaste] = useState<string | null>(null);
  const [msg, setMsg] = useState("");
  const [drag, setDrag] = useState(false);
  const [read, setRead] = useState<Read | null>(null); // last dropped file
  const [locs, setLocs] = useState<Set<string>>(new Set()); // storage locations counted
  const [showMiss, setShowMiss] = useState(false);
  const [addRfg, setAddRfg] = useState<Set<string>>(new Set()); // file RFG codes ticked to add to our FG

  const have = new Map(stock.filter((s) => s.kind === kind).map((s) => [s.product_id, s]));
  const byCode = new Map(products.map((p) => [key(p.code), p]));
  const list = products.filter((p) => !q || `${p.code} ${p.name} ${p.customer ?? ""}`.toLowerCase().includes(q.toLowerCase()));
  const total = [...have.values()].reduce((a, s) => a + Number(s.qty), 0);
  const [rates, setRates] = useState<Record<string, string>>({}); // product_id → typed price
  const priceOf = (p: P) => (p.price != null ? Number(p.price) : poRate[p.id] ?? null); // ours, else the latest customer PO rate
  const byId = new Map(products.map((p) => [p.id, p]));
  // value of each kind of stock: qty × price, and how many FGs with stock have no price yet
  const worth = (k: Kind) => {
    const rows = stock.filter((s) => s.kind === k && byId.has(s.product_id) && Number(s.qty) > 0);
    const priced = rows.filter((s) => priceOf(byId.get(s.product_id)!) != null);
    return { pcs: rows.reduce((a, s) => a + Number(s.qty), 0), value: priced.reduce((a, s) => a + Number(s.qty) * priceOf(byId.get(s.product_id)!)!, 0), noPrice: rows.length - priced.length };
  };
  // prices pasted from Excel: FG code <tab> price, one per line
  const [pp, setPp] = useState<string | null>(null);
  const ppLines = (pp ?? "").split(/\r?\n/).map((l) => l.split(/\t|\s{2,}/).map((c) => c.trim())).filter((c) => c[0]);
  const ppOk = ppLines.map((c) => ({ p: byCode.get(key(c[0])), v: Number((c.at(-1) ?? "").replace(/[₹,\s]/g, "")) })).filter((x) => x.p && ppLines.length && x.v >= 0);
  const ppMiss = ppLines.filter((c) => !byCode.get(key(c[0])) || c.length < 2).map((c) => c[0]);
  const savePrices = () =>
    start(async () => {
      const r = await saveRows("products", [...new Map(ppOk.map((x) => [x.p!.id, { id: x.p!.id, code: x.p!.code, name: x.p!.name, price: x.v }])).values()]);
      setMsg(r.ok ? `Prices saved for ${ppOk.length} FGs${ppMiss.length ? `, ${ppMiss.length} lines not matched` : ""}.` : "Error: " + r.error);
      if (r.ok) { setPp(null); router.refresh(); }
    });
  const savePrice = (p: P, v: string) =>
    start(async () => {
      const r = await saveRows("products", [{ id: p.id, code: p.code, name: p.name, price: v.trim() === "" ? null : Number(v) }]);
      setMsg(r.ok ? `Price saved for ${p.code}.` : "Error: " + r.error);
      if (r.ok) { setRates((x) => { const n = { ...x }; delete n[p.id]; return n; }); router.refresh(); }
    });
  const label = LABEL[kind];
  const age = (d: string) => Math.round((Date.parse(today()) - Date.parse(d)) / 864e5);
  // stock older than 2 days is out of date
  const KINDS: Kind[] = monthly ? ["fg", "wip", "wh", "tr"] : ["fg", "wip"];
  // all kinds of this page added up per FG (the Total qty / Total value columns)
  const qtyByKind = new Map(stock.map((s) => [s.product_id + "|" + s.kind, Number(s.qty)]));
  const qtyOf = (id: string, k: Kind) => qtyByKind.get(id + "|" + k) ?? 0;
  const totQty = (id: string) => KINDS.reduce((a, k) => a + qtyOf(id, k), 0);
  const STALE = monthly ? 21 : 2; // daily: 2 days; monthly (uploaded ~1st and ~20th): 3 weeks
  const stale = (d: string) => age(d) > STALE;
  const nStale = [...have.values()].filter((s) => stale(s.as_on)).length;

  const save = (rows: { product_id: string; qty: number; kind?: Kind }[], done: string) =>
    start(async () => {
      const r = await saveRows("fg_stock", rows.map((x) => ({ ...x, kind: (monthly ? "m" : "") + (x.kind ?? kind), as_on: today(), updated_at: new Date().toISOString() })));
      setMsg(r.ok ? done : "Error: " + r.error);
      if (r.ok) { setEdit({}); setPaste(null); router.refresh(); }
    });

  // the file's rows of the chosen storage locations, added up per FG → the paste box
  const apply = (r: Read, use: Set<string>, add: Set<string> = addRfg) => {
    const sum = new Map<string, number>();
    let n = 0;
    for (const l of r.lines) if (l.our && use.has(l.loc) && (l.how !== "rfg" || add.has(l.code)) && !(monthly && kind !== "tr" && l.loc === TRANSIT)) { sum.set(l.our.code, (sum.get(l.our.code) ?? 0) + l.qty); n++; }
    setLocs(use);
    setAddRfg(add);
    setPaste([...sum].map(([c, q]) => `${c}\t${Math.round(q * 1000) / 1000}`).join("\n"));
    setMsg(sum.size ? `Read ${r.file}: ${n} rows → ${sum.size} FG${sum.size > 1 ? "s" : ""} (rows of the same FG added together${r.col ? `, qty from the "${r.col}" column` : ""}). Check them below, then Save.` : `No FG of ours in the chosen storage locations of ${r.file}.`);
  };

  // SAP MB52 / any Excel or CSV dropped in: rows with an FG code (ours, or an FG code we don't have) and their qty
  const onFile = async (f: File) => {
    setMsg("");
    let rows: unknown[][] = [];
    try {
      if (/\.(xlsx|xlsm)$/i.test(f.name)) {
        const [{ default: ExcelJS }, { sheetToRows }] = await Promise.all([import("exceljs"), import("@/lib/excel-import")]);
        const wb = new ExcelJS.Workbook();
        await wb.xlsx.load(await f.arrayBuffer());
        rows = wb.worksheets.flatMap((ws) => sheetToRows(ws));
      } else if (/\.(csv|txt)$/i.test(f.name)) {
        rows = (await import("@/lib/stock-file")).parseCsv(await f.text());
      } else return setMsg("Drop the stock list as Excel (.xlsx) or CSV.");
    } catch (e) {
      return setMsg("Could not read " + f.name + ": " + String(e));
    }
    const { guessMapping } = await import("@/lib/stock-file");
    const txt = (c: unknown) => String(c ?? "").trim();
    // a heading row names the qty column ("Unrestricted", "Closing qty" ...), the material column and the storage location; without one, the last number in the row
    const h = rows.slice(0, 20).findIndex((r) => guessMapping(r as never).store != null);
    const head = h >= 0 ? rows[h].map(txt) : [];
    const m = h >= 0 ? guessMapping(rows[h] as never) : {};
    const locCol = [/descr.*stor|stor.*desc/i, /storage\s*loc|^sloc$/i].map((re) => head.findIndex((x) => re.test(x))).find((i) => i >= 0);
    // SAP MB52 "Stock in Transit" (else a transit qty column, not its value): taken as its own location "In transit"
    const transitCol = [/stock\s*in\s*transit/i, /transit/i].map((re) => head.findIndex((x) => re.test(x) && !/value|amount|₹/i.test(x))).find((i) => i >= 0 && i !== m.store);
    const numOf = (c: unknown) => (typeof c === "number" ? c : Number(txt(c).replace(/,/g, "")));
    const lines: Line[] = [];
    for (const r of rows.slice(h + 1)) {
      let code = m.code != null ? txt(r[m.code]) : r.map(txt).find((c) => byCode.has(key(c))) ?? "";
      if (!code) continue;
      let our = byCode.get(key(code)) ?? null;
      let how: Line["how"] = "same";
      // a code we don't have counts only if it is an FG: FG… / RFG… or SAP material type ZFG… / FERT
      if (!our && !(/^R?FG/i.test(code) || r.some((c) => /^(Z?S?FG\w*|FERT)$/i.test(txt(c))))) continue;
      if (our) code = our.code;
      else {
        // same part under the other code: FG in SAP but RFG with us (move), or RFG in SAP while ours is FG (rfg)
        const alt = core(code) ? products.find((p) => core(p.code) === core(code)) : undefined;
        if (alt && !isRfg(code) && isRfg(alt.code)) [our, how] = [alt, "move"];
        if (alt && isRfg(code) && !isRfg(alt.code)) [our, how] = [alt, "rfg"];
      }
      const qty = m.store != null ? numOf(r[m.store]) : r.map(numOf).filter((n, i) => txt(r[i]) !== "" && Number.isFinite(n)).at(-1);
      if (qty == null || !Number.isFinite(qty)) continue;
      // without a storage location column, a row saying rejection / scrap / blocked is left out
      const loc = locCol != null ? txt(r[locCol]) || "(blank)" : r.some((c) => typeof c === "string" && BAD_LOC.test(c)) ? "Rejection / blocked" : "";
      lines.push({ code, our, qty, loc, how });
      const t = transitCol != null ? numOf(r[transitCol]) : 0;
      if (t > 0 && !BAD_LOC.test(loc)) lines.push({ code, our, qty: t, loc: TRANSIT, how });
    }
    if (!lines.length) return setMsg(`No FG code found in ${f.name}.`);
    const r: Read = { file: f.name, col: m.store != null ? head[m.store] : null, lines };
    const all = [...new Set(lines.map((l) => l.loc))];
    // FG stock = the Despatch store only (not Pre Despatch, production, quality, rejection); WIP: all but rejection
    const despatch = all.filter((x) => /^(despatch|dispatch)$/i.test(x));
    const use = new Set(
      monthly && kind === "tr" ? all.filter((x) => x === TRANSIT)
      : kind === "fg" && despatch.length ? [...despatch, ...all.filter((x) => x === TRANSIT)]
      : all.filter((x) => !BAD_LOC.test(x)),
    );
    apply(r, use, new Set());
    setRead(r);
    if (lines.some((l) => use.has(l.loc) && l.qty && (!l.our || l.how !== "same"))) setShowMiss(true);
  };

  // FG codes in the file that we don't have: what our system calls them (FG… ↔ RFG…), qty left out, remark
  const remarkOf = new Map(remarks.map((x) => [key(x.code), x]));
  const group = (how: Line["how"]) => {
    const g = new Map<string, { code: string; our: P; qty: number }>();
    for (const l of read?.lines ?? []) if (l.our && l.how === how && locs.has(l.loc)) g.set(l.code, { code: l.code, our: l.our, qty: (g.get(l.code)?.qty ?? 0) + l.qty });
    return [...g.values()].filter((x) => x.qty > 0).sort((a, b) => b.qty - a.qty);
  };
  const moves = group("move"); // taken into our RFG: each needs a promise to change RFG → FG
  const needPromise = moves.filter((x) => !remarkOf.get(key(x.code))?.due_on);
  const fgQtyOf = (id: string) => (read?.lines ?? []).filter((l) => l.our?.id === id && l.how === "same" && locs.has(l.loc)).reduce((a, l) => a + l.qty, 0);
  const rfgs = group("rfg").map((x) => ({ ...x, fgQty: fgQtyOf(x.our.id) })); // RFG stock of an FG of ours: only when ticked
  const missing = read
    ? [...read.lines.filter((l) => !l.our).reduce((mm, l) => mm.set(l.code, (mm.get(l.code) ?? 0) + (locs.has(l.loc) ? l.qty : 0)), new Map<string, number>())].map(([code, qty]) => ({
        code, qty, ours: products.find((p) => core(p.code) === core(code) && core(code) !== ""),
      })).sort((a, b) => b.qty - a.qty) // biggest qty left out first
    : [];
  const saveRemark = (code: string, remark: string, extra: Partial<Remark> = {}) =>
    start(async () => {
      const r = remark.trim() ? await saveRows("stock_remarks", [{ code, remark: remark.trim(), kind: "note", due_on: null, our_code: null, ...extra, updated_at: new Date().toISOString() }]) : await deleteRows("stock_remarks", [{ code }]);
      setMsg(r.ok ? (remark.trim() ? `Saved for ${code}.` : `Removed for ${code}.`) : "Error: " + r.error);
      if (r.ok) router.refresh();
    });
  const promises = remarks.filter((x) => x.kind === "move" && x.due_on).sort((a, b) => a.due_on!.localeCompare(b.due_on!));

  const fileTransit = new Map<string, { p: P; qty: number }>();
  if (monthly && kind !== "tr" && read && locs.has(TRANSIT))
    for (const l of read.lines) if (l.our && l.loc === TRANSIT && (l.how !== "rfg" || addRfg.has(l.code))) fileTransit.set(l.our.id, { p: l.our, qty: (fileTransit.get(l.our.id)?.qty ?? 0) + l.qty });
  const transitRows = fileTransit.size
    ? [...[...fileTransit].map(([id, x]) => ({ product_id: id, qty: x.qty, kind: "tr" as Kind })),
       ...stock.filter((s) => s.kind === "tr" && Number(s.qty) > 0 && !fileTransit.has(s.product_id)).map((s) => ({ product_id: s.product_id, qty: 0, kind: "tr" as Kind }))]
    : [];
  // the same FG in transit and at the warehouse: once the warehouse has it, SAP may still show it in transit (GR not yet done)
  const whQty = new Map(stock.filter((s) => s.kind === "wh" && Number(s.qty) > 0).map((s) => [s.product_id, Number(s.qty)]));
  const twice = monthly ? stock.filter((s) => s.kind === "tr" && Number(s.qty) > 0 && whQty.has(s.product_id)).map((s) => ({ p: byId.get(s.product_id), tr: Number(s.qty), wh: whQty.get(s.product_id)! })).filter((x) => x.p) : [];

  const changed = Object.entries(edit).filter(([id, v]) => v.trim() !== "" && Number(v) !== Number(have.get(id)?.qty ?? NaN));
  const bad = changed.filter(([, v]) => !(Number(v) >= 0));

  // pasted from Excel: FG code <tab> qty, one per line
  const pasted = (paste ?? "").split(/\r?\n/).map((l) => l.split(/\t|\s{2,}/).map((c) => c.trim())).filter((c) => c[0]);
  const found = pasted.map((c) => ({ c, p: byCode.get(key(c[0])), qty: Number((c[c.length - 1] ?? "").replace(/,/g, "")) }));
  const okLines = found.filter((f) => f.p && f.c.length > 1 && f.qty >= 0);
  const okSum = new Map<string, (typeof okLines)[number]>();
  okLines.forEach((f) => okSum.set(f.p!.id, { ...f, qty: (okSum.get(f.p!.id)?.qty ?? 0) + f.qty }));
  const ok = [...okSum.values()]; // one per FG: repeated lines added together
  const dup = okLines.length - ok.length;
  const miss = found.filter((f) => !okLines.includes(f));

  return (
    <div className="space-y-4">
      {promises.length > 0 && (
        <div className="space-y-1.5 rounded-2xl border-2 border-rose-300 bg-rose-50 p-3">
          <div className="text-sm font-bold text-rose-800">⏰ Promised: change RFG → FG ({promises.length})</div>
          {promises.map((x) => {
            const d = daysTo(x.due_on!);
            const done = !!byCode.get(key(x.code)); // our code is now the FG code of SAP
            return (
              <div key={x.code} className={`flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg px-3 py-1.5 text-sm ${done ? "bg-emerald-50 text-emerald-800" : d < 0 ? "bg-rose-600 text-white" : "bg-white text-rose-800 ring-1 ring-rose-200"}`}>
                <b className="font-mono">{x.our_code}</b> → <b className="font-mono">{x.code}</b>
                <span>{done ? "✓ done: the FG code is in our system now" : d < 0 ? `OVERDUE by ${-d} day${d === -1 ? "" : "s"} (was due ${dmy(x.due_on!)})` : d === 0 ? "due TODAY" : `in ${d} day${d === 1 ? "" : "s"} · by ${dmy(x.due_on!)}`}</span>
                <span className={`min-w-0 flex-1 truncate text-xs ${done || d < 0 ? "" : "text-rose-700"}`} title={x.remark}>“{x.remark}”</span>
                <button type="button" className={`rounded-md px-2 py-0.5 text-xs font-semibold ring-1 ${d < 0 && !done ? "ring-white/60 hover:bg-rose-700" : "ring-current hover:bg-white/60"}`} disabled={pending} onClick={() => saveRemark(x.code, "")}>
                  {done ? "Remove" : "Done ✓"}
                </button>
              </div>
            );
          })}
        </div>
      )}
      <div className={`grid gap-3 ${monthly ? "sm:grid-cols-3 lg:grid-cols-5" : "sm:grid-cols-3"}`}>
        {KINDS.map((k) => {
          const w = worth(k);
          return (
            <button key={k} type="button" onClick={() => setKind(k)} className={`card p-4 text-left ${kind === k ? "ring-2 ring-emerald-600" : ""}`}>
              <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">{LABEL[k]} value</div>
              <div className="mt-1 text-2xl font-bold tabular-nums text-slate-900">{inr(w.value)}</div>
              <div className="text-xs text-slate-500">{fmt(w.pcs)} pcs{w.noPrice > 0 && <span className="font-semibold text-amber-700"> · ⚠ {w.noPrice} FG{w.noPrice > 1 ? "s" : ""} without a price (not counted)</span>}</div>
            </button>
          );
        })}
        {(() => {
          const all = KINDS.map(worth);
          const miss = all.reduce((a, w) => a + w.noPrice, 0);
          return (
            <div className="card bg-brand-800 p-4 text-white">
              <div className="text-xs font-semibold uppercase tracking-wide text-white/70">Total stock value</div>
              <div className="mt-1 text-2xl font-bold tabular-nums">{inr(all.reduce((a, w) => a + w.value, 0))}</div>
              <div className="text-xs text-white/70">{fmt(all.reduce((a, w) => a + w.pcs, 0))} pcs · {monthly ? "FG + WIP + Warehouse + In transit" : "FG + WIP"}{miss > 0 && <span className="font-semibold text-amber-300"> · ⚠ {miss} without a price</span>}</div>
            </div>
          );
        })()}
      </div>
      {twice.length > 0 && (
        <div className="rounded-2xl border-2 border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          <div className="font-bold">⚠ Counted twice? {twice.length} FG{twice.length > 1 ? "s are" : " is"} both in transit and at the warehouse</div>
          <p className="text-xs">If the warehouse has already received this stock, SAP may still show it in transit (GR not done yet). Then set its qty to 0 in the In transit tab.</p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {twice.map((x) => <span key={x.p!.id} className="chip bg-white text-amber-900 ring-1 ring-amber-200"><b className="font-mono">{x.p!.code}</b>&nbsp;in transit {fmt(x.tr)} · warehouse {fmt(x.wh)}</span>)}
          </div>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {KINDS.map((k) => (
          <button key={k} type="button" onClick={() => { setKind(k); setEdit({}); setPaste(null); setRead(null); setMsg(""); }}
            className={`rounded-xl px-4 py-2 text-sm font-semibold ${kind === k ? "bg-brand-800 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50"}`}>
            {{ fg: "FG · ready", wip: "WIP · work in process", wh: "Warehouse stock", tr: "🚚 In transit" }[k]}
          </button>
        ))}
        <span className="ml-2 text-sm text-slate-500">{label}: <b className="text-slate-900">{fmt(total)}</b> pcs in {have.size} FG{have.size === 1 ? "" : "s"}</span>
        {nStale > 0 && <span className="chip bg-amber-100 text-amber-800">⚠ {nStale} out of date (older than {monthly ? "3 weeks" : "2 days"})</span>}
      </div>

      <div
        className={"card space-y-3 p-4 transition " + (drag ? "ring-4 ring-brand-400" : "")}
        onDragOver={(e) => { if ([...e.dataTransfer.types].includes("Files")) { e.preventDefault(); setDrag(true); } }}
        onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDrag(false); }}
        onDrop={(e) => { setDrag(false); const f = e.dataTransfer.files[0]; if (f) { e.preventDefault(); onFile(f); } }}
      >
        {drag && <div className="rounded-lg bg-brand-600 px-3 py-2 text-center text-sm font-semibold text-white">Drop the {label} Excel / CSV here</div>}
        <div className="flex flex-wrap items-end gap-3">
          <label className="space-y-1 text-xs font-medium text-slate-600">Search
            <input className="input block w-72" placeholder="FG code, name, customer…" value={q} onChange={(e) => setQ(e.target.value)} />
          </label>
          <button type="button" className="btn" onClick={() => setPaste(paste === null ? "" : null)}>📋 Paste from Excel</button>
          <button type="button" className="btn" onClick={() => setPp(pp === null ? "" : null)}>₹ Paste prices</button>
          <span className="self-center text-xs text-slate-400">or drag and drop the Excel / CSV here</span>
          {changed.length > 0 && (
            <button type="button" className="btn-primary" disabled={pending || bad.length > 0}
              onClick={() => save(changed.map(([product_id, v]) => ({ product_id, qty: Number(v) })), `Saved ${label} for ${changed.length} FG${changed.length > 1 ? "s" : ""}.`)}>
              Save {changed.length} change{changed.length > 1 ? "s" : ""}
            </button>
          )}
          {changed.length > 0 && <button type="button" className="btn" onClick={() => setEdit({})}>Cancel</button>}
        </div>
        {msg && <div className="rounded-lg bg-slate-900 px-3 py-2 text-xs text-white" onClick={() => setMsg("")}>{msg}</div>}

        {pp !== null && (
          <div className="space-y-2 rounded-xl bg-slate-50 p-3">
            <p className="text-sm text-slate-600">Copy two columns from Excel, <b>FG code</b> and <b>price per pc (₹)</b>, and paste here. A blank FG keeps its old price.</p>
            <textarea className="input h-32 w-full font-mono text-xs" value={pp} onChange={(e) => setPp(e.target.value)} placeholder={"FG-TM-E2TV11044\t132.07\nFG-ADT-6153370-RH\t52.50"} />
            {ppLines.length > 0 && (
              <p className="text-xs text-slate-600"><b>{ppOk.length}</b> FG prices found{ppMiss.length > 0 && <span className="font-semibold text-amber-700"> · not matched: {ppMiss.slice(0, 8).join(", ")}{ppMiss.length > 8 ? " …" : ""}</span>}</p>
            )}
            <button type="button" className="btn-primary" disabled={pending || !ppOk.length} onClick={savePrices}>Save {ppOk.length} prices</button>
          </div>
        )}
        {paste !== null && read && (() => {
          const byLoc = new Map<string, { n: number; qty: number }>();
          read.lines.filter((l) => l.our).forEach((l) => byLoc.set(l.loc, { n: (byLoc.get(l.loc)?.n ?? 0) + 1, qty: (byLoc.get(l.loc)?.qty ?? 0) + l.qty }));
          return (
            <div className="space-y-2 rounded-xl bg-indigo-50/60 p-3 ring-1 ring-indigo-100">
              {byLoc.size > 1 || !byLoc.has("") ? (
                <>
                  <div className="text-xs font-semibold text-slate-700">Storage locations counted as {label} <span className="font-normal text-slate-500">(tick / untick: the list below changes)</span></div>
                  <div className="flex flex-wrap gap-2">
                    {[...byLoc].sort((a, b) => b[1].qty - a[1].qty).map(([loc, v]) => (
                      <label key={loc} className={`flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs ring-1 ${locs.has(loc) ? "bg-white font-semibold text-slate-900 ring-brand-400" : "bg-slate-100 text-slate-500 ring-slate-200 line-through"}`}>
                        <input type="checkbox" checked={locs.has(loc)} onChange={() => { const n = new Set(locs); if (n.has(loc)) n.delete(loc); else n.add(loc); apply(read, n); }} />
                        {loc || "(no location)"} · {fmt(v.qty)} pcs · {v.n} rows
                      </label>
                    ))}
                  </div>
                </>
              ) : null}
              {moves.length + rfgs.length + missing.length > 0 && (
                <button type="button" className="chip bg-rose-100 text-rose-800 ring-1 ring-rose-200 hover:bg-rose-200" onClick={() => setShowMiss(true)}>
                  ⚠ Check {[moves.length && `${moves.length} FG in SAP / RFG with us`, rfgs.length && `${rfgs.length} RFG stock also available`, missing.length && `${missing.length} not in our system`].filter(Boolean).join(" · ")}
                </button>
              )}
            </div>
          );
        })()}
        {paste !== null && (
          <div className="space-y-2 rounded-xl bg-slate-50 p-3">
            <div className="text-xs text-slate-600"><b>Drag and drop the Excel / CSV file here</b>, or copy two columns from Excel, <b>FG code</b> and <b>{QTY[kind]}</b>, and paste here. FGs not in the list keep their qty.</div>
            <textarea className="input h-32 w-full font-mono text-xs" value={paste} onChange={(e) => setPaste(e.target.value)} placeholder={"FG-TM-E2TV11044\t1200\nFG-TM-E2TV19089\t850"} />
            {pasted.length > 0 && (
              <div className="text-xs">
                <b className="text-brand-700">{ok.length} FG found</b>{dup > 0 && <span className="text-slate-500"> ({okLines.length} lines, repeated FGs added together)</span>}
                {miss.length > 0 && <span className="text-rose-700"> · {miss.length} not matched: {miss.map((m) => m.c.join(" ")).join(" | ")}</span>}
              </div>
            )}
            {fileTransit.size > 0 && (
              <p className="rounded-lg bg-sky-50 px-3 py-2 text-xs text-sky-900 ring-1 ring-sky-200">
                🚚 <b>In transit</b> in this file: <b>{fmt([...fileTransit.values()].reduce((a, x) => a + x.qty, 0))} pcs</b> of {fileTransit.size} FG{fileTransit.size > 1 ? "s" : ""} ({[...fileTransit.values()].slice(0, 4).map((x) => `${x.p.code} ${fmt(x.qty)}`).join(", ")}{fileTransit.size > 4 ? " …" : ""}). Saved to the <b>In transit</b> tab with the same Save, not into {label}. Untick &quot;In transit&quot; above to leave it out.
              </p>
            )}
            {needPromise.length > 0 && (
              <button type="button" className="block text-left text-xs font-semibold text-rose-700 underline" onClick={() => setShowMiss(true)}>
                ⛔ {needPromise.length} part{needPromise.length > 1 ? "s are" : " is"} FG in SAP but RFG with us: give the date you will change RFG → FG before saving
              </button>
            )}
            <button type="button" className="btn-primary" disabled={pending || !ok.length || needPromise.length > 0}
              onClick={() => save([...ok.map((f) => ({ product_id: f.p!.id, qty: f.qty })), ...transitRows], `Saved ${label} for ${ok.length} FGs from Excel${miss.length ? `, ${miss.length} not matched` : ""}${fileTransit.size ? `, and In transit for ${fileTransit.size} FGs` : ""}.`)}>
              Save {ok.length} from Excel{fileTransit.size ? ` + ${fileTransit.size} in transit` : ""}
            </button>
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-slate-500"><th className="py-2 pr-3">FG code</th><th className="pr-3">Name</th><th className="pr-3">Customer</th><th className="pr-3 text-right">{QTY[kind]}</th><th className="pr-3 text-right">Price ₹ / pc</th><th className="pr-3 text-right">Value ₹</th>
              <th className="border-l border-slate-200 bg-slate-50 px-3 text-right" title={KINDS.map((k) => LABEL[k]).join(" + ")}>Total qty</th>
              <th className="bg-slate-50 pr-3 text-right" title={KINDS.map((k) => LABEL[k]).join(" + ")}>Total value ₹</th></tr></thead>
            <tbody>
              {list.map((p) => {
                const s = have.get(p.id);
                const v = edit[p.id] ?? (s ? String(s.qty) : "");
                const dirty = p.id in edit && v !== (s ? String(s.qty) : "");
                return (
                  <tr key={p.id} className="border-t border-slate-100">
                    <td className="py-1.5 pr-3 font-mono text-xs font-semibold">{p.code}</td>
                    <td className="pr-3 text-xs text-slate-700">{p.name}</td>
                    <td className="pr-3 text-xs text-slate-500">{p.customer}</td>
                    <td className="pr-3 text-right">
                      <input inputMode="numeric" className={`input w-28 text-right tabular-nums ${dirty ? "ring-2 ring-amber-300" : ""} ${dirty && !(Number(v) >= 0) ? "ring-rose-400" : ""}`} value={v} placeholder="0"
                        onChange={(e) => setEdit({ ...edit, [p.id]: e.target.value })} />
                    </td>
                    <td className="pr-3 text-right">
                      <input inputMode="decimal" className={`input w-24 text-right tabular-nums ${p.id in rates ? "ring-2 ring-amber-300" : ""}`} placeholder="—"
                        title={p.price == null && poRate[p.id] != null ? "From the latest customer PO" : "Our price per pc: type and press Enter"}
                        value={rates[p.id] ?? (priceOf(p) ?? "").toString()} onChange={(e) => setRates({ ...rates, [p.id]: e.target.value })}
                        onKeyDown={(e) => { if (e.key === "Enter" && p.id in rates && (rates[p.id].trim() === "" || Number(rates[p.id]) >= 0)) savePrice(p, rates[p.id]); }}
                        onBlur={() => { if (p.id in rates && (rates[p.id].trim() === "" || Number(rates[p.id]) >= 0)) savePrice(p, rates[p.id]); }} />
                    </td>
                    <td className="pr-3 text-right tabular-nums">
                      {s && priceOf(p) != null ? <span className="font-semibold text-slate-800">{inr(Number(s.qty) * priceOf(p)!)}</span> : <span className="text-slate-300">—</span>}
                      {s && stale(s.as_on) && <div className="text-[10px] font-semibold text-amber-700" title={"Stock as on " + dmy(s.as_on)}>⚠ {dmy(s.as_on)}</div>}
                    </td>
                    <td className="border-l border-slate-200 bg-slate-50 px-3 text-right font-semibold tabular-nums text-slate-800" title={KINDS.map((k) => `${LABEL[k]}: ${fmt(qtyOf(p.id, k))}`).join("\n")}>
                      {totQty(p.id) ? fmt(totQty(p.id)) : <span className="font-normal text-slate-300">—</span>}
                    </td>
                    <td className="bg-slate-50 pr-3 text-right font-semibold tabular-nums text-slate-900">
                      {totQty(p.id) && priceOf(p) != null ? inr(totQty(p.id) * priceOf(p)!) : <span className="font-normal text-slate-300">—</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-slate-300 font-semibold">
                <td className="py-2 pr-3" colSpan={3}>Total{q ? " (search result)" : ""}: {list.filter((p) => totQty(p.id)).length} FGs with stock</td>
                <td className="pr-3 text-right tabular-nums">{fmt(list.reduce((a, p) => a + Number(have.get(p.id)?.qty ?? 0), 0))}</td>
                <td />
                <td className="pr-3 text-right tabular-nums">{inr(list.reduce((a, p) => a + Number(have.get(p.id)?.qty ?? 0) * (priceOf(p) ?? 0), 0))}</td>
                <td className="border-l border-slate-200 bg-slate-50 px-3 text-right tabular-nums">{fmt(list.reduce((a, p) => a + totQty(p.id), 0))}</td>
                <td className="bg-slate-50 pr-3 text-right tabular-nums text-brand-800">{inr(list.reduce((a, p) => a + totQty(p.id) * (priceOf(p) ?? 0), 0))}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
      {remarks.some((x) => x.kind !== "move") && (
        <div className="card p-4">
          <h2 className="mb-2 font-semibold text-slate-900">Remarks on stock-file codes</h2>
          <div className="space-y-1.5">
            {remarks.filter((x) => x.kind !== "move").map((x) => (
              <div key={x.code} className="flex flex-wrap items-center gap-3 text-sm">
                <span className="w-56 font-mono text-xs font-semibold">{x.code}{x.kind === "rfg_add" && <span className="ml-1 chip bg-amber-100 text-amber-800">RFG added to {x.our_code}</span>}</span>
                <RemarkBox key={x.remark} code={x.code} value={x.remark} disabled={pending} onSave={saveRemark} />
                <span className="text-xs text-slate-400">{new Date(x.updated_at).toLocaleDateString("en-GB", { timeZone: "Asia/Kolkata" }).replace(/\//g, ".")}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {showMiss && moves.length + rfgs.length + missing.length > 0 && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 p-4" onClick={() => setShowMiss(false)}>
          <div className="max-h-[88vh] w-full max-w-5xl space-y-5 overflow-auto rounded-2xl bg-white p-5 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3">
              <h2 className="text-lg font-semibold text-slate-900">Check the FG codes of {read?.file}</h2>
              <button type="button" className="btn" onClick={() => setShowMiss(false)}>Close</button>
            </div>

            {moves.length > 0 && (
              <section>
                <h3 className="font-semibold text-rose-800">⛔ {moves.length} part{moves.length > 1 ? "s are" : " is"} FG in SAP, but RFG (development) with us</h3>
                <p className="text-sm text-slate-500">Their stock <b>is taken into our RFG</b>. Promise when you will change our code RFG → FG (R&amp;D page): it shows in red at the top of this page until done. Save is blocked until each has a date.</p>
                <table className="mt-2 w-full text-sm">
                  <thead><tr className="border-b text-left text-xs text-slate-500"><th className="py-2 pr-3">Code in SAP</th><th className="pr-3 text-right">Qty taken</th><th className="pr-3">Ours (taken into)</th><th>I will change it to FG in…</th></tr></thead>
                  <tbody>
                    {moves.map((x) => {
                      const p = remarkOf.get(key(x.code));
                      return (
                        <tr key={x.code} className="border-b border-slate-100 align-top">
                          <td className="py-2 pr-3 font-mono text-xs font-semibold">{x.code}</td>
                          <td className="py-2 pr-3 text-right tabular-nums">{fmt(x.qty)}</td>
                          <td className="py-2 pr-3 text-xs"><b className="font-mono">{x.our.code}</b> <span className="chip bg-amber-100 text-amber-800">Development</span><div className="text-slate-500">{x.our.name}</div></td>
                          <td className="py-2">
                            <PromiseBox key={p?.updated_at ?? ""} current={p?.kind === "move" ? p : undefined} disabled={pending}
                              onSave={(days, note) => saveRemark(x.code, note.trim() || `I will change ${x.our.code} to FG in ${days} days`, { kind: "move", due_on: addDays(days), our_code: x.our.code })} />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </section>
            )}

            {rfgs.length > 0 && (
              <section>
                <h3 className="font-semibold text-amber-800">⚠ {rfgs.length} FG{rfgs.length > 1 ? "s have" : " has"} RFG stock available too</h3>
                <p className="text-sm text-slate-500">Only the FG stock is taken. RFG (development, before PPAP) goes to the customer only with their approval / deviation: to add it, write why and tick.</p>
                <table className="mt-2 w-full text-sm">
                  <thead><tr className="border-b text-left text-xs text-slate-500"><th className="py-2 pr-3">Our FG</th><th className="pr-3 text-right">FG stock</th><th className="pr-3">RFG code in SAP</th><th className="pr-3 text-right">RFG stock</th><th>Add RFG to FG (comment compulsory)</th></tr></thead>
                  <tbody>
                    {rfgs.map((x) => {
                      const c = remarkOf.get(key(x.code));
                      return (
                        <tr key={x.code} className="border-b border-slate-100 align-top">
                          <td className="py-2 pr-3 text-xs"><b className="font-mono">{x.our.code}</b><div className="text-slate-500">{x.our.name}</div></td>
                          <td className="py-2 pr-3 text-right tabular-nums">{fmt(x.fgQty)}</td>
                          <td className="py-2 pr-3 font-mono text-xs font-semibold">{x.code}</td>
                          <td className="py-2 pr-3 text-right font-semibold tabular-nums text-amber-700">{fmt(x.qty)}</td>
                          <td className="py-2">
                            <AddRfg key={c?.updated_at ?? ""} comment={c?.kind === "rfg_add" ? c.remark : ""} on={addRfg.has(x.code)} disabled={pending}
                              onChange={(on, comment) => {
                                const n = new Set(addRfg);
                                if (on) n.add(x.code); else n.delete(x.code);
                                if (read) apply(read, locs, n);
                                if (on && comment !== (c?.remark ?? "")) saveRemark(x.code, comment, { kind: "rfg_add", our_code: x.our.code });
                              }} />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </section>
            )}

            {missing.length > 0 && (
              <section>
                <h3 className="font-semibold text-slate-900">{missing.length} FG code{missing.length > 1 ? "s" : ""} not in our system</h3>
                <p className="text-sm text-slate-500">Their qty is <b>not</b> taken into {label}.</p>
                <table className="mt-2 w-full text-sm">
                  <thead><tr className="border-b text-left text-xs text-slate-500"><th className="py-2 pr-3">Code in the file</th><th className="pr-3 text-right">Qty left out</th><th>Remark</th></tr></thead>
                  <tbody>
                    {missing.map((x) => (
                      <tr key={x.code} className="border-b border-slate-100 align-top">
                        <td className="py-2 pr-3 font-mono text-xs font-semibold">{x.code}</td>
                        <td className="py-2 pr-3 text-right tabular-nums">{fmt(x.qty)}</td>
                        <td className="py-2"><RemarkBox key={remarkOf.get(key(x.code))?.remark ?? ""} code={x.code} value={remarkOf.get(key(x.code))?.remark ?? ""} disabled={pending} onSave={saveRemark} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/** A remark with its own Save (empty + Save removes it). */
function RemarkBox({ code, value, disabled, onSave }: { code: string; value: string; disabled?: boolean; onSave: (code: string, remark: string) => void }) {
  const [v, setV] = useState(value);
  return (
    <div className="flex min-w-0 flex-1 gap-2">
      <input className="input min-w-0 flex-1 py-1 text-xs" placeholder="e.g. moved to mass production, change RFG → FG" value={v} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => e.key === "Enter" && v !== value && onSave(code, v)} />
      <button type="button" className="btn py-1 text-xs" disabled={disabled || v === value} onClick={() => onSave(code, v)}>Save</button>
    </div>
  );
}

/** The promise for a part that is FG in SAP but RFG with us: days (dropdown) + a small own comment. */
function PromiseBox({ current, disabled, onSave }: { current?: Remark; disabled?: boolean; onSave: (days: number, note: string) => void }) {
  const [days, setDays] = useState(4);
  const [note, setNote] = useState("");
  const [open, setOpen] = useState(!current);
  if (!open && current)
    return (
      <div className="text-xs">
        <span className="font-semibold text-rose-700">by {dmy(current.due_on!)} ({daysTo(current.due_on!) < 0 ? `overdue ${-daysTo(current.due_on!)} days` : `${daysTo(current.due_on!)} days left`})</span>
        <span className="text-slate-500"> · “{current.remark}”</span> <button type="button" className="underline" onClick={() => setOpen(true)}>change</button>
      </div>
    );
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs">
      <select className="input w-24 py-0.5 text-xs" value={days} onChange={(e) => setDays(Number(e.target.value))}>
        {DAYS.map((d) => <option key={d} value={d}>{d} day{d > 1 ? "s" : ""}</option>)}
      </select>
      <input className="input w-36 py-0.5 text-[11px]" placeholder="own comment (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
      <button type="button" className="btn-primary py-0.5 text-xs" disabled={disabled} onClick={() => onSave(days, note)}>Promise</button>
    </div>
  );
}

/** Tick to add a part's RFG stock to its FG: only with a comment (why: customer approval, deviation no. ...). */
function AddRfg({ comment, on, disabled, onChange }: { comment: string; on: boolean; disabled?: boolean; onChange: (on: boolean, comment: string) => void }) {
  const [c, setC] = useState(comment);
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs">
      <input className="input w-56 py-0.5 text-xs" placeholder="Why? e.g. customer deviation no. 123" value={c} onChange={(e) => setC(e.target.value)} disabled={on} />
      <label className={`flex items-center gap-1 rounded-md px-2 py-1 font-semibold ring-1 ${on ? "bg-amber-100 text-amber-900 ring-amber-300" : "text-slate-600 ring-slate-200"} ${!c.trim() && !on ? "opacity-50" : ""}`}>
        <input type="checkbox" checked={on} disabled={disabled || (!c.trim() && !on)} onChange={(e) => onChange(e.target.checked, c.trim())} /> Add RFG to FG
      </label>
    </div>
  );
}
