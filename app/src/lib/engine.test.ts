// Run: npm test   (node's built-in runner, TS stripped natively)
// Expected numbers are taken from the planner's own workbooks.
import { test } from "node:test";
import assert from "node:assert/strict";
import { netting, computePlan, adherence, type PlanData } from "./engine.ts";

const WD = [26, 26, 26, 26, 27, 26];

test("FG plan matches Excel 'Prod. Quantity Calculation' row ISUZU (months 1-2)", () => {
  const r = netting([300, 400, 400, 400, 400, 400], WD, Array(6).fill(10), 95);
  assert.deepEqual(r.safetyStock.slice(0, 4), [154, 154, 154, 148]); // Excel M6,O6,Q6,S6
  assert.deepEqual(r.orders.slice(0, 2), [359, 400]); // Excel AK6, AL6
  assert.equal(r.closing[0], 154); // Excel AR6
  // Excel AM6 = 495 is a bug (nets against Line Stock not Total Stock); correct is 400
  assert.equal(r.orders[2], 400);
});

test("FG plan: Excel bug case SVL 4-speed, Feb must be 3992 not 11192", () => {
  const r = netting([3739, 3850, 3870, 4185, 3570, 3550], WD, Array(6).fill(10), 7200);
  assert.deepEqual(r.orders.slice(0, 3), [0, 1877, 3992]);
  // closing never drops below safety stock once production starts
  r.closing.forEach((c, i) => i > 0 && assert.ok(c >= r.safetyStock[i]));
});

test("MRP matches Excel 'MRP' row PA Button-MY22 (15 days first, 6 after)", () => {
  const gross = [44306, 51884, 54882, 42000, 42000, 42000];
  const r = netting(gross, Array(6).fill(26), [15, 6, 6, 6, 6, 6], 0);
  assert.equal(r.safetyStock[0], 29933); // Excel N14
  assert.equal(r.orders[0], 74239); // Excel AU14
  assert.equal(r.orders[1], 34616); // Excel AV14
});

test("pack standard rounds orders up, additional purchase lands in month 1", () => {
  const r = netting([100, 100], [25, 25], [0, 0], 0, 48, 10);
  assert.deepEqual(r.orders, [154, 48]); // ceil(100/48)*48 + 10, then 200-154=46 -> 48
  assert.deepEqual(r.closing, [54, 2]);
});

test("computePlan: BOM explosion, line load, manpower, alerts", () => {
  const d: PlanData = {
    plan: { id: "p", name: "t", start_month: "2026-12-01", working_days: [26, 26], stock_date: null, available_manpower: 1, absenteeism_men: 1, status: "draft", notes: null },
    lines: [{ id: "L", name: "Line A", per_shift_capacity: 10, man_per_shift: 2, cycle_time_sec: null, shift_minutes: 378 }],
    products: [{ id: "F", code: "FG1", name: "fg", customer: "C", line_id: "L", safety_days: 0 }],
    parts: [{ id: "P", code: "C1", name: "child", supplier: "S", unit_rate: 2, pack_std: 1, safety_days_first: 0, safety_days: 0, source: null, lead_time_days: 0 }],
    bom: [{ product_id: "F", part_id: "P", qty: 4 }],
    planProducts: [{ product_id: "F", sales: [520, 260], safety_days: 0, fg_stock: 0, wip: 0, line_stock: 0 }],
    planLines: [{ line_id: "L", shifts: [1, null] }],
    planParts: [],
  };
  const r = computePlan(d);
  assert.deepEqual(r.parts[0].gross, [2080, 1040]);
  assert.deepEqual(r.lines[0].requiredShifts, [2, 1]);
  assert.deepEqual(r.lines[0].shifts, [1, 1]); // month 1 overridden to 1 shift
  assert.deepEqual(r.lines[0].diff, [-260, 0]);
  assert.deepEqual(r.manpower, [3, 3]);
  assert.ok(r.alerts.some((a) => a.area === "Capacity"));
  assert.deepEqual(r.suppliers[0].value, [4160, 2080]);
});

test("adherence: run-rate needed to recover", () => {
  const a = adherence(2600, [{ prod_date: "x", product_id: "F", line_id: null, actual_qty: 800, rejected_qty: 0, downtime_min: 0 }], 26, 10);
  assert.equal(a.proRata, 1000);
  assert.equal(a.adherence, 0.8);
  assert.equal(a.requiredPerDay, 113); // (2600-800)/16
});

test("month 1 plans only the balance to dispatch, rounded up to the pack size", () => {
  const d: PlanData = {
    plan: { id: "p", name: "t", start_month: "2026-12-01", working_days: [26, 26], stock_date: null, available_manpower: 0, absenteeism_men: 0, status: "draft", notes: null },
    lines: [],
    products: [{ id: "F", code: "FG1", name: "fg", customer: "C", line_id: null, safety_days: 0, pack_size: 50 }],
    parts: [],
    bom: [],
    planProducts: [{ product_id: "F", sales: [10000, 2000], safety_days: 0, fg_stock: 1500, wip: 0, line_stock: 0, dispatched: 4000 }],
    planLines: [],
    planParts: [],
  };
  assert.equal(computePlan(d).fg[0].net.orders[0], 4500); // (10000 - 4000) - 1500, not 8500
  d.planProducts[0].fg_stock = 1490;
  assert.equal(computePlan(d).fg[0].net.orders[0], 4550); // 4510 rounded up to 50
});
