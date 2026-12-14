"use client";
import { useMemo, useState } from "react";
import { Grid, fmt, type Col } from "@/components/Grid";
import { useEditable, SaveBar } from "@/components/useEditable";
import { ScheduleMail } from "./ScheduleMail";
import { computePlan, emptyPlanProduct, type PlanData, type PlanProduct, type FgResult } from "@/lib/engine";

type Row = PlanProduct & { r: FgResult };

export function SalesPlanner({ data, stock }: { data: PlanData; stock: { product_id: string; kind: string; qty: number; as_on: string }[] }) {
  const n = data.plan.working_days.length;
  const initial = useMemo(() => {
    const by = new Map(data.planProducts.map((p) => [p.product_id, p]));
    return data.products.map((p) => {
      const x = by.get(p.id) ?? emptyPlanProduct(p, n);
      return { ...x, sales: Array.from({ length: n }, (_, i) => x.sales[i] ?? 0) };
    });
  }, [data, n]);
  const ed = useEditable(initial, (r) => r.product_id);
  const result = useMemo(() => computePlan({ ...data, planProducts: ed.rows }), [data, ed.rows]);
  const lineName = new Map(data.lines.map((l) => [l.id, l.name]));

  const [q, setQ] = useState("");
  const [cust, setCust] = useState("");
  const [hideZero, setHideZero] = useState(true);
  const [mail, setMail] = useState(false);
  const [note, setNote] = useState("");
  const [show, setShow] = useState({ ss: false, closing: true, days: true, excess: false });
  // two FG stock pages: monthly (opening stock for this calculation, ~1st / ~20th) and daily; monthly is used when there is one
  const monthly = stock.filter((s) => s.kind === "mfg" || s.kind === "mwip" || s.kind === "mwh" || s.kind === "mtr").map((s) => ({ ...s, kind: s.kind.slice(1) }));
  const daily = stock.filter((s) => s.kind === "fg" || s.kind === "wip");
  const src = monthly.length ? { rows: monthly, name: "Monthly FG stock", days: 21 } : { rows: daily, name: "Daily FG stock", days: 2 };
  // freshness: entries out of date, and FGs with demand but no FG stock entered
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const age = (d: string) => Math.round((Date.parse(today) - Date.parse(d)) / 864e5);
  const old = src.rows.filter((s) => age(s.as_on) > src.days);
  const hasFg = new Set(src.rows.filter((s) => s.kind === "fg" || s.kind === "wh" || s.kind === "tr").map((s) => s.product_id));
  const noStock = result.fg.filter((f) => f.input.sales.some((x) => x) && !hasFg.has(f.product.id)).map((f) => f.product.code);
  const customers = [...new Set(data.products.map((p) => p.customer ?? ""))].filter(Boolean).sort();

  const rows: Row[] = result.fg
    .map((r, i) => ({ ...ed.rows[i], r }))
    .filter(({ r, sales, fg_stock }) => {
      if (cust && r.product.customer !== cust) return false;
      if (q && !(r.product.code + " " + r.product.name).toLowerCase().includes(q.toLowerCase())) return false;
      if (hideZero && !sales.some((s) => s) && !fg_stock && !r.net.orders.some((o) => o)) return false;
      return true;
    });
  const m = result.months;
  const daysCls = (x: number | null, sd: number) => (x == null ? "dim" : x < sd * 0.5 ? "bad-bg" : x < sd ? "warn-bg" : x > sd * 3 ? "warn-bg" : "");

  const cols: Col<Row>[] = [
    { key: "r.product.customer", label: "Customer", sticky: true, w: 90, type: "text" },
    { key: "r.product.code", label: "Part code", sticky: true, w: 150, type: "text" },
    { key: "r.product.name", label: "Description", sticky: true, w: 220, type: "text" },
    { key: "line", label: "Line", type: "text", render: (r) => (r.r.product.line_id ? lineName.get(r.r.product.line_id) : <span className="bad">none</span>) },
    ...m.map((mm, i): Col<Row> => ({ key: `sales.${i}`, label: mm, group: "Sales plan (customer schedule)", edit: true, w: 72 })),
    { key: "safety_days", label: "Safety days", group: "Stock", edit: true, w: 60 },
    { key: "fg_stock", label: "FG", group: "Stock", edit: true, w: 70 },
    { key: "wip", label: "WIP", group: "Stock", edit: true, w: 60 },
    { key: "line_stock", label: "Line", group: "Stock", edit: true, w: 60 },
    { key: "r.totalStock", label: "Total", group: "Stock" },
    ...(show.ss ? m.map((mm, i): Col<Row> => ({ key: `ss${i}`, label: mm, group: "Safety stock", render: (r) => fmt(r.r.net.safetyStock[i]) })) : []),
    ...m.map((mm, i): Col<Row> => ({ key: `p${i}`, label: mm, group: "Production plan", render: (r) => fmt(r.r.net.orders[i]), cls: () => "out" })),
    ...(show.closing ? m.map((mm, i): Col<Row> => ({ key: `c${i}`, label: mm, group: "Closing stock", render: (r) => fmt(r.r.net.closing[i]), cls: (r) => (r.r.net.closing[i] < 0 ? "bad-bg" : "") })) : []),
    ...(show.days
      ? m.map((mm, i): Col<Row> => ({ key: `d${i}`, label: mm, group: "Stock days", render: (r) => (r.r.net.stockDays[i] == null ? "–" : r.r.net.stockDays[i]!.toFixed(1)), cls: (r) => daysCls(r.r.net.stockDays[i], r.safety_days) }))
      : []),
    ...(show.excess ? m.map((mm, i): Col<Row> => ({ key: `e${i}`, label: mm, group: "Excess over safety", render: (r) => fmt(r.r.net.excess[i]) })) : []),
  ];

  const tot = (f: (r: Row) => number) => fmt(rows.reduce((s, r) => s + f(r), 0));
  const footer = (
    <tr>
      {cols.map((c, i) => {
        let v = "";
        if (i === 2) v = `Total (${rows.length} FGs)`;
        const s = c.key.match(/^sales\.(\d)$/);
        const p = c.key.match(/^p(\d)$/);
        const cl = c.key.match(/^c(\d)$/);
        if (s) v = tot((r) => r.sales[+s[1]]);
        if (p) v = tot((r) => r.r.net.orders[+p[1]]);
        if (cl) v = tot((r) => r.r.net.closing[+cl[1]]);
        if (c.key === "fg_stock") v = tot((r) => r.fg_stock);
        if (c.key === "r.totalStock") v = tot((r) => r.r.totalStock);
        return <td key={i} className={c.sticky ? "sticky-col" : "num"} style={c.sticky ? { position: "sticky", left: [0, 90, 240][i], zIndex: 2 } : undefined}>{v}</td>;
      })}
    </tr>
  );

  return (
    <div>
      <SaveBar
        dirty={ed.dirty.size}
        pending={ed.pending}
        msg={ed.msg}
        onSave={() => ed.save("plan_products", ({ product_id, sales, safety_days, fg_stock, wip, line_stock }) => ({ plan_id: data.plan.id, product_id, sales, safety_days, fg_stock, wip, line_stock }))}
      >
        <button className="btn" onClick={() => setMail(!mail)}>Paste schedule from mail</button>
        {([["Monthly", monthly], ["Daily", daily]] as const).map(([name, rows]) => rows.length > 0 && (
          <button
            key={name}
            className={`btn ${src.rows === rows ? "ring-2 ring-brand-400" : ""}`}
            title={`FG (+ warehouse + in transit) and WIP from the ${name} FG stock page go into the FG and WIP columns (only FGs that have a qty there). Press Save to keep them.`}
            onClick={() => {
              const ch = new Map<string, Partial<PlanProduct>>();
              // warehouse and in-transit stock (monthly page) are finished goods too: added to FG
              for (const s of rows) {
                const c = ch.get(s.product_id) ?? {};
                if (s.kind === "wip") c.wip = Number(s.qty);
                else c.fg_stock = (c.fg_stock ?? 0) + Number(s.qty);
                ch.set(s.product_id, c);
              }
              ed.patch(ch);
              const last = rows.map((s) => s.as_on).sort().at(-1)!.split("-").reverse().join(".");
              setNote(`FG and WIP filled from the ${name} FG stock page for ${ch.size} FG${ch.size > 1 ? "s" : ""} (as on ${last}). Press Save to keep them in this plan.`);
            }}
          >
            ⬇ Take FG + WIP from {name} FG stock
          </button>
        ))}
        <input className="input w-56" placeholder="Search code / description" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="input" value={cust} onChange={(e) => setCust(e.target.value)}>
          <option value="">All customers</option>
          {customers.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
        <label className="flex items-center gap-1 text-sm">
          <input type="checkbox" checked={hideZero} onChange={(e) => setHideZero(e.target.checked)} /> Hide empty rows
        </label>
        <span className="text-sm text-slate-500">Show:</span>
        {(["ss", "closing", "days", "excess"] as const).map((k) => (
          <label key={k} className="flex items-center gap-1 text-sm">
            <input type="checkbox" checked={show[k]} onChange={(e) => setShow({ ...show, [k]: e.target.checked })} /> {{ ss: "Safety stock", closing: "Closing", days: "Stock days", excess: "Excess" }[k]}
          </label>
        ))}
      </SaveBar>
      {mail && (
        <ScheduleMail
          products={data.products}
          rows={ed.rows}
          startMonth={data.plan.start_month}
          monthLabels={m}
          onClose={() => setMail(false)}
          onApply={(changes, msg) => {
            ed.patch(changes);
            setNote(msg);
            setMail(false);
          }}
        />
      )}
      {(old.length > 0 || noStock.length > 0) && (
        <div className="mb-2 space-y-0.5 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-amber-200">
          {old.length > 0 && <div>⚠ <b>{new Set(old.map((s) => s.product_id)).size} FG</b> have FG / WIP stock older than {src.days === 2 ? "2 days" : "3 weeks"} on the {src.name} page (oldest {Math.max(...old.map((s) => age(s.as_on)))} days). Update it before taking it into the plan.</div>}
          {noStock.length > 0 && <div>⚠ <b>{noStock.length} FG</b> with a sales plan have no FG stock entered (counted as 0): {noStock.slice(0, 8).join(", ")}{noStock.length > 8 ? " …" : ""}</div>}
        </div>
      )}
      {note && ed.dirty.size > 0 && <p className="mb-2 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800">{note}</p>}
      <Grid
        rows={rows}
        cols={cols}
        rowKey={(r) => r.product_id}
        onEdit={(ri, key, v) => ed.edit(ed.rows.findIndex((x) => x.product_id === rows[ri].product_id), key, v)}
        footer={footer}
      />
      <p className="mt-2 text-xs text-slate-500">
        Yellow cells are inputs: type, or paste a block from Excel (Ctrl+V fills right and down). Production is rounded up to the FG&apos;s pack / batch size (FG masters). Production plan = what brings closing stock up to safety stock (safety days × next month&apos;s daily sales), net of
        FG + WIP + line stock and earlier months&apos; production. Stock days: red under half the safety days, amber under safety days or over 3×.
      </p>
    </div>
  );
}
