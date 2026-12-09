import { notFound } from "next/navigation";
import { loadPlan } from "@/lib/data";
import { MrpPlanner } from "./MrpPlanner";

export default async function Page({ params }: PageProps<"/plans/[id]/mrp">) {
  const data = await loadPlan((await params).id);
  if (!data) notFound();
  return <MrpPlanner data={data} />;
}
