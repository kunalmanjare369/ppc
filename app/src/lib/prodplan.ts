// Monthly production plan (PPC net requirement):
//   production = schedule of the month + safety stock − stock at the start of the month, rounded up to the pack size
//   safety stock = safety days × next month's forecast per working day
// Planning the next month from a ~20th stock, the stock at the start of that month is estimated:
//   stock now + production still to make this month − schedule still to dispatch this month (both pro rata by working days left)

export type PlanIn = {
  sched: number; // schedule of the month planned
  fc: number; // forecast of the month after
  wd: number; // working days of the month planned
  wdNext: number; // working days of the month after
  sd: number; // safety days
  stock: number; // FG + WIP + warehouse + in transit
  pack: number; // pack / batch size (1 = none)
  carry?: number; // ~20th stock: production still to make − schedule still to dispatch before the month starts
};
export type PlanOut = { ss: number; opening: number; need: number; prod: number; excess: number; perDay: number };

export function planRow(i: PlanIn): PlanOut {
  const ss = i.wdNext > 0 ? Math.ceil((i.sd * i.fc) / i.wdNext) : 0;
  const opening = i.stock + (i.carry ?? 0);
  const need = i.sched + ss - opening;
  const pack = i.pack > 0 ? i.pack : 1;
  const prod = need > 0 ? Math.ceil(need / pack) * pack : 0;
  return { ss, opening, need, prod, excess: need < 0 ? -need : 0, perDay: i.wd > 0 ? Math.ceil(prod / i.wd) : 0 };
}

/** Working days of a month: days − Sundays − holidays ("YYYY-MM-DD"). from: count only from this day of the month. */
export function workDays(month: string, from = 1, holidays: Set<string> = new Set()): number {
  const [y, m] = month.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  let n = 0;
  for (let d = from; d <= last; d++) {
    const day = new Date(Date.UTC(y, m - 1, d));
    if (day.getUTCDay() !== 0 && !holidays.has(day.toISOString().slice(0, 10))) n++;
  }
  return n;
}

export type MonthOut = PlanOut & { closing: number };
/** Rolling plan of n months for one FG: each month's closing stock (opening + production − schedule) opens the next.
 *  sched: n+1 months (the last one only for the safety stock of month n); wd: n+1 working days. */
export function planMonths(i: { sched: number[]; wd: number[]; sd: number; stock: number; pack: number; carry?: number }): MonthOut[] {
  const out: MonthOut[] = [];
  let open = i.stock + (i.carry ?? 0);
  for (let k = 0; k < i.sched.length - 1; k++) {
    // no forecast after the horizon: the safety stock follows this month's schedule
    const fc = i.sched[k + 1] || (k === i.sched.length - 2 ? i.sched[k] : 0);
    const r = planRow({ sched: i.sched[k], fc, wd: i.wd[k], wdNext: i.wd[k + 1] || i.wd[k], sd: i.sd, stock: open, pack: i.pack });
    const closing = r.opening + r.prod - i.sched[k];
    out.push({ ...r, closing });
    open = closing;
  }
  return out;
}

/** "2026-12-01" + n months */
export const addMonths = (month: string, n: number) => {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 10);
};
