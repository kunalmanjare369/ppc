import { test } from "node:test";
import assert from "node:assert/strict";
import { findHeader, guessMapping, parseCsv, readStock } from "./stock-file.ts";

test("SAP-style report: title rows, header found, columns guessed, batches summed", () => {
  const rows = parseCsv(
    'Stock overview,,,,\nPlant 1000,,,,\nMaterial,Description,Unrestricted,Quality Inspection,In Transit\nA72SW01592,"Button, PA","1,200",50,0\na72sw01592,Button PA,300,0,(20)\nX1,Other,5,,\n',
  );
  const h = findHeader(rows);
  assert.equal(h, 2);
  const m = guessMapping(rows[h]);
  assert.deepEqual(m, { code: 0, store: 2, quality: 3, git: 4 });
  const { byCode, fields } = readStock(rows, h, m);
  assert.deepEqual(fields, ["store", "quality", "git"]);
  assert.deepEqual(byCode.get("A72SW01592"), { store: 1500, quality: 50, git: -20 });
  assert.deepEqual(byCode.get("X1"), { store: 5, quality: 0, git: 0 });
});

test("Tally-style headers", () => {
  assert.deepEqual(guessMapping(["Item Code", "Item Name", "Closing Qty", "GRN Pending", "Line Stock", "Open PO"]), { code: 0, store: 2, grn_pending: 3, line_stock: 4, balance_mrp: 5 });
});
