"use client";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Grid, fmt, toNum, type Col } from "@/components/Grid";
import { useEditable, SaveBar } from "@/components/useEditable";
import { saveRows } from "@/app/actions";
import { computePlan, pct, fmt1, type PlanData, type PlanLine, type LineResult } from "@/lib/engine";

type Row = PlanLine & { r: LineResult };

export function CapacityPlanner({ data }: { data: PlanData }) {
  const n = data.plan.working_days.length;
  const initial = useMemo(() => {
    const by = new Map(data.planLines.map((x) => [x.line_id, x]));
    return data.lines.map((l) => ({ line_id: l.id, shifts: Array.from({ length: n }, (_, i) => by.get(l.id)?.shifts[i] ?? null) }));
  }, [data, n]);
  const ed = useEditable(initial, (r) => r.line_id);
  const [mp, setMp] = useState({ available: data.plan.available_manpower, absent: data.plan.absenteeism_men });
  const result = useMemo(
    () => computePlan({ ...data, planLines: ed.rows, plan: { ...data.plan, available_manpower: mp.available, absenteeism_men: mp.absent } }),
    [data, ed.rows, mp],
  );
  const m = result.months;
  const rows: Row[] = result.lines.map((r, i) => ({ ...ed.rows[i], r }));
  const [mpPending, startMp] = useTransition();
  const router = useRouter();
  const mpDirty = mp.available !== data.plan.available_manpower || mp.absent !== data.plan.absenteeism_men;

  const loadCls = (u: number | null) => (u == null ? "dim" : u > 1 ? "bad-bg" : u > 0.9 ? "warn-bg" : u < 0.5 ? "dim" : "good-bg");
  const cols: Col<Row>[] = [
    { key: "r.line.name", label: "Assembly line", sticky: true, w: 140, type: "text" },
    { key: "r.line.per_shift_capacity", label: "Cap./shift", w: 70 },
    ...m.map((mm, i): Col<Row> => ({ key: `q${i}`, label: mm, group: "Production plan (pcs)", render: (r) => fmt(r.r.planQty[i]) })),
    ...m.map((mm, i): Col<Row> => ({ key: `rs${i}`, label: mm, group: "Shifts required", render: (r) => r.r.requiredShifts[i].toFixed(2) })),
    ...m.map(
      (mm, i): Col<Row> => ({
        key: `shifts.${i}`,
        label: mm,
        group: "Shifts planned (blank = auto)",
        edit: true,
        nullable: true,
        w: 64,
        placeholder: (r) => String(r.r.shifts[i]),
      }),
    ),
    ...m.map((mm, i): Col<Row> => ({ key: `cap${i}`, label: mm, group: "Line capacity (pcs)", render: (r) => fmt(r.r.capacity[i]) })),
    ...m.map((mm, i): Col<Row> => ({ key: `df${i}`, label: mm, group: "Capacity − plan", render: (r) => fmt(r.r.diff[i]), cls: (r) => (r.r.diff[i] < 0 ? "bad-bg" : "") })),
    ...m.map((mm, i): Col<Row> => ({ key: `u${i}`, label: mm, group: "Load %", render: (r) => pct(r.r.utilisation[i]), cls: (r) => loadCls(r.r.utilisation[i]) })),
  ];

  const sum = (f: (i: number) => number) => m.map((_, i) => f(i));
  const totalMen = result.manpower;
  return (
    <div className="space-y-6">
      <section>
        <SaveBar
          dirty={ed.dirty.size}
          pending={ed.pending}
          msg={ed.msg}
          onSave={() => ed.save("plan_lines", ({ line_id, shifts }) => ({ plan_id: data.plan.id, line_id, shifts }))}
        >
          <h2 className="font-semibold">Line capacity & shifts</h2>
          <span className="muted">Planned shifts default to the required shifts rounded up to 0.1. Type a number to fix it (e.g. 2 for two full shifts).</span>
        </SaveBar>
        <Grid rows={rows} cols={cols} rowKey={(r) => r.line_id} onEdit={ed.edit} maxH="none" />
        {result.unassigned.length > 0 && (
          <div className="mt-3 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
            <b>{result.unassigned.length} FGs have a production plan but no assembly line</b>, so their load is not counted above:{" "}
            {result.unassigned.map((f) => `${f.product.code} (${fmt(f.net.orders[0])})`).join(", ")}. Assign lines in Products & BOM.
          </div>
        )}
      </section>

      <section>
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <h2 className="font-semibold">Manpower plan</h2>
          <label className="flex items-center gap-2 text-sm">
            Operators available now
            <input className="input w-20" defaultValue={mp.available} onBlur={(e) => setMp({ ...mp, available: toNum(e.target.value) })} />
          </label>
          <label className="flex items-center gap-2 text-sm">
            Absenteeism cover (men)
            <input className="input w-20" defaultValue={mp.absent} onBlur={(e) => setMp({ ...mp, absent: toNum(e.target.value) })} />
          </label>
          <button
            className="btn-primary ml-auto"
            disabled={!mpDirty || mpPending}
            onClick={() =>
              startMp(async () => {
                await saveRows("plans", [{ ...data.plan, available_manpower: mp.available, absenteeism_men: mp.absent }]);
                router.refresh();
              })
            }
          >
            {mpPending ? "Saving…" : "Save manpower"}
          </button>
        </div>
        <div className="overflow-auto rounded-2xl border border-slate-200/70 bg-white shadow-sm">
          <table className="grid-table">
            <thead>
              <tr>
                <th className="text-left">Line</th>
                <th>Men / shift</th>
                {m.map((mm) => (
                  <th key={mm}>{mm}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {result.lines.map((l) => (
                <tr key={l.line.id}>
                  <td>{l.line.name}</td>
                  <td className="num">{l.line.man_per_shift}</td>
                  {l.men.map((x, i) => (
                    <td key={i} className="num">{fmt1(x)}</td>
                  ))}
                </tr>
              ))}
              <tr>
                <td>Absenteeism cover</td>
                <td />
                {m.map((_, i) => (
                  <td key={i} className="num">{mp.absent}</td>
                ))}
              </tr>
            </tbody>
            <tfoot>
              <tr>
                <td>Total required</td>
                <td />
                {totalMen.map((x, i) => (
                  <td key={i} className="num">{fmt1(x)}</td>
                ))}
              </tr>
              <tr>
                <td>Gap vs available ({mp.available})</td>
                <td />
                {sum((i) => totalMen[i] - mp.available).map((x, i) => (
                  <td key={i} className={`num ${x > 0 ? "bad" : ""}`}>{x > 0 ? `+${fmt1(x)} to hire` : fmt1(x)}</td>
                ))}
              </tr>
              <tr>
                <td>Change vs previous month</td>
                <td />
                {sum((i) => totalMen[i] - (i ? totalMen[i - 1] : mp.available)).map((x, i) => (
                  <td key={i} className="num">{x > 0 ? "+" : ""}{fmt1(x)}</td>
                ))}
              </tr>
            </tfoot>
          </table>
        </div>
        <p className="mt-2 text-xs text-slate-500">Men required = men per shift × planned shifts, for every line, plus absenteeism cover.</p>
      </section>
    </div>
  );
}
