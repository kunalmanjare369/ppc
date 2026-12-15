import { createClient } from "@/lib/supabase/server";
import { LinesGrid } from "./LinesGrid";

export default async function Lines() {
  const sb = await createClient();
  const { data } = await sb.from("lines").select("*").order("sort").order("name");
  return (
    <div className="space-y-3">
      <h1 className="h1">Assembly lines</h1>
      <p className="muted">Per-shift capacity drives shifts and load. Theoretical capacity = work hours × 3600 × efficiency ÷ cycle time; compare it with what the line really does.</p>
      <LinesGrid initial={data ?? []} />
    </div>
  );
}
