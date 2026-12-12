import { test } from "node:test";
import assert from "node:assert/strict";
import { latestDemand } from "./demand.ts";

test("latest schedule wins per location, part and month; change vs earlier kept", () => {
  const S = (id: string, received_on: string) => ({ id, customer_id: "tm", received_on, subject: null, created_at: "2026-12-01T00:00:00Z" });
  const L = (schedule_id: string, location_id: string, part: string, month: string, qty: number) => ({ schedule_id, location_id, customer_part_no: part, description: null, month, qty, firm: false, cutoff: false });
  const rows = latestDemand(
    [S("nov", "2026-10-30"), S("dec", "2026-11-30")],
    [
      L("dec", "sanand", "E2TV-19089", "2026-12-01", 3500), // listed first but newer
      L("nov", "sanand", "E2TV-19089", "2026-12-01", 2597),
      L("nov", "sanand", "E2TV-19089", "2026-11-01", 3810),
      L("nov", "bhiwadi", "E2TV19089", "2026-12-01", 800), // other location stays apart
    ],
  );
  const sanand = rows.find((r) => r.location_id === "sanand")!;
  assert.deepEqual(sanand.cells.get("2026-12-01"), { qty: 3500, firm: false, cutoff: false, prev: 2597 });
  assert.equal(sanand.cells.get("2026-11-01")!.qty, 3810); // not in the newer mail: kept
  assert.equal(rows.find((r) => r.location_id === "bhiwadi")!.cells.get("2026-12-01")!.qty, 800);
});

test("changing the dispatch-to company between mails does not double the demand", () => {
  const S = (id: string, received_on: string) => ({ id, customer_id: "tm", received_on, subject: null, created_at: "2026-12-01T00:00:00Z" });
  const L = (schedule_id: string, ship_to_id: string | null, qty: number) => ({ schedule_id, location_id: "sanand", ship_to_id, customer_part_no: "E2TV-11044", description: null, month: "2027-01-01", qty, firm: false, cutoff: false });
  const rows = latestDemand([S("jan", "2026-12-01"), S("feb", "2027-01-02")], [L("jan", null, 2700), L("feb", "xyz", 3000)]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].cells.get("2027-01-01")!.qty, 3000);
  assert.equal(rows[0].ship_to_id, "xyz"); // the latest mail's dispatch company
});

test("a part left out of later mails for the same location is counted as missed", () => {
  const S = (id: string, received_on: string) => ({ id, customer_id: "tm", received_on, subject: null, created_at: "2026-12-01T00:00:00Z" });
  const L = (schedule_id: string, location_id: string, part: string) => ({ schedule_id, location_id, customer_part_no: part, description: null, month: "2027-01-01", qty: 10, firm: false, cutoff: false });
  const rows = latestDemand(
    [S("a", "2026-10-01"), S("b", "2026-11-01"), S("c", "2026-12-01"), S("x", "2026-12-05")],
    [L("a", "sanand", "OLD"), L("a", "sanand", "KEEP"), L("b", "sanand", "KEEP"), L("c", "sanand", "KEEP"), L("x", "pune", "OTHER")],
  );
  const old = rows.find((r) => r.part === "OLD")!;
  assert.equal(old.missed, 2); // left out of b and c; the Pune mail does not count
  assert.equal(old.missingSince, "2026-11-01");
  assert.equal(rows.find((r) => r.part === "KEEP")!.missed, 0);
});
