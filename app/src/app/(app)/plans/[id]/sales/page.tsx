import { notFound } from "next/navigation";
import { loadPlan } from "@/lib/data";
import { SalesPlanner } from "./SalesPlanner";

export default async function Page({ params }: PageProps<"/plans/[id]/sales">) {
  const data = await loadPlan((await params).id);
  if (!data) notFound();
  return <SalesPlanner data={data} />;
}
