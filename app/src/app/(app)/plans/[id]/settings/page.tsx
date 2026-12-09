import { notFound } from "next/navigation";
import { loadPlan } from "@/lib/data";
import { copyPlan, deletePlan } from "@/app/actions";
import { PlanSettingsForm } from "./PlanSettingsForm";

export default async function Settings({ params }: PageProps<"/plans/[id]/settings">) {
  const data = await loadPlan((await params).id);
  if (!data) notFound();
  const p = data.plan;
  return (
    <div className="grid max-w-5xl gap-5 lg:grid-cols-2">
      <PlanSettingsForm plan={p} />
      <div className="space-y-5">
        <form action={copyPlan} className="card space-y-3">
          <h2 className="font-semibold">New revision from this plan</h2>
          <p className="muted">
            Copies sales plan, stock and shifts. This plan&apos;s MRP becomes the new plan&apos;s &quot;tentative&quot;, so you see exactly what changed for each supplier.
          </p>
          <input type="hidden" name="base" value={p.id} />
          <input name="name" required className="input w-full" defaultValue={p.name.replace(/Rev(\d+)/, (_, x) => "Rev" + String(+x + 1).padStart(2, "0"))} />
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="roll" /> Roll forward one month (next month&apos;s plan: drops the first month)
          </label>
          <button className="btn-primary">Create revision</button>
        </form>
        <form action={deletePlan} className="card space-y-2">
          <h2 className="font-semibold text-red-800">Delete plan</h2>
          <p className="muted">Removes this plan with its sales, stock and shift data. Masters and BOM are kept.</p>
          <input type="hidden" name="id" value={p.id} />
          <button className="btn-danger">Delete this plan</button>
        </form>
      </div>
    </div>
  );
}
