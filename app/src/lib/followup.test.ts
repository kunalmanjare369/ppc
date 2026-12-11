import { test } from "node:test";
import assert from "node:assert/strict";
import { followLevel } from "./followup.ts";

const ym = (y: number, m: number) => y * 12 + m;

test("R&D follow-up: due daily until done, urgent by need month, escalate after 3 follow-ups", () => {
  const today = "2026-12-12";
  assert.equal(followLevel({ rnd_sent_on: "2026-12-12" }, today, null).level, "done"); // sent today
  assert.equal(followLevel({ rnd_sent_on: "2026-12-10" }, today, ym(2027, 6)).level, "due");
  assert.equal(followLevel({ rnd_sent_on: "2026-12-10", rnd_followup_on: "2026-12-12" }, today, ym(2027, 1)).level, "done");
  assert.equal(followLevel({ rnd_sent_on: "2026-12-10", rnd_followup_on: "2026-12-11" }, today, ym(2027, 1)).level, "urgent"); // needed next month
  assert.equal(followLevel({ rnd_sent_on: "2026-12-01", rnd_followups: 3 }, today, null).level, "escalate");
  assert.equal(followLevel({ rnd_sent_on: "2026-12-01", rnd_followups: 2 }, today, null).level, "due");
  assert.equal(followLevel({ rnd_sent_on: "2026-12-01" }, today, null).waiting, 11);
});
