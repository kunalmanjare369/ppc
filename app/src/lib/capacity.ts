// Capacity utilization and manpower per assembly line (the planner's "Shift Calculation" + "Manpower Calculation" sheets):
//   pcs / shift   = work hours × 60 × 60 × efficiency % ÷ cycle time   (7 h × 3600 × 90% ÷ 40 sec = 567; or the actual pcs typed for the line)
//                   shift_minutes = work hours × 60 × efficiency %, kept by the database
//   shifts needed = Σ production qty of the line's models ÷ pcs / shift
//   shifts / day  = shifts needed ÷ working days
//   utilization   = shifts / day ÷ shifts the line can run per day
//   men           = men / shift × shifts / day (rounded up to 0.1)
import { autoShifts, type Line } from "./engine.ts";

export type CapLine = Line & { work_hours: number; efficiency_pct: number; max_shifts: number; fixed_shifts: number | null };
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
