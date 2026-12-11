import { createClient } from "@/lib/supabase/server";
import { loadDemandData } from "@/lib/data";
import { RegularView } from "./RegularView";
import type { Po } from "../rnd/PoBox";

export default async function Regular() {
  const sb = await createClient();
  const [d, pos] = await Promise.all([
    loadDemandData(),
    sb.from("customer_pos").select("id, customer_id, customer_part_no, po_no, po_date, rate, currency, stage, file_name, created_at").order("created_at", { ascending: false }),
  ]);
  return (
    <div className="space-y-4">
      <div>
        <h1 className="h1">Regular parts</h1>
        <p className="muted mt-1">Parts in the customer schedules that are already linked to our FG (not R&amp;D). They come here by themselves when you upload a schedule. Add each part&apos;s customer PO (PDF or screenshot): PO no. and basic price are read from it.</p>
      </div>
      <RegularView data={d} pos={(pos.data ?? []) as Po[]} hasAi={!!process.env.GEMINI_API_KEY} />
    </div>
  );
}
