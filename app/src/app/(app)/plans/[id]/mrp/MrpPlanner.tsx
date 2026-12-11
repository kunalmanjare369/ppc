"use client";
import { useMemo, useState } from "react";
import { Grid, fmt, money, type Col } from "@/components/Grid";
import { useEditable, SaveBar } from "@/components/useEditable";
import { StockUpload } from "./StockUpload";
import { computePlan, emptyPlanPart, PART_STOCK_FIELDS, type PlanData, type PlanPart, type PartResult } from "@/lib/engine";

type Row = PlanPart & { r: PartResult };

export function MrpPlanner({ data }: { data: PlanData }) {
  const n = data.plan.working_days.length;
  const initial = useMemo(() => {
    const by = new Map(data.planParts.map((x) => [x.part_id, x]));
    return data.parts.map((p) => {
      const x = by.get(p.id) ?? emptyPlanPart(p.id, n);
      return { ...x, tentative: Array.from({ length: n }, (_, i) => x.tentative?.[i] ?? 0) };
    });
  }, [data, n]);
  const ed = useEditable(initial, (r) => r.part_id);
  const result = useMemo(() => computePlan({ ...data, planParts: ed.rows }), [data, ed.rows]);
  const m = result.months;

  const [q, setQ] = useState("");
  const [sup, setSup] = useState("");
  const [only, setOnly] = useState<"demand" | "short" | "all">("demand");
  const [upload, setUpload] = useState(false);
  const [note, setNote] = useState("");
  const [show, setShow] = useState({ stock: true, tent: false, closing: false, days: true, value: false });
  const suppliers = [...new Set(data.parts.map((p) => p.supplier ?? ""))].filter(Boolean).sort();

  const rows: Row[] = result.parts
    .map((r, i) => ({ ...ed.rows[i], r }))
    .filter(({ r }) => {
      if (sup && r.part.supplier !== sup) return false;
      if (q && !(r.part.code + " " + r.part.name + " " + r.usedIn.join(" ")).toLowerCase().includes(q.toLowerCase())) return false;
      if (only === "demand" && !r.gross.some((g) => g) && !r.stock) return false;
      if (only === "short" && !(r.net.orders[0] > 0)) return false;
      return true;
    });

  const sdOf = (r: Row, i: number) => (i === 0 ? r.safety_days_first ?? r.r.part.safety_days_first : r.safety_days ?? r.r.part.safety_days);
  const cols: Col<Row>[] = [
    { key: "r.part.code", label: "Part code", sticky: true, w: 110, type: "text" },
    { key: "r.part.name", label: "Description", sticky: true, w: 210, type: "text", render: (r) => <span title={"Used in: " + r.r.usedIn.join(", ")}>{r.r.part.name}</span> },
    { key: "r.part.supplier", label: "Supplier", type: "text", w: 150, render: (r) => r.r.part.supplier ?? <span className="dim">–</span> },
    ...m.map((mm, i): Col<Row> => ({ key: `g${i}`, label: mm, group: "Gross requirement (prod. plan × BOM)", render: (r) => fmt(r.r.gross[i]) })),
    { key: "safety_days_first", label: "SD m1", group: "Safety days", edit: true, nullable: true, w: 52, placeholder: (r) => String(r.r.part.safety_days_first) },
    { key: "safety_days", label: "SD next", group: "Safety days", edit: true, nullable: true, w: 52, placeholder: (r) => String(r.r.part.safety_days) },
    ...(show.stock ? PART_STOCK_FIELDS.map(([k, label]): Col<Row> => ({ key: k, label, group: "Opening stock", edit: true, w: 66 })) : []),
    { key: "r.stock", label: "Total stock", group: show.stock ? "Opening stock" : "Stock" },
    { key: "additional_purchase", label: "Addl. purch.", group: "MRP", edit: true, w: 66 },
    { key: "r.part.pack_std", label: "Pack std", group: "MRP" },
    ...m.map((mm, i): Col<Row> => ({ key: `o${i}`, label: mm, group: "MRP", render: (r) => fmt(r.r.net.orders[i]), cls: (r) => (i === 0 && r.r.net.orders[0] > 0 && r.r.stock < r.r.gross[0] ? "bad-bg" : "out") })),
    ...(show.tent
      ? [
          ...m.map((mm, i): Col<Row> => ({ key: `tentative.${i}`, label: mm, group: "Tentative MRP sent earlier", edit: true, w: 66 })),
          ...m.map((mm, i): Col<Row> => ({ key: `td${i}`, label: mm, group: "Change vs tentative", render: (r) => fmt(r.r.tentDiff[i]), cls: (r) => (r.r.tentDiff[i] > 0 ? "warn-bg" : r.r.tentDiff[i] < 0 ? "good-bg" : "dim") })),
        ]
      : []),
    ...(show.closing ? m.map((mm, i): Col<Row> => ({ key: `c${i}`, label: mm, group: "Closing stock", render: (r) => fmt(r.r.net.closing[i]) })) : []),
    ...(show.days
      ? m.map((mm, i): Col<Row> => ({
          key: `d${i}`,
          label: mm,
          group: "Stock days",
          render: (r) => (r.r.net.stockDays[i] == null ? "–" : r.r.net.stockDays[i]!.toFixed(1)),
          cls: (r) => {
            const d = r.r.net.stockDays[i];
            return d == null ? "dim" : d < sdOf(r, i) * 0.5 ? "bad-bg" : d > sdOf(r, i) * 3 ? "warn-bg" : "";
          },
        }))
      : []),
    ...(show.value
      ? [{ key: "r.part.unit_rate", label: "Rate", group: "Closing stock value (₹)" } as Col<Row>, ...m.map((mm, i): Col<Row> => ({ key: `v${i}`, label: mm, group: "Closing stock value (₹)", render: (r) => fmt(Math.round(r.r.value[i])) }))]
      : []),
  ];

  const purchase0 = rows.reduce((s, r) => s + r.r.net.orders[0] * r.r.part.unit_rate, 0);
  const shortCount = result.parts.filter((p) => p.net.orders[0] > 0 && p.stock < p.gross[0]).length;
  return (
    <div>
      <SaveBar
        dirty={ed.dirty.size}
        pending={ed.pending}
        msg={ed.msg}
        onSave={() =>
          ed.save("plan_parts", (x) => ({ ...x, plan_id: data.plan.id }))
        }
      >
        <button className="btn" onClick={() => setUpload(!upload)}>Upload stock file</button>
        <input className="input w-56" placeholder="Search part / FG code" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="input max-w-52" value={sup} onChange={(e) => setSup(e.target.value)}>
          <option value="">All suppliers</option>
          {suppliers.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        <select className="input" value={only} onChange={(e) => setOnly(e.target.value as typeof only)}>
          <option value="demand">Parts with demand or stock</option>
          <option value="short">To order this month</option>
          <option value="all">All parts</option>
        </select>
        <span className="text-sm text-slate-500">Show:</span>
        {(["stock", "tent", "closing", "days", "value"] as const).map((k) => (
          <label key={k} className="flex items-center gap-1 text-sm">
            <input type="checkbox" checked={show[k]} onChange={(e) => setShow({ ...show, [k]: e.target.checked })} />
            {{ stock: "Stock detail", tent: "Vs tentative", closing: "Closing", days: "Stock days", value: "Value" }[k]}
          </label>
        ))}
      </SaveBar>
      {upload && (
        <StockUpload
          parts={data.parts}
          rows={ed.rows}
          onClose={() => setUpload(false)}
          onApply={(changes, msg) => {
            ed.patch(changes);
            setShow((s) => ({ ...s, stock: true }));
            setNote(msg);
            setUpload(false);
          }}
        />
      )}
      {note && ed.dirty.size > 0 && <p className="mb-2 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800">{note}</p>}
      <div className="mb-2 flex gap-4 text-sm text-slate-600">
        <span>{rows.length} parts shown</span>
        <span>
          Purchase {m[0]}: <b>{money(purchase0)}</b>
        </span>
        <span className={shortCount ? "text-red-700" : ""}>{shortCount} parts where stock does not cover this month</span>
      </div>
      <Grid rows={rows} cols={cols} rowKey={(r) => r.part_id} onEdit={(ri, key, v) => ed.edit(ed.rows.findIndex((x) => x.part_id === rows[ri].part_id), key, v)} />
      <p className="mt-2 text-xs text-slate-500">
        MRP = quantity that brings closing stock up to safety stock (safety days × next month&apos;s daily requirement), net of total stock and earlier months&apos; MRP, rounded up to the packing standard.
        Total stock = store + quality + NPD + R/W + line + GRN pending + balance MRP (open PO) + GIT − balance production. Red MRP cells: today&apos;s stock does not cover this month.
      </p>
    </div>
  );
}
