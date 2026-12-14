import { test } from "node:test";
import assert from "node:assert/strict";
import { addMonths, planMonths, planRow, workDays } from "./prodplan.ts";

test("production = schedule + safety stock - stock, rounded up to the pack", () => {
  // safety stock 10 days of 5200 over 26 days = 2000; 6000 + 2000 - 1500 = 6500
  assert.deepEqual(planRow({ sched: 6000, fc: 5200, wd: 26, wdNext: 26, sd: 10, stock: 1500, pack: 50 }), { ss: 2000, opening: 1500, need: 6500, prod: 6500, excess: 0, perDay: 250 });
  assert.equal(planRow({ sched: 6000, fc: 5200, wd: 26, wdNext: 26, sd: 10, stock: 1490, pack: 50 }).prod, 6550); // 6510 → 6550
});

test("more stock than needed: production 0 and the excess", () => {
  const r = planRow({ sched: 1000, fc: 2600, wd: 26, wdNext: 26, sd: 10, stock: 2800, pack: 1 });
  assert.equal(r.prod, 0);
  assert.equal(r.excess, 800); // 1000 + 1000 - 2800
});

test("a ~20th stock: production left minus dispatch left is added to the stock", () => {
  assert.equal(planRow({ sched: 3000, fc: 0, wd: 25, wdNext: 26, sd: 10, stock: 1000, pack: 1, carry: -400 }).prod, 2400);
});

test("working days: Sundays off", () => {
  assert.equal(workDays("2026-12-01"), 27); // Dec 2026: 31 days, 4 Sundays
  assert.equal(workDays("2026-12-01", 21), 10); // 21–31 Dec: 11 days, one Sunday (27th)
  assert.equal(addMonths("2026-12-01", 1), "2027-01-01");
});

test("holidays come off the working days", () => {
  assert.equal(workDays("2026-12-01", 1, new Set(["2026-12-25"])), 26); // 27 Mon–Sat minus Christmas
  assert.equal(workDays("2026-12-01", 1, new Set(["2026-12-27"])), 27); // a holiday on a Sunday changes nothing
});

test("6 months roll: each closing stock opens the next month", () => {
  // month 1: 1000 + 10 days of 2600/26 (1000) - 500 = 1500, closing 500 + 1500 - 1000 = 1000
  // month 2: 2600 + 10 days of 2600/26 (1000) - 1000 = 2600, closing 1000
  // month 3 (last): forecast after it missing → safety stock from its own schedule: 2600 + 1000 - 1000 = 2600
  const r = planMonths({ sched: [1000, 2600, 2600, 0], wd: [26, 26, 26, 26], sd: 10, stock: 500, pack: 1 });
  assert.deepEqual(r.map((x) => [x.prod, x.closing]), [[1500, 1000], [2600, 1000], [2600, 1000]]);
});
