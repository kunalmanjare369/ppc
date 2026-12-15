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

export type Prod = { id: string; code: string; name: string; customer: string | null; pack_size: number | null; price: number | null; line_id?: string | null };
export type Stock = { product_id: string; kind: "mfg" | "mwip" | "mwh" | "mtr"; qty: number; as_on: string };
/** typed by the PPC head for one FG */
export type Change = { sd?: number; sched?: number; fc?: number };
export type PlanRec = { month: string; working_days: number; next_working_days: number; safety_days: number; rest_days: number | null; changes: Record<string, Change>; result: Record<string, number>; updated_at: string };
export type Holiday = { day: string; name: string };
export type ProdPlanData = { products: Prod[]; demand: Record<string, Record<string, number>>; stock: Stock[]; plans: PlanRec[]; holidays: Holiday[] };
export type PlanSettings = { wd: number; wdNext: number; sd: number; rest: number; changes: Record<string, Change> };

export const HORIZON = 6; // months in the projection

const thisMonth = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }).slice(0, 7) + "-01";

/** Which month the monthly stock plans: a stock of the ~1st that month, of the ~20th the next one; no stock: this month. */
export function planStart(stock: Stock[]) {
  const asOn = stock.map((s) => s.as_on).sort().at(-1) ?? null;
  const stockMonth = asOn ? asOn.slice(0, 8) + "01" : null;
  const month = asOn ? (Number(asOn.slice(8)) < 15 ? stockMonth! : addMonths(stockMonth!, 1)) : thisMonth();
  return { asOn, stockMonth, month };
}

/** Settings of a month: the saved plan, else the calendar and 10 safety days. */
export function planSettings(d: ProdPlanData, month: string) {
  const { asOn, stockMonth } = planStart(d.stock);
  const hol = new Set(d.holidays.map((h) => h.day));
  const saved = d.plans.find((p) => p.month === month);
  const mode: "none" | "start" | "next" | "other" = !stockMonth ? "none" : month === stockMonth ? "start" : month === addMonths(stockMonth, 1) ? "next" : "other";
  const set: PlanSettings = {
    wd: saved?.working_days ?? workDays(month, 1, hol),
    wdNext: saved?.next_working_days ?? workDays(addMonths(month, 1), 1, hol),
    sd: Number(saved?.safety_days ?? 10),
    rest: saved?.rest_days ?? (mode === "next" ? workDays(stockMonth!, Number(asOn!.slice(8)) + 1, hol) : 0),
    changes: saved?.changes ?? {},
  };
  return { asOn, stockMonth, hol, saved, mode, set };
}

/** The plan of every FG with a schedule or stock: the month itself (out) and HORIZON months ahead (proj).
 *  Used by Production planning and by Capacity & manpower, so both always show the same quantities. */
export function planRows(d: ProdPlanData, month: string, set: PlanSettings) {
  const { stockMonth, hol, mode } = planSettings(d, month);
  const next = addMonths(month, 1);
  const ms = Array.from({ length: HORIZON + 1 }, (_, i) => addMonths(month, i)); // + the month after (safety stock of the last)
  const wds = ms.map((m, i) => (i === 0 ? set.wd : i === 1 ? set.wdNext : workDays(m, 1, hol)));
  const st = new Map<string, { fg: number; wip: number; wh: number; tr: number }>();
  for (const s of d.stock) {
    const x = st.get(s.product_id) ?? { fg: 0, wip: 0, wh: 0, tr: 0 };
    x[({ mfg: "fg", mwip: "wip", mwh: "wh", mtr: "tr" } as const)[s.kind]] += Number(s.qty);
    st.set(s.product_id, x);
  }
  // planning the next month from a ~20th stock: what is still made and dispatched in the stock's month (pro rata by working days left)
  const prev = stockMonth ? d.plans.find((p) => p.month === stockMonth) : undefined;
  const wdS = prev?.working_days ?? (stockMonth ? workDays(stockMonth, 1, hol) : 0);
  const carryOf = (id: string) => {
    if (mode !== "next" || !wdS) return 0;
    const dispLeft = ((prev?.changes[id]?.sched ?? d.demand[id]?.[stockMonth!] ?? 0) * set.rest) / wdS;
    const prodLeft = prev?.result[id] != null ? (prev.result[id] * set.rest) / wdS : dispLeft; // no saved plan: production keeps pace with dispatch
    return Math.round(prodLeft - dispLeft);
  };
  const rows = d.products
    .map((p) => {
      const c = set.changes[p.id] ?? {};
      const baseSched = d.demand[p.id]?.[month] ?? 0;
      const baseFc = d.demand[p.id]?.[next] ?? 0;
      const s = st.get(p.id) ?? { fg: 0, wip: 0, wh: 0, tr: 0 };
      const stockQty = s.fg + s.wip + s.wh + s.tr;
      const sched = c.sched ?? baseSched;
      const fc = c.fc ?? baseFc;
      const sdv = c.sd ?? set.sd;
      const carry = carryOf(p.id);
      const pack = p.pack_size || 1;
      const out: PlanOut = planRow({ sched, fc, wd: set.wd, wdNext: set.wdNext, sd: sdv, stock: stockQty, pack, carry });
      // 6 months ahead: month 1 = the plan above; each closing stock opens the next month
      const proj = planMonths({ sched: ms.map((m, i) => (i === 0 ? sched : i === 1 ? fc : d.demand[p.id]?.[m] ?? 0)), wd: wds, sd: sdv, stock: stockQty, pack, carry });
      return { p, c, baseSched, baseFc, sched, fc, sdv, s, stockQty, carry, out, proj };
    })
    .filter((r) => r.sched || r.fc || r.stockQty || r.proj.some((o) => o.prod));
  return { rows, ms, wds, prev, wdS };
}
