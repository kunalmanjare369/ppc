import { test } from "node:test";
import assert from "node:assert/strict";
import { actualOee, aligned, guessOee, lineLoad, lineNeed, menTotal, pcsPerShift, shiftPlan, type CapLine, type LineModel } from "./capacity.ts";

const line = (o: Partial<CapLine>): CapLine => ({ id: "L", name: "L", per_shift_capacity: 0, man_per_shift: 0, cycle_time_sec: null, shift_minutes: 378, work_hours: 7, efficiency_pct: 90, max_shifts: 3, fixed_shifts: null, now_shifts: null, plan_shifts: null, ...o });
const model = (o: Partial<LineModel>): LineModel => ({ product_id: "p", line_id: "L", share_pct: 100, cycle_time_sec: null, ...o });
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 0.005, `${a} != ${b}`);

test("pcs per shift at cycle time = the planner's Sheet1 (378 net minutes)", () => {
  for (const [ct, pcs] of [[40, 567], [37, 612], [60, 378], [84, 270], [120, 189]]) assert.equal(pcsPerShift(line({ cycle_time_sec: ct }), null, "cycle"), pcs);
});

test("actual capacity wins; a slower model is scaled by the line's efficiency", () => {
  const svl = line({ per_shift_capacity: 450, cycle_time_sec: 40 });
  assert.equal(pcsPerShift(svl, null, "actual"), 450);
  assert.equal(pcsPerShift(svl, 80, "actual"), 225); // twice the cycle time = half the pieces
  assert.equal(pcsPerShift(line({ per_shift_capacity: 75 }), null, "cycle"), 75); // no cycle time: the typed capacity
});

test("workbook Dec-26: TM Ventilation 50,926 pcs at 550 / shift, 26 days", () => {
  const r = lineLoad(line({ per_shift_capacity: 550, man_per_shift: 4 }), [model({})], { p: [50926] }, [26], "actual").months[0];
  near(r.shifts, 92.593);
  near(r.perDay, 3.561); // the 2 shifts planned in the workbook leave 22,326 short
  near(r.util, 1.187);
  assert.equal(r.short, 50926 - 550 * 3 * 26); // = 8,026 even with 3 shifts
});

test("models with different cycle times add up in shifts, not in pieces", () => {
  const l = line({ per_shift_capacity: 100, cycle_time_sec: 226.8, man_per_shift: 2 });
  const r = lineLoad(l, [model({}), model({ product_id: "q", cycle_time_sec: 453.6 })], { p: [1000], q: [1000] }, [25], "actual").months[0];
  near(r.shifts, 30); // 1000 / 100 + 1000 / 50
  near(r.perDay, 1.2);
  near(r.men, 2.4);
});

test("share, fixed shifts and alignment", () => {
  const ms = [model({ share_pct: 60 }), model({ line_id: "M", share_pct: 30 })];
  assert.equal(lineLoad(line({ per_shift_capacity: 10 }), ms, { p: [1000] }, [20], "actual").months[0].qty, 600);
  assert.equal(aligned("p", ms), 90);
  assert.equal(aligned("x", ms), 0);
  const pad = lineLoad(line({ man_per_shift: 3, fixed_shifts: 1 }), [], {}, [26], "actual").months[0]; // Pad Printing
  assert.deepEqual([pad.planned, pad.men], [1, 3]);
});

test("a model with production on a line without capacity is flagged", () => {
  assert.equal(lineLoad(line({}), [model({})], { p: [5] }, [26], "actual").noCapacity, true);
});

test("takt and required OEE: TM Ventilation, workbook Dec-26", () => {
  const l = line({ per_shift_capacity: 550, cycle_time_sec: 37 });
  const n = lineNeed(lineLoad(l, [model({})], { p: [50926] }, [26], "actual"), 0, 26);
  assert.equal(n.length, 3);
  near(n[2].takt, (26 * 3 * 25200) / 50926); // 38.6 sec
  near(n[2].oee!, 0.9586);
  near(n[0].oee!, n[2].oee! * 3); // one shift needs three times as much
  near(guessOee(l)!, 0.8075); // 550 of 681: under 96%, so not possible
});

