"use client";
// Child parts (BOM) of an FG: as many rows as needed, auto-fill from Child parts, paste rows from Excel.

export type ChildRow = { code: string; name: string; qty: string; unit: string; make: string };
export type PartLite = { code: string; name: string; supplier: string | null; uom: string };
export const blankChild = (): ChildRow => ({ code: "", name: "", qty: "1", unit: "Nos", make: "" });
/** Rows with a code, ready to save. */
export const childLines = (kids: ChildRow[]) =>
  kids.filter((k) => k.code.trim()).map((k) => ({ code: k.code.trim(), name: k.name.trim(), qty: Number(k.qty) || 0, unit: k.unit.trim() || "Nos", make: k.make.trim() }));

export function ChildPartsEditor({ kids, setKids, parts, title = "Child parts (BOM)" }: { kids: ChildRow[]; setKids: (k: ChildRow[]) => void; parts: PartLite[]; title?: string }) {
  const known = new Map(parts.map((p) => [p.code.toUpperCase(), p]));
  const filled = kids.filter((k) => k.code.trim());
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
  return (
          <div className="space-y-1.5 rounded-xl border border-violet-200 bg-violet-50/40 p-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div className="text-xs font-semibold text-slate-800">{title} <span className="font-normal text-slate-500">· {filled.length} added</span></div>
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
  );
}
