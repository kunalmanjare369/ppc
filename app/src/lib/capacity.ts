// Capacity utilization and manpower per assembly line (the planner's "Shift Calculation" + "Manpower Calculation" sheets):
//   pcs / shift   = work hours × 60 × 60 × efficiency % ÷ cycle time   (7 h × 3600 × 90% ÷ 40 sec = 567; or the actual pcs typed for the line)
//                   shift_minutes = work hours × 60 × efficiency %, kept by the database
//   shifts needed = Σ production qty of the line's models ÷ pcs / shift
//   shifts / day  = shifts needed ÷ working days
//   utilization   = shifts / day ÷ shifts the line can run per day
//   men           = men / shift × shifts / day (rounded up to 0.1)
import { autoShifts, type Line } from "./engine.ts";

export type CapLine = Line & { work_hours: number; efficiency_pct: number; max_shifts: number; fixed_shifts: number | null; now_shifts: number | null; plan_shifts: number | null };
export type LineModel = { product_id: string; line_id: string; share_pct: number; cycle_time_sec: number | null };
/** cycle = work time × efficiency ÷ cycle time; actual = what the line really makes per shift */
export type Basis = "actual" | "cycle";

const at = (l: CapLine, ct: number | null) => (ct ? (l.shift_minutes * 60) / ct : 0);

/** actual output ÷ cycle-time output; null when the line has no cycle time or no capacity */
export const actualVsCycle = (l: CapLine) => (l.cycle_time_sec && l.per_shift_capacity ? l.per_shift_capacity / at(l, l.cycle_time_sec) : null);

/** Pieces per shift of a model on a line; a model without its own cycle time runs at the line's. */
export function pcsPerShift(l: CapLine, modelCt: number | null, basis: Basis): number {
  if (basis === "cycle") return Math.floor(at(l, modelCt ?? l.cycle_time_sec)) || l.per_shift_capacity;
  if (modelCt) return Math.floor(at(l, modelCt) * (actualVsCycle(l) ?? 1) + 1e-9);
  return l.per_shift_capacity || Math.floor(at(l, l.cycle_time_sec));
}

export type LoadMonth = { qty: number; shifts: number; perDay: number; util: number; planned: number; men: number; short: number };
export type LineLoad = { line: CapLine; models: (LineModel & { pcs: number; qty: number[] })[]; months: LoadMonth[]; noCapacity: boolean };

export function lineLoad(line: CapLine, all: LineModel[], prod: Record<string, number[]>, wd: number[], basis: Basis): LineLoad {
  const models = all
    .filter((m) => m.line_id === line.id)
    .map((m) => ({ ...m, pcs: pcsPerShift(line, m.cycle_time_sec, basis), qty: wd.map((_, k) => ((prod[m.product_id]?.[k] ?? 0) * m.share_pct) / 100) }));
  const months = wd.map((days, k) => {
    const qty = models.reduce((a, m) => a + m.qty[k], 0);
    const shifts = models.reduce((a, m) => a + (m.pcs > 0 ? m.qty[k] / m.pcs : 0), 0);
    const perDay = Math.max(days > 0 ? shifts / days : 0, line.fixed_shifts ?? 0);
    const util = perDay / line.max_shifts;
    const planned = autoShifts(perDay);
    return { qty, shifts, perDay, util, planned, men: planned * line.man_per_shift, short: util > 1 ? Math.ceil(qty * (1 - 1 / util) - 1e-6) : 0 };
  });
  return { line, models, months, noCapacity: models.some((m) => m.pcs <= 0 && m.qty.some((q) => q > 0)) };
}

/** % of a model's production that is aligned to a line: 0 = on no line, under 100 = part of it is on no line */
export const aligned = (product_id: string, all: LineModel[]) => Math.min(100, all.reduce((a, m) => a + (m.product_id === product_id ? m.share_pct : 0), 0));

// ---------- Takt time and OEE ----------
// takt time    = work time ÷ pieces needed            (a piece must come out every … seconds)
// required OEE = plan qty × cycle time ÷ work time    (known when planning)
// actual OEE   = OK pieces × cycle time ÷ work time   (known after production, from Daily production)
// Work time is the full shift here (7 h = 25,200 sec): the 90% of the formula above is itself an assumed OEE.

