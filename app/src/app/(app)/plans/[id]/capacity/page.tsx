import { notFound } from "next/navigation";
import { loadPlan } from "@/lib/data";
import { CapacityPlanner } from "./CapacityPlanner";

export default async function Page({ params }: PageProps<"/plans/[id]/capacity">) {
  const data = await loadPlan((await params).id);
  if (!data) notFound();
  return <CapacityPlanner data={data} />;
}
