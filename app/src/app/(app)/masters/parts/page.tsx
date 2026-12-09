import { createClient } from "@/lib/supabase/server";
import { PartsGrid } from "./PartsGrid";

export default async function Parts() {
  const sb = await createClient();
  const { data } = await sb.from("parts").select("*").order("code").limit(10000);
  return (
    <div className="space-y-3">
      <h1 className="h1">Child parts</h1>
      <p className="muted">Supplier, rate, packing standard and default safety days used by MRP. A plan can override safety days per part.</p>
      <PartsGrid initial={data ?? []} />
    </div>
  );
}
