import { test } from "node:test";
import assert from "node:assert/strict";
import { dayPlan, lineCapacity } from "./dayplan.ts";

// Two FGs on line L1 share part P (1 per FG). Supplier sent only 300 of P.
// FG "urgent" has 1 day of cover, "later" 9 days. FG "other" on L1 uses part Q (plenty).
const base = () => ({
  fgs: [
    { id: "later", lineId: "L1", target: 400, cover: 9, monthBalance: 8000 },
    { id: "urgent", lineId: "L1", target: 400, cover: 1, monthBalance: 8000 },
    { id: "other", lineId: "L1", target: 200, cover: 5, monthBalance: 3000 },
  ],
  bom: [
    { product_id: "later", part_id: "P", qty: 1 },
    { product_id: "urgent", part_id: "P", qty: 1 },
    { product_id: "other", part_id: "Q", qty: 2 },
  ],
  stock: new Map([["P", 300], ["Q", 100000]]),
  lines: [{ id: "L1", capPerShift: 600, menStd: 8, shifts: 2, men: 8 }],
  qty: new Map<string, number>(),
});

test("shared short part goes to the most urgent FG first; spare capacity is pulled forward", () => {
  const r = dayPlan(base());
  const by = Object.fromEntries(r.fgs.map((f) => [f.id, f]));
  assert.equal(by.urgent.rank, 1);
  assert.equal(by.urgent.plan, 300); // all 300 of P
  assert.equal(by.urgent.short, 100);
  assert.deepEqual(by.urgent.limiting, { partId: "P", have: 300, need: 400 });
  assert.equal(by.later.plan, 0); // nothing left
  assert.equal(by.later.short, 400);
  assert.equal(by.other.plan, 200);
  // line: 1200 capacity, 500 planned -> 700 spare goes to "other" (has material + balance)
  assert.equal(by.other.pullForward, 700);
  assert.equal(r.lines[0].plan, 500);
  assert.equal(r.lines[0].blocked, 2);
});

test("crew moved away: capacity scales, planner override respected", () => {
  const d = base();
  d.lines[0].men = 4; // half the crew sent to another line
  assert.equal(lineCapacity(d.lines[0]), 600);
  d.qty.set("other", 50);
  const r = dayPlan(d);
  const by = Object.fromEntries(r.fgs.map((f) => [f.id, f]));
  assert.equal(by.other.plan, 50);
  assert.equal(by.other.pullForward, 0); // planner fixed it
  assert.equal(r.lines[0].freeMen, -4); // 4 short of standard
});

test("no material at all: line has nothing to run, whole crew is free", () => {
  const d = base();
  d.fgs = d.fgs.filter((f) => f.id !== "other");
  d.stock.set("P", 0);
  const r = dayPlan(d);
  assert.equal(r.lines[0].plan, 0);
  assert.equal(r.lines[0].menNeeded, 0);
  assert.equal(r.lines[0].freeMen, 8);
});

import { splitShifts } from "./dayplan.ts";
test("shift split: priority order, each shift filled, carry-over continues the same FG, last shift takes the rest", () => {
  const r = splitShifts([{ id: "a", plan: 400 }, { id: "b", plan: 500 }, { id: "c", plan: 50 }], 1200, 2);
  const view = r.map((s) => [s.shift, s.items.map((x) => `${x.item.id}${x.qty}`).join(" ")]);
  assert.deepEqual(view, [["A", "a400 b200"], ["B", "b300 c50"]]); // b carries on into B: no extra setup
  assert.deepEqual(splitShifts([{ id: "a", plan: 1000 }], 1200, 2).map((s) => s.items.map((x) => x.qty)), [[600], [400]]);
  assert.deepEqual(splitShifts([{ id: "a", plan: 10 }], 100, 0), []);
});
