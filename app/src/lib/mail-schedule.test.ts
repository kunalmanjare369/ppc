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

// ---------- Customer requirement uploads (absolute months) ----------
import { parseText, parseGrid, mailMeta, ymOf, ymIso } from "./mail-schedule.ts";
const REF = ymOf("2026-12-01");
const iso = (ms: number[]) => ms.map(ymIso);

test("TM Sanand: 'Rev-00 For Dec'26', typo 'Jan'26' read as Jan-27", () => {
  const t = parseText(
    "From: Krunalsing Parmar (TM Seating) <Krunalsing.Parmar@tmseating.com>\nSent: Monday, November 30, 2026 10:04 PM\nSubject: RE: Dec'26 Schedule - NAPINO - Sanand Plant\n\nDear Napino Team,\n\n" +
      cells(["Part Nos", "Description", "Vendor", "Rev-00 For Dec'26", "Tentative forecast for Jan'26", "Tentative forecast for Feb'27"]) +
      cells(["E2TV-19089", "Q501/2- C/D2- Ventilation Switch RH -JIT", "Napino", 3500, 4942, 4942]) +
      cells(["E5TS5-11413", "PWR SWITCH PACK- LH(HIGH CURRENT SWITCH)", "Napino", 700, 1256, 1256]) +
      "Thanks & Regards,\n\nFrom: Krunalsing Parmar (TM Seating)\n\n" + cells(["Part Nos", "Description", "Vendor", "Rev-00 For Nov'26"]) + cells(["E2TV-19089", "x", "Napino", 3810]),
    REF,
  )!;
  assert.deepEqual(iso(t.months), ["2026-12-01", "2027-01-01", "2027-02-01"]);
  assert.deepEqual(t.rows.map((r) => [r.part, r.qty]), [["E2TV-19089", [3500, 4942, 4942]], ["E5TS5-11413", [700, 1256, 1256]]]);
  assert.match(t.warnings[0], /Jan'26.*Jan-27/);
});

test("Lear: Supplier column after the months, their stock table below is not demand", () => {
  const t = parseText(
    cells(["Part No", "Description", "Dec-26", "Jan-27", "Feb-27", "Mar-27", "Apr-27", "May-27", "Supplier"]) +
      cells(["L003301296NCPAA", "Power Switch", 0, 672, 803, 1179, 899, 886, "Napino"]) +
      cells(["L003302048NCPAA", "Power Switch-High", 600, 662, 854, 1245, 763, 797, "Napino"]) +
      "Napino warehouse stock details as on 30th Nov-26 as per your LR details :\n\n" +
      cells(["Part number", "description", "cumulative qty"]) + cells(["L003301296NCPAA", "Power Switch/High Current RH", 2000]) + "Thanks,\n",
    REF,
  )!;
  assert.equal(t.rows.length, 2);
  assert.deepEqual(t.rows[1].qty, [600, 662, 854, 1245, 763, 797]);
  assert.equal(t.rows[0].desc, "Power Switch");
  assert.deepEqual(t.warnings, []);
});

test("Mahle: 'Prat Number' heading and year-first months (26-NOV)", () => {
  const t = parseText(cells(["Prat Number", "Project", "26-NOV", "26-DEC", "27-JAN", "27-FEB", "27-MAR"]) + cells(["UD895001", "Pro 3000 12V", 1000, 1300, 1500, 1500, 1500]) + cells(["UL035001", "Pro 6000 24V", 0, 0, 300, 300, 300]) + "Regards.", REF)!;
  assert.deepEqual(iso(t.months), ["2026-11-01", "2026-12-01", "2027-01-01", "2027-02-01", "2027-03-01"]);
  assert.deepEqual(t.rows.map((r) => [r.part, r.desc, r.qty[4]]), [["UD895001", "Pro 3000 12V", 1500], ["UL035001", "Pro 6000 24V", 300]]);
});

test("Mahindra portal Excel: months over 'Requirement', plant per row", () => {
  const t = parseGrid(
    [
      [null, null, null, null, null, null, null, "December-2026", null, null, null, null, "January-2027"],
      ["Plant_Code", "Plant_Name", "Vendor_Code", "Vendor_Description", "Part_Code", "Part_Description", "Is_Critical", "Requirement", "Commitment", "Shortfall", "Reasons", "Comments", "Requirement", "Commitment"],
      ["LC05", "LMM Zaheerabad Plant", "DDN00051AC", "NAPINO", "1104AA300111N", "GRIP HANDLE LH", false, 14875, 14875, 0, null, null, 8500, 8500],
      ["CK01", "Chakan Plant", "DDN00051AC", "NAPINO", "1705AM200041N", "SWITCH REAR BLOWER", false, null, null, null, null, null, 253, 253],
    ],
    REF,
  )!;
  assert.deepEqual(iso(t.months), ["2026-12-01", "2027-01-01"]);
  assert.deepEqual(t.rows.map((r) => [r.plant, r.part, r.desc, r.qty]), [["LMM Zaheerabad Plant", "1104AA300111N", "GRIP HANDLE LH", [14875, 8500]], ["Chakan Plant", "1705AM200041N", "SWITCH REAR BLOWER", [null, 253]]]);
});

test("mail header: sender domains, subject, date", () => {
  const m = mailMeta("From: Ramesh, Gowtham <GRamesh@lear.com>\nSent: Monday, November 30, 2026 4:53 PM\nTo: x <a@napino.com>\nSubject: Reg - Napino Monthly Schedule Volume Details for Dec 2026\n");
  assert.deepEqual(m.domains, ["lear.com"]);
  assert.equal(m.subject, "Reg - Napino Monthly Schedule Volume Details for Dec 2026");
  assert.equal(m.sent, "2026-11-30");
});

test("trial mail from marketing: Qty column, no months (only in trial mode)", () => {
  const mail = "Dear PPC,\n\nPlease make trial parts for TM.\n\n" + cells(["Part No", "Description", "Trial Qty"]) + cells(["E7TV-20011", "VENT SWITCH RH NEW", 50]) + cells(["E7TV-20012", "VENT SWITCH LH NEW", 50]) + "Regards";
  assert.equal(parseText(mail, REF), null);
  const t = parseText(mail, REF, true)!;
  assert.deepEqual(iso(t.months), ["2026-12-01"]);
  assert.deepEqual(t.rows.map((r) => [r.part, r.desc, r.qty]), [["E7TV-20011", "VENT SWITCH RH NEW", [50]], ["E7TV-20012", "VENT SWITCH LH NEW", [50]]]);
  assert.deepEqual(parseText("Part No\tDescription\tQty\nX9-1\tTrial\t20\n", REF, true)!.rows[0].qty, [20]);
});
