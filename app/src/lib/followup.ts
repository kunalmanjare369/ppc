// Daily follow-up with R&D: every part sent to R&D and still without our part no. is followed up once a day.

export type Level = "urgent" | "escalate" | "due" | "done";
export type FollowPart = { rnd_sent_on: string; rnd_followup_on?: string | null; rnd_followups?: number };

const dayDiff = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);

/**
 * today, needYm: customer's first month with qty (y*12+m) or null.
 * urgent   = customer needs it this month or next
 * escalate = > 7 days with R&D and 3+ follow-ups already
 * due      = not followed up today (the day it was sent counts as today's contact)
 * done     = followed up today
 */
export function followLevel(p: FollowPart, today: string, needYm: number | null): { level: Level; waiting: number } {
  const waiting = dayDiff(p.rnd_sent_on, today);
  const last = p.rnd_followup_on && p.rnd_followup_on > p.rnd_sent_on ? p.rnd_followup_on : p.rnd_sent_on;
  if (last >= today) return { level: "done", waiting };
  const [y, m] = today.split("-").map(Number);
  const nowYm = y * 12 + m;
  if (needYm != null && needYm <= nowYm + 1) return { level: "urgent", waiting };
  if (waiting > 7 && (p.rnd_followups ?? 0) >= 3) return { level: "escalate", waiting };
  return { level: "due", waiting };
}

export const LEVEL_ORDER: Record<Level, number> = { urgent: 0, escalate: 1, due: 2, done: 3 };
