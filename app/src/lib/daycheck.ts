// Plan vs actual per day, line and model.
//   plan of a day = quantity typed for that day, else the month's production plan × share on the line ÷ working days
//   short / over  = outside the limits (− under %, + over %); extra = made without a plan
//   swapped       = the line's total is inside the limits but the models are not ("you ate my 6 chapati, I ate your 4")
// Only days with an entry of the line are judged: a day that was not entered is not a shortage.

export type DayLine = { id: string; name: string; under_pct: number; over_pct: number };
export type DayModel = { product_id: string; line_id: string; share_pct: number };
export type DayMade = { prod_date: string; line_id: string | null; product_id: string; actual_qty: number };
export type DayMark = { prod_date: string; line_id: string; product_id: string; plan_qty: number | null; reason: string | null; action: string | null };
export type DayData = {
  date: string;
  holidays: string[];
  wd: number; // working days of the month
  month: Record<string, number>; // product -> production plan of the month
  planSaved: boolean;
  lines: DayLine[];
  models: DayModel[];
  products: { id: string; code: string; name: string }[];
  made: DayMade[]; // of the month
  marks: DayMark[]; // of the month
};

export type Verdict = "ok" | "short" | "over" | "extra";
export function judge(plan: number, made: number, l: { under_pct: number; over_pct: number }): Verdict {
  if (!(plan > 0)) return made > 0 ? "extra" : "ok";
  const pct = ((made - plan) / plan) * 100;
  return pct < -l.under_pct - 1e-9 ? "short" : pct > l.over_pct + 1e-9 ? "over" : "ok";
}

/** A model at 100% on a line that is not its main line only passes through (VECV / HVAC load on SVL): it is counted on its main line. */
export const makesHere = (m: { line_id: string; share_pct: number }, mainLine: string | null | undefined) => m.share_pct < 100 || !mainLine || m.line_id === mainLine;

export type DayRow = { product_id: string; plan: number; made: number; verdict: Verdict; typed: boolean; mark?: DayMark; open: boolean };
export type LineDay = { line: DayLine; entered: boolean; rows: DayRow[]; plan: number; made: number; verdict: Verdict; swapped: boolean };

const total = (line: DayLine, entered: boolean, rows: DayRow[]): LineDay => {
  const plan = rows.reduce((a, r) => a + r.plan, 0);
  const made = rows.reduce((a, r) => a + r.made, 0);
  const verdict = entered ? judge(plan, made, line) : "ok";
  const has = (...v: Verdict[]) => rows.some((r) => v.includes(r.verdict));
  return { line, entered, rows, plan, made, verdict, swapped: entered && verdict === "ok" && has("short") && has("over", "extra") };
};

const shares = (d: DayData, line: DayLine) => new Map(d.models.filter((m) => m.line_id === line.id).map((m) => [m.product_id, Number(m.share_pct)]));

export function lineDay(d: DayData, line: DayLine, date: string): LineDay {
  const off = new Date(date + "T00:00:00Z").getUTCDay() === 0 || d.holidays.includes(date);
  const made = new Map<string, number>();
  for (const e of d.made) if (e.prod_date === date && e.line_id === line.id) made.set(e.product_id, (made.get(e.product_id) ?? 0) + Number(e.actual_qty));
  const share = shares(d, line);
  const marks = new Map(d.marks.filter((m) => m.prod_date === date && m.line_id === line.id).map((m) => [m.product_id, m]));
  const entered = made.size > 0;
  const rows = [...new Set([...share.keys(), ...marks.keys(), ...made.keys()])].map((id): DayRow => {
    const mark = marks.get(id);
    const typed = mark?.plan_qty != null;
    const plan = typed ? Number(mark!.plan_qty) : off || !d.wd ? 0 : Math.ceil(((d.month[id] ?? 0) * (share.get(id) ?? 0)) / 100 / d.wd - 1e-9);
    const qty = made.get(id) ?? 0;
    const verdict = entered ? judge(plan, qty, line) : "ok";
    return { product_id: id, plan, made: qty, verdict, typed, mark, open: verdict !== "ok" && !(mark?.reason && mark?.action) };
  });
  return total(line, entered, rows.filter((r) => r.plan > 0 || r.made > 0 || r.typed));
}

export type MonthRow = DayRow & { month: number; left: number };
export type LineMonth = Omit<LineDay, "rows"> & { rows: MonthRow[]; days: number; open: { date: string; n: number }[] };
/** The entered days of the month up to d.date, added up. */
export function lineMonth(d: DayData, line: DayLine): LineMonth {
  const sum = new Map<string, { plan: number; made: number }>();
  const open: { date: string; n: number }[] = [];
  let days = 0;
  for (let i = 1; i <= Number(d.date.slice(8)); i++) {
    const date = d.date.slice(0, 8) + String(i).padStart(2, "0");
    const r = lineDay(d, line, date);
    if (!r.entered) continue;
    days++;
    for (const x of r.rows) {
      const s = sum.get(x.product_id) ?? { plan: 0, made: 0 };
      sum.set(x.product_id, { plan: s.plan + x.plan, made: s.made + x.made });
    }
    const n = r.rows.filter((x) => x.open).length;
    if (n) open.push({ date, n });
  }
  const share = shares(d, line);
  const rows = [...new Set([...share.keys(), ...sum.keys()])]
    .map((id): MonthRow => {
      const s = sum.get(id) ?? { plan: 0, made: 0 };
      const month = Math.round(((d.month[id] ?? 0) * (share.get(id) ?? 0)) / 100);
      return { product_id: id, ...s, verdict: days ? judge(s.plan, s.made, line) : "ok", typed: false, open: false, month, left: Math.max(0, month - s.made) };
    })
    .filter((r) => r.plan > 0 || r.made > 0 || r.month > 0);
  return { ...total(line, days > 0, rows), rows, days, open };
}
