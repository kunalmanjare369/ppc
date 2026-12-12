import { notFound } from "next/navigation";
import { loadPlan } from "@/lib/data";
import { createClient } from "@/lib/supabase/server";
import { SalesPlanner } from "./SalesPlanner";

export default async function Page({ params }: PageProps<"/plans/[id]/sales">) {
  const data = await loadPlan((await params).id);
  if (!data) notFound();
  const { data: stock } = await (await createClient()).from("fg_stock").select("product_id, kind, qty, as_on");
  return <SalesPlanner data={data} stock={stock ?? []} />;
}
