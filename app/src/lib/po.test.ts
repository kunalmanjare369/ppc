import { test } from "node:test";
import assert from "node:assert/strict";
import { parsePo, pickLine } from "./po.ts";

test("PO: read the AI's JSON and pick our part's line", () => {
  const mm = parsePo('```json\n{"po_no":"6760038686","po_date":"2026-12-09","currency":"INR","lines":[{"part_no":"1705AM200051C","description":"SWITCH SEAT VENT REAR RH","rate":"132.07","qty":"99,999.00"}]}\n```');
  assert.equal(mm?.poNo, "6760038686");
  assert.equal(mm?.poDate, "2026-12-09");
  assert.deepEqual(mm?.lines[0], { partNo: "1705AM200051C", description: "SWITCH SEAT VENT REAR RH", rate: 132.07, qty: 99999 });

  const lear = parsePo('{"po_no":"C2686917","po_date":"11/01/2026","currency":"INR","lines":[{"part_no":"L004302757NCP","description":"BOSS Mode proto Switch LH","rate":13750,"qty":35},{"part_no":"X1","rate":5}]}');
  assert.equal(lear?.poDate, null); // not ISO: left for the user
  assert.equal(pickLine(lear!.lines, "L004302757NCPAA")?.rate, 13750); // PO writes a shorter part no.
  assert.equal(pickLine(lear!.lines, "ZZZ"), null); // two lines, none ours
  assert.equal(pickLine(mm!.lines, "OTHER")?.rate, 132.07); // single line PO
  assert.equal(parsePo("not json"), null);
  assert.equal(parsePo('{"po_no":null}'), null);
});