/** share of the shift; null when a needed cycle time is missing */
export type Need = { shifts: number; takt: number; oee: number | null };
export function lineNeed(load: LineLoad, k: number, days: number): Need[] {
  const { line, models } = load;
  const qty = load.months[k].qty;
  if (!(qty > 0) || !(days > 0)) return [];
  let work: number | null = 0; // seconds at cycle time, no losses
  for (const m of models) {
    if (!m.qty[k]) continue;
    const ct = m.cycle_time_sec ?? line.cycle_time_sec;
    work = ct && work !== null ? work + m.qty[k] * ct : null;
  }
  // 1, 2, 3 shifts a day, up to what the line can run
  return [1, 2, 3].filter((s) => s - 1 < line.max_shifts).map((s) => {
    const shifts = Math.min(s, line.max_shifts);
    const time = days * shifts * line.work_hours * 3600;
    return { shifts, takt: time / qty, oee: work === null ? null : work / time };
  });
}

/** OEE guessed from the pcs / shift typed for the line (the planner's Excel), until real production is entered */
export const guessOee = (l: CapLine) => (l.cycle_time_sec && l.per_shift_capacity ? (l.per_shift_capacity * l.cycle_time_sec) / (l.work_hours * 3600) : null);

export type Made = { prod_date: string; shift: string; line_id: string | null; product_id: string; actual_qty: number };
/** Actual OEE of a line over the shifts entered in Daily production; a shift with a model without cycle time is left out. */
export function actualOee(l: CapLine, models: LineModel[], made: Made[]): { oee: number; shifts: number } | null {
  const byShift = new Map<string, number | null>(); // seconds of good pieces
  for (const e of made) {
    if (e.line_id !== l.id) continue;
    const key = e.prod_date + "|" + e.shift;
    const ct = models.find((m) => m.line_id === l.id && m.product_id === e.product_id)?.cycle_time_sec ?? l.cycle_time_sec;
    const sum = byShift.has(key) ? byShift.get(key)! : 0;
    byShift.set(key, ct && sum !== null ? sum + e.actual_qty * ct : null);
  }
  const ok = [...byShift.values()].filter((s): s is number => s !== null);
  return ok.length ? { oee: ok.reduce((a, s) => a + s, 0) / (ok.length * l.work_hours * 3600), shifts: ok.length } : null;
}

// ---------- 6-month shift plan ----------
// People come on a 6-month contract, so a line runs the same shifts / day in all months. The heavy month is covered by
// making pieces earlier: the total made up to any month must reach the total needed up to it.
//   needed shifts = max over months of (shifts needed so far ÷ working days so far), rounded up to half a shift

const STEP = 0.5;
export type PlanMonth = { need: number; make: number; stock: number; short: number; free: number };
export type ShiftPlan = { needed: number; plan: number; men: number; months: PlanMonth[] };

export function shiftPlan(load: LineLoad, wd: number[]): ShiftPlan {
  const { line } = load;
  const need = load.months.map((m) => m.shifts);
  let n = 0, d = 0, level = 0;
  need.forEach((s, k) => { n += s; d += wd[k]; if (d > 0) level = Math.max(level, n / d); });
  const needed = Math.max(Math.ceil(level / STEP - 1e-9) * STEP, line.fixed_shifts ?? 0);
  const plan = line.plan_shifts ?? needed;
  // ponytail: one average pcs / shift for the line; models with very different cycle times make the early stock approximate
  const pcs = n > 0 ? load.months.reduce((a, m) => a + m.qty, 0) / n : 0;
  const cap = wd.map((x) => x * Math.min(plan, line.max_shifts)); // the line itself cannot run more
  // stock to have at the end of each month, so that the heavy months after it are covered; no earlier than needed
  const target = need.map(() => 0);
  for (let k = need.length - 2; k >= 0; k--) target[k] = Math.max(0, need[k + 1] + target[k + 1] - cap[k + 1]);
  let stock = 0;
  const months = need.map((s, k) => {
    const make = Math.min(cap[k], Math.max(0, s + target[k] - stock));
    stock += make - s; // under 0 = still owed, carried to the next month
    return { need: load.months[k].qty, make: Math.round(make * pcs), stock: Math.round(Math.max(0, stock) * pcs), short: Math.max(0, Math.ceil(-stock * pcs - 1e-6)) || 0, free: cap[k] - make };
  });
  return { needed, plan, men: plan * line.man_per_shift, months };
}

/** whole people for all lines together: always rounded up, once, on the total */
export const menTotal = (plans: ShiftPlan[], absent: number) => Math.ceil(plans.reduce((a, p) => a + p.men, absent) - 1e-9);
