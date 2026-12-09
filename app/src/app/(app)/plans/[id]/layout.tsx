import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { Tabs } from "@/components/Nav";
import { monthLabels } from "@/lib/engine";

export default async function PlanLayout({ children, params }: LayoutProps<"/plans/[id]">) {
  const { id } = await params;
  const sb = await createClient();
  const { data: plan } = await sb.from("plans").select("*").eq("id", id).maybeSingle();
  if (!plan) notFound();
  const months = monthLabels(plan.start_month, plan.working_days.length);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="h1">{plan.name}</h1>
          <p className="muted">
            {months[0]} to {months[months.length - 1]} · working days {plan.working_days.join(" / ")} · <span className="chip bg-slate-100 text-slate-700">{plan.status}</span>
          </p>
        </div>
        <a href={`/api/plans/${id}/export`} className="btn">Download Excel</a>
      </div>
      <Tabs
        base={`/plans/${id}`}
        tabs={[
          ["", "Overview"],
          ["/sales", "1 · Sales & production plan"],
          ["/capacity", "2 · Capacity & manpower"],
          ["/mrp", "3 · MRP (child parts)"],
          ["/suppliers", "4 · Supplier schedule"],
          ["/settings", "Settings"],
        ]}
      />
      {children}
    </div>
  );
}
