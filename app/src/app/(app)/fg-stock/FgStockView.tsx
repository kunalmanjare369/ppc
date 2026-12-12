"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveRows } from "@/app/actions";
import { fmt } from "@/lib/format";

export type Row = { product_id: string; kind: "fg" | "wip"; qty: number; as_on: string };
type P = { id: string; code: string; name: string; customer: string | null };

const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
const dmy = (d: string) => d.split("-").reverse().join(".");
const key = (s: string) => s.toUpperCase().replace(/^'/, "").replace(/[^A-Z0-9]/g, "");

export function FgStockView({ products, stock }: { products: P[]; stock: Row[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [kind, setKind] = useState<"fg" | "wip">("fg");
  const [q, setQ] = useState("");
  const [edit, setEdit] = useState<Record<string, string>>({}); // product_id → typed qty
  const [paste, setPaste] = useState<string | null>(null);
  const [msg, setMsg] = useState("");
  const [drag, setDrag] = useState(false);

  const have = new Map(stock.filter((s) => s.kind === kind).map((s) => [s.product_id, s]));
  const byCode = new Map(products.map((p) => [key(p.code), p]));
  const list = products.filter((p) => !q || `${p.code} ${p.name} ${p.customer ?? ""}`.toLowerCase().includes(q.toLowerCase()));
  const total = [...have.values()].reduce((a, s) => a + Number(s.qty), 0);
  const label = kind === "fg" ? "FG stock" : "WIP (in production)";

  const save = (rows: { product_id: string; qty: number }[], done: string) =>
    start(async () => {
      const r = await saveRows("fg_stock", rows.map((x) => ({ ...x, kind, as_on: today(), updated_at: new Date().toISOString() })));
      setMsg(r.ok ? done : "Error: " + r.error);
      if (r.ok) { setEdit({}); setPaste(null); router.refresh(); }
    });

  // the assembly manager's Excel / CSV dropped in: each row with one of our FG codes → "code <tab> qty" (last number in the row)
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
        const { parseCsv } = await import("@/lib/stock-file");
        rows = parseCsv(await f.text());
      } else return setMsg("Drop the stock list as Excel (.xlsx) or CSV.");
    } catch (e) {
      return setMsg("Could not read " + f.name + ": " + String(e));
    }
    const out = rows.flatMap((r) => {
      const code = r.map((c) => String(c ?? "").trim()).find((c) => byCode.has(key(c)));
      const qty = r.map((c) => (typeof c === "number" ? c : Number(String(c ?? "").replace(/,/g, "").trim()))).filter((n, i) => String(r[i] ?? "").trim() !== "" && Number.isFinite(n)).at(-1);
      return code && qty != null ? [`${code}\t${qty}`] : [];
    });
    if (!out.length) return setMsg(`No FG code of ours found in ${f.name}.`);
    setPaste(out.join("\n"));
    setMsg(`Read ${out.length} FG${out.length > 1 ? "s" : ""} from ${f.name}: check them below, then Save.`);
  };

  const changed = Object.entries(edit).filter(([id, v]) => v.trim() !== "" && Number(v) !== Number(have.get(id)?.qty ?? NaN));
  const bad = changed.filter(([, v]) => !(Number(v) >= 0));

  // pasted from Excel: FG code <tab> qty, one per line
  const pasted = (paste ?? "").split(/\r?\n/).map((l) => l.split(/\t|\s{2,}/).map((c) => c.trim())).filter((c) => c[0]);
  const found = pasted.map((c) => ({ c, p: byCode.get(key(c[0])), qty: Number((c[c.length - 1] ?? "").replace(/,/g, "")) }));
  const ok = found.filter((f) => f.p && f.c.length > 1 && f.qty >= 0);
  const miss = found.filter((f) => !ok.includes(f));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {(["fg", "wip"] as const).map((k) => (
          <button key={k} type="button" onClick={() => { setKind(k); setEdit({}); setPaste(null); setMsg(""); }}
            className={`rounded-xl px-4 py-2 text-sm font-semibold ${kind === k ? "bg-brand-800 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50"}`}>
            {k === "fg" ? "FG · ready" : "WIP · work in process"}
          </button>
        ))}
        <span className="ml-2 text-sm text-slate-500">{label}: <b className="text-slate-900">{fmt(total)}</b> pcs in {have.size} FG{have.size === 1 ? "" : "s"}</span>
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

        {paste !== null && (
          <div className="space-y-2 rounded-xl bg-slate-50 p-3">
            <div className="text-xs text-slate-600"><b>Drag and drop the Excel / CSV file here</b>, or copy two columns from Excel, <b>FG code</b> and <b>{kind === "fg" ? "FG qty" : "WIP qty"}</b>, and paste here. FGs not in the list keep their qty.</div>
            <textarea className="input h-32 w-full font-mono text-xs" value={paste} onChange={(e) => setPaste(e.target.value)} placeholder={"FG-TM-E2TV11044\t1200\nFG-TM-E2TV19089\t850"} />
            {pasted.length > 0 && (
              <div className="text-xs">
                <b className="text-brand-700">{ok.length} found</b>
                {miss.length > 0 && <span className="text-rose-700"> · {miss.length} not matched: {miss.map((m) => m.c.join(" ")).join(" | ")}</span>}
              </div>
            )}
            <button type="button" className="btn-primary" disabled={pending || !ok.length}
              onClick={() => save(ok.map((f) => ({ product_id: f.p!.id, qty: f.qty })), `Saved ${label} for ${ok.length} FGs from Excel${miss.length ? `, ${miss.length} not matched` : ""}.`)}>
              Save {ok.length} from Excel
            </button>
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-slate-500"><th className="py-2 pr-3">FG code</th><th className="pr-3">Name</th><th className="pr-3">Customer</th><th className="pr-3 text-right">{kind === "fg" ? "FG qty" : "WIP qty"}</th><th className="pr-3">Updated</th></tr></thead>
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
                    <td className="pr-3 text-xs text-slate-400">{s ? dmy(s.as_on) : "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