test("required OEE: limits and missing cycle time", () => {
  const load = (l: CapLine, ms: LineModel[]) => lineNeed(lineLoad(l, ms, { p: [1000], q: [1000] }, [25], "cycle"), 0, 25);
  assert.deepEqual(load(line({ cycle_time_sec: 60, max_shifts: 1.5 }), [model({})]).map((x) => x.shifts), [1, 1.5]);
  assert.equal(load(line({ cycle_time_sec: null }), [model({})])[0].oee, null); // takt still known
  near(load(line({ cycle_time_sec: 60 }), [model({}), model({ product_id: "q", cycle_time_sec: 120 })])[0].oee!, (1000 * 60 + 1000 * 120) / (25 * 25200));
  assert.deepEqual(load(line({ cycle_time_sec: 60 }), []), []);
});

test("actual OEE from daily production: OK pieces, per shift, only this line", () => {
  const l = line({ cycle_time_sec: 40 });
  const e = (o: object) => ({ prod_date: "2026-12-01", shift: "A", line_id: "L", product_id: "p", actual_qty: 0, ...o });
  near(actualOee(l, [], [e({ actual_qty: 450 })])!.oee, 0.714);
  const r = actualOee(l, [model({ product_id: "q", cycle_time_sec: 80 })], [e({ actual_qty: 225 }), e({ product_id: "q", actual_qty: 112.5 }), e({ shift: "B" }), e({ line_id: "M", actual_qty: 900 })])!;
  near(r.oee, 0.357); // two models in shift A count as one shift; shift B made nothing
  assert.equal(r.shifts, 2);
  assert.equal(actualOee(line({}), [], [e({ actual_qty: 5 })]), null); // no cycle time
  assert.equal(actualOee(l, [], []), null);
});

const WD = [26, 26, 26, 26, 27, 26];
const planOf = (l: CapLine, qty: number[]) => shiftPlan(lineLoad(l, [model({})], { p: qty }, WD, "actual"), WD);

test("shift plan: SVL in the workbook, heavy February covered by stock made in January", () => {
  const p = planOf(line({ per_shift_capacity: 450, man_per_shift: 3 }), [12587, 14428, 27754, 17397, 16575, 16805]);
  assert.deepEqual([p.needed, p.plan, p.men], [2, 2, 6]);
  assert.deepEqual(p.months.map((m) => m.make), [12587, 18782, 23400, 17397, 16575, 16805]);
  assert.deepEqual(p.months.map((m) => m.stock), [0, 4354, 0, 0, 0, 0]); // not more or earlier than needed
  assert.ok(p.months.every((m) => m.short === 0));
});

test("shift plan: too few shifts typed = short, carried until it is made", () => {
  const p = planOf(line({ per_shift_capacity: 450, man_per_shift: 3, plan_shifts: 1.5 }), [12587, 14428, 27754, 17397, 16575, 16805]);
  assert.equal(p.needed, 2);
  assert.equal(p.men, 4.5);
  assert.deepEqual(p.months.map((m) => m.short), [0, 0, 2119, 1966, 316, 0]);
  assert.equal(planOf(line({ per_shift_capacity: 450, plan_shifts: 0 }), [100, 0, 0, 0, 0, 0]).months[5].short, 100);
});

test("shift plan: more than 3 shifts needed (TM Ventilation)", () => {
  const p = planOf(line({ per_shift_capacity: 550, man_per_shift: 4 }), [50926, 58872, 71108, 58900, 59754, 60608]);
  assert.deepEqual([p.needed, p.men], [4.5, 18]);
  assert.equal(p.months[5].short, 360168 - 550 * 3 * 157); // the line itself stays at 3
});

test("shift plan: whole workbook = 62 people, rounded once on the total", () => {
  const all: [number[], number, number][] = [
    [[359, 400, 495, 394, 400, 406], 75, 1], [[12587, 14428, 27754, 17397, 16575, 16805], 450, 3], [[50926, 58872, 71108, 58900, 59754, 60608], 550, 4],
    [[1445, 1700, 2009, 1675, 1700, 1725], 145, 1], [[7275, 8154, 11801, 8282, 8400, 8518], 550, 4], [[7300, 7500, 7500, 7500, 7500, 7500], 230, 3],
    [[1777, 5778, 8829, 6092, 6179, 6266], 150, 2], [[22513, 33441, 50616, 41571, 38069, 38574], 700, 6], [[0, 0, 2595, 4036, 1683, 1715], 400, 5], [[926, 825, 813, 830, 1030, 1045], 100, 3],
  ];
  const plans = all.map(([q, pcs, men]) => planOf(line({ per_shift_capacity: pcs, man_per_shift: men }), q));
  plans.push(shiftPlan(lineLoad(line({ man_per_shift: 3, fixed_shifts: 1 }), [], {}, WD, "actual"), WD)); // Pad Printing
  assert.equal(menTotal(plans, 3), 62);
});
