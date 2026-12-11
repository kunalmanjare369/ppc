import { NextResponse } from "next/server";
import { createClient, LOGIN_OFF } from "@/lib/supabase/server";
import { parseWorkbooks, saveImport } from "@/lib/excel-import";

export async function POST(req: Request) {
  const sb = await createClient();
  const { data } = LOGIN_OFF ? { data: { user: true } } : await sb.auth.getUser();
  if (!data.user) return NextResponse.json({ error: "Sign in first" }, { status: 401 });
  const form = await req.formData();
  const files = form.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
  if (!files.length) return NextResponse.json({ error: "Choose at least one .xlsx file" }, { status: 400 });
  try {
    const parsed = await parseWorkbooks(await Promise.all(files.map((f) => f.arrayBuffer())));
    const res = await saveImport(sb, parsed, String(form.get("name") || "") || undefined);
    return NextResponse.json({ ...res, warnings: parsed.warnings });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 400 });
  }
}
