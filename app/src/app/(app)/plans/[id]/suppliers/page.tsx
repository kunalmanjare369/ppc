import { notFound } from "next/navigation";
import { loadPlan } from "@/lib/data";
import { computePlan } from "@/lib/engine";
import { fmt, lakh } from "@/lib/format";

export default async function Suppliers({ params }: PageProps<"/plans/[id]/suppliers">) {
  const data = await loadPlan((await params).id);
  if (!data) notFound();
  const r = computePlan(data);
  const sups = [...r.suppliers].sort((a, b) => b.value[0] - a.value[0]);
  return (
    <div className="space-y-4">
      <p className="muted">Monthly schedule to release to each supplier (MRP quantities). Expand a supplier for part-wise quantities; the Excel download has one sheet with all of it.</p>
      <div className="overflow-auto rounded-2xl border border-slate-200/70 bg-white shadow-sm">
        <table className="grid-table">
          <thead>
            <tr>
              <th className="text-left">Supplier</th>
              <th>Parts</th>
              {r.months.map((m) => (
                <th key={m}>{m} value</th>
              ))}
              <th>RM stock value end {r.months[0]}</th>
            </tr>
          </thead>
          <tbody>
            {sups.map((s) => (
              <tr key={s.supplier}>
                <td>{s.supplier}</td>
                <td className="num">{s.parts}</td>
                {s.value.map((v, i) => (
                  <td key={i} className="num">{lakh(v)}</td>
                ))}
                <td className="num">{lakh(s.stockValue[0])}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td>Total</td>
              <td />
              {r.totals.purchaseValue.map((v, i) => (
                <td key={i} className="num">{lakh(v)}</td>
              ))}
              <td className="num">{lakh(r.totals.rmStockValue[0])}</td>
            </tr>
          </tfoot>
        </table>
      </div>
      {sups.map((s) => {
        const parts = r.parts.filter((p) => (p.part.supplier?.trim() || "(no supplier)") === s.supplier && (p.net.orders.some((o) => o) || p.gross.some((g) => g)));
        return (
          <details key={s.supplier} className="card p-0">
            <summary className="cursor-pointer px-4 py-2.5 text-sm font-medium">
              {s.supplier} <span className="font-normal text-slate-500">· {parts.length} parts · {r.months[0]} {fmt(s.orders[0])} pcs</span>
            </summary>
            <div className="overflow-auto border-t border-slate-100">
              <table className="grid-table">
                <thead>
                  <tr>
                    <th className="text-left">Part code</th>
                    <th className="text-left">Description</th>
                    <th>Stock</th>
                    {r.months.map((m) => (
                      <th key={m}>{m}</th>
                    ))}
                    <th>Rate</th>
                  </tr>
                </thead>
                <tbody>
                  {parts.map((p) => (
                    <tr key={p.part.id}>
                      <td>{p.part.code}</td>
                      <td>{p.part.name}</td>
                      <td className="num">{fmt(p.stock)}</td>
                      {p.net.orders.map((o, i) => (
                        <td key={i} className={`num ${i === 0 && o ? "out" : ""}`}>{fmt(o)}</td>
                      ))}
                      <td className="num">{p.part.unit_rate}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        );
      })}
    </div>
  );
}
