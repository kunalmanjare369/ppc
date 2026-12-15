import { test } from "node:test";
import assert from "node:assert/strict";
import { judge, lineDay, lineMonth, makesHere, type DayData } from "./daycheck.ts";

const L = { id: "L", name: "Home", under_pct: 5, over_pct: 10 };
const D = "2026-12-16";
const made = (prod_date: string, product_id: string, actual_qty: number, line_id = "L") => ({ prod_date, product_id, actual_qty, line_id });
const data = (o: Partial<DayData>): DayData => ({
  date: D, holidays: ["2026-12-25"], wd: 10, month: { me: 60, you: 40 }, planSaved: true, lines: [L], products: [],
  models: [{ product_id: "me", line_id: "L", share_pct: 100 }, { product_id: "you", line_id: "L", share_pct: 100 }], made: [], marks: [], ...o,
});
const v = (r: { rows: { product_id: string; verdict: string }[] }) => Object.fromEntries(r.rows.map((x) => [x.product_id, x.verdict]));

test("limits: 3,800 planned, 4,000 is accepted, 3,500 is not", () => {
  assert.equal(judge(3800, 4000, L), "ok");
  assert.equal(judge(3800, 3500, L), "short");
  assert.equal(judge(3800, 4181, L), "over");
  assert.equal(judge(100, 95, L), "ok");
  assert.equal(judge(100, 110, L), "ok");
  assert.equal(judge(0, 5, L), "extra");
});

test("chapati: planned 6 + 4, eaten 4 + 6: the total is right, the models are swapped", () => {
  const r = lineDay(data({ made: [made(D, "me", 4), made(D, "you", 6)] }), L, D);
  assert.deepEqual([r.plan, r.made, r.verdict, r.swapped], [10, 10, "ok", true]);
  assert.deepEqual(v(r), { me: "short", you: "over" });
  const right = lineDay(data({ made: [made(D, "me", 2), made(D, "me", 4), made(D, "you", 4)] }), L, D); // two shifts add up
  assert.deepEqual([right.swapped, v(right)], [false, { me: "ok", you: "ok" }]);
});

test("a day without entry is not a shortage; Sunday and holiday have no plan; a typed plan wins", () => {
  const none = lineDay(data({}), L, D);
  assert.deepEqual([none.entered, none.plan, none.rows.some((r) => r.open)], [false, 10, false]);
  assert.equal(lineDay(data({}), L, "2026-12-20").plan, 0);
  assert.equal(lineDay(data({}), L, "2026-12-25").plan, 0);
  const mark = { prod_date: D, line_id: "L", product_id: "me", plan_qty: 0, reason: null, action: null };
  assert.deepEqual(v(lineDay(data({ marks: [mark], made: [made(D, "me", 3), made(D, "you", 4)] }), L, D)), { me: "extra", you: "ok" });
});

test("a point stays open until reason and countermeasure are written", () => {
  const m = [made(D, "me", 3), made(D, "you", 4)];
  const mark = { prod_date: D, line_id: "L", product_id: "me", plan_qty: null, reason: "Material short", action: null as string | null };
  const open = (d: DayData) => lineDay(d, L, D).rows.filter((r) => r.open).length;
  assert.equal(open(data({ made: m, marks: [mark] })), 1);
  assert.equal(open(data({ made: m, marks: [{ ...mark, action: "Order 2 days earlier" }] })), 0);
});

test("month: 500 made of the 1,000 planned so far; only entered days up to the date count", () => {
  const r = lineMonth(data({
    month: { me: 5000 }, models: [{ product_id: "me", line_id: "L", share_pct: 100 }],
    made: [made("2026-12-14", "me", 250), made("2026-12-15", "me", 250), made("2026-12-17", "me", 9999), made(D, "me", 500, "M")],
  }), L);
  assert.deepEqual([r.days, r.plan, r.made, r.verdict], [2, 1000, 500, "short"]);
  assert.deepEqual([r.rows[0].month, r.rows[0].left], [5000, 4500]);
  assert.deepEqual(r.open, [{ date: "2026-12-14", n: 1 }, { date: "2026-12-15", n: 1 }]);
});

test("a model split over two lines counts on both, one that passes through only on its main line", () => {
  assert.equal(makesHere({ line_id: "SVL", share_pct: 100 }, "VECV"), false);
  assert.equal(makesHere({ line_id: "VECV", share_pct: 100 }, "VECV"), true);
  assert.equal(makesHere({ line_id: "M", share_pct: 40 }, "L"), true);
  assert.equal(lineDay(data({ month: { me: 100 }, models: [{ product_id: "me", line_id: "L", share_pct: 60 }] }), L, D).plan, 6);
});
