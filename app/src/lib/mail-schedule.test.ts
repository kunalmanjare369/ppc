import { test } from "node:test";
import assert from "node:assert/strict";
import { parseMailSchedule, matchProduct, monthIndex } from "./mail-schedule.ts";
import type { Product } from "./engine.ts";

// The TM Seating mail of 29-Nov-2026 as it pastes from Outlook: one cell per line, blank line between,
// with the older Nov'26 schedule quoted underneath (must be ignored).
const cells = (a: (string | number)[]) => a.map((x) => `${x}\n\n`).join("");
const MAIL =
  "From: Avinash (TM Seating)\nSubject: Napino - Dec'26 Schedule\n\nDear Napino Team,\n\nMaterial is critical, part nos below.\n\n \n\nKindly refer Dec’26 schedule + next 2 month tentative schedule for RM planning and readiness.\n\nBhiwadi WH highly critical so need to maintain 1 month safety stock.\n\n" +
  cells(["Part Nos", "Description", "Vendor", "Dec'26", "Jan-27", "Feb-27"]) +
  cells(["E2TV-19089", "Q501/2- C/D2- Ventilation Switch RH -JIT", "NAPINO", 800, "Cutoff", "Cutoff"]) +
  cells(["E6TV7-14091", "Q502 VENTILATION WIRE HARNESS ASSY ", "NAPINO", 24000, 32000, 32000]) +
  cells(["E5TSEV-15012", "VENTILATION SWITCH RH -DRIVER SEAT     ", "NAPINO", 3700, 3342, 3735]) +
  cells(["E5TS5-11413", "PWR SWITCH PACK- LH(HIGH CURRENT SWITCH)", "NAPINO", 300, 1650, 2200]) +
  " \n\nThanks & Regards,\n\nAvinash\n\nFrom: Avinash Vahadne (TM Seating)\nSent: 04 November 2026 12:58\n\n" +
  cells(["Part Nos", "Description", "Vendor", "Nov-26", "Dec-26", "Jan-27"]) +
  cells(["E6TV7-14091", "Q502 VENTILATION WIRE ASSY", "NAPINO", 4800, 99999, 32000]);

test("Outlook one-cell-per-line mail: latest table only, months mapped, Cutoff = 0", () => {
  const s = parseMailSchedule(MAIL, "2026-12-01", 6);
  assert.deepEqual(s.months.map((m) => m.index), [0, 1, 2]);
  assert.equal(s.rows.length, 4);
  assert.deepEqual(s.rows[0], { part: "E2TV-19089", desc: "Q501/2- C/D2- Ventilation Switch RH -JIT", qty: [800, 0, 0, null, null, null], cutoff: true });
  assert.deepEqual(s.rows[1].qty, [24000, 32000, 32000, null, null, null]);
  assert.deepEqual(s.warnings, []);
});

test("tab-separated table, plan starting Jan: Dec is outside and skipped", () => {
  const s = parseMailSchedule("Part No\tDescription\tDec-26\tJan-27\tFeb-27\nE6TV7-43104\tVENT RH\t12,000\t21,000\t21000\nRegards", "2027-01-01", 6);
  assert.deepEqual(s.rows[0].qty, [21000, 21000, null, null, null, null]);
  assert.match(s.warnings[0], /Dec-26 is outside/);
});

test("a missing cell does not shift the rows", () => {
  const t = cells(["Part Nos", "Description", "Dec'26", "Jan-27"]) + cells(["E2TV-16003", "Boss mode", 800, 700]) + cells(["E2TV-11072", 300, 1000]) + "Thanks";
  const s = parseMailSchedule(t, "2026-12-01", 3);
  assert.deepEqual(s.rows.map((r) => [r.part, r.qty]), [["E2TV-16003", [800, 700, null]], ["E2TV-11072", [300, 1000, null]]]);
});

test("month labels", () => {
  assert.equal(monthIndex("Dec’26", "2026-12-01", 6), 0);
  assert.equal(monthIndex("January 2027", "2026-12-01", 6), 1);
  assert.equal(monthIndex("Mar", "2026-12-01", 6), 3);
  assert.equal(monthIndex("Jul-27", "2026-12-01", 6), null);
});

test("customer part no. matching: remembered first, then inside FG code or name", () => {
  const P = (id: string, code: string, name: string, customer_part_no: string | null = null) => ({ id, code, name, customer: "TM", line_id: null, safety_days: 10, customer_part_no }) as Product;
  const ps = [P("a", "FG-TM-E2TV19089", "SEAT VENT SWITCH-RH-MY22"), P("b", "FGVENTSWTSEV15012", "SEAT VENTILATION SWITCH-RH E5TSEV-15012"), P("c", "RFGX", "x", "E6TV7-43104")];
  assert.deepEqual(matchProduct("E2TV-19089", ps), { id: "a", sure: false });
  assert.deepEqual(matchProduct("E5TSEV-15012", ps), { id: "b", sure: false });
  assert.deepEqual(matchProduct("e6tv7 43104", ps), { id: "c", sure: true });
  assert.equal(matchProduct("E5TS5-11413", ps), null);
});
