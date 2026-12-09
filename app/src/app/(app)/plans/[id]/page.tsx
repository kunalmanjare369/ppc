import { notFound } from "next/navigation";
import { loadPlan } from "@/lib/data";
import { Overview } from "@/components/Overview";

export default async function PlanOverview({ params }: PageProps<"/plans/[id]">) {
  const data = await loadPlan((await params).id);
  if (!data) notFound();
  return <Overview data={data} />;
}
