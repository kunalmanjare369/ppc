import { createClient } from "@/lib/supabase/server";

// Opens a stored customer PO (PDF or screenshot) in the browser.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const sb = await createClient();
  const { data: po } = await sb.from("customer_pos").select("file_path, file_name").eq("id", id).maybeSingle();
  if (!po?.file_path) return new Response("PO not found", { status: 404 });
  const { data, error } = await sb.storage.from("po-files").download(po.file_path);
  if (error || !data) return new Response("File not found", { status: 404 });
  return new Response(data, {
    headers: { "Content-Type": data.type || "application/pdf", "Content-Disposition": `inline; filename="${(po.file_name ?? "po.pdf").replace(/"/g, "")}"` },
  });
}
