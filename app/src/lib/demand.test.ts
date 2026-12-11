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
