import Link from "next/link";
import { listPlans, loadDemandData } from "@/lib/data";
import { RequirementsView } from "./RequirementsView";

export default async function Requirements({ searchParams }: PageProps<"/requirements">) {
  const [d, plans] = await Promise.all([loadDemandData(), listPlans()]);
  const saved = (await searchParams).saved;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="h1">Customer requirements</h1>
          <p className="muted mt-1">Customer → delivery location → their part no. = our FG, month by month. The latest mail for each location wins.</p>
        </div>
        <div className="flex gap-2">
          <Link href="/customers" className="btn">Customers &amp; locations</Link>
          <Link href="/requirements/upload" className="btn-primary">+ Upload schedule</Link>
        </div>
      </div>
      {saved && <div className="rounded-2xl border border-brand-200 bg-brand-50 px-4 py-3 text-sm text-brand-800">Schedule saved. The figures below now include it.</div>}
      <RequirementsView data={d} plans={plans.map((p) => ({ id: p.id, name: p.name, start_month: p.start_month, n: p.working_days.length }))} />
    </div>
  );
}
