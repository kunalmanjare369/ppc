import { createClient } from "@/lib/supabase/server";
import { listPlans, loadDayData, loadProdPlan } from "@/lib/data";
import { planRows, planSettings, planStart } from "@/lib/prodplan";
import type { CapLine, LineModel, Made } from "@/lib/capacity";
import { CapacityView } from "./CapacityView";

export default async function Capacity({ searchParams }: PageProps<"/capacity">) {
  const sp = await searchParams;
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const date = typeof sp.day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(sp.day) && !isNaN(Date.parse(sp.day)) ? sp.day : today;
  const sb = await createClient();
  const from = new Date();
  from.setDate(from.getDate() - 30);
  const [data, lines, models, plans, made] = await Promise.all([
    loadProdPlan(),
    sb.from("lines").select("*").order("sort").order("name"),
    sb.from("line_models").select("*"),
    listPlans(),
    // ponytail: newest 1000 entries (the API's page size) of the last 30 days; page through them if a month ever has more
    sb.from("daily_production").select("prod_date, shift, line_id, product_id, actual_qty").gte("prod_date", from.toISOString().slice(0, 10)).order("prod_date", { ascending: false }).limit(1000),
  ]);
  const failed = lines.error ?? models.error ?? made.error;
  if (failed) throw new Error(failed.message);
  const day = await loadDayData(date, data);
  // the same month and settings Production planning opens with (the saved plan if there is one)
  const { month } = planStart(data.stock);
  const { saved, set } = planSettings(data, month);
  const { rows, ms, wds } = planRows(data, month, set);
  return (
    <div className="space-y-4">
      <div>
        <h1 className="h1">Capacity & manpower</h1>
        <p className="muted mt-1">How many shifts each assembly line must run for the production plan, how full it is, and how many people that needs. 6 months.</p>
      </div>
      <CapacityView
        months={ms.slice(0, -1)}
        wd={wds.slice(0, -1)}
        planSaved={!!saved}
        hasStock={data.stock.length > 0}
        products={data.products.map(({ id, code, name, customer }) => ({ id, code, name, customer }))}
        prod={Object.fromEntries(rows.map((r) => [r.p.id, r.proj.map((o) => o.prod)]))}
        lines={lines.data as CapLine[]}
        models={models.data as LineModel[]}
        manpower={plans[0] ?? null}
        made={made.data as Made[]}
        day={day}
        first={typeof sp.tab === "string" ? sp.tab : undefined}
      />
    </div>
  );
}
