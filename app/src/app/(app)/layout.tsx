import { Nav } from "@/components/Nav";
import { signOut } from "@/app/actions";
import { createClient } from "@/lib/supabase/server";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const sb = await createClient();
  const { data } = await sb.auth.getClaims();
  return (
    <div className="flex min-h-screen">
      <aside className="print:hidden sticky top-0 flex h-screen w-52 shrink-0 flex-col border-r border-slate-200 bg-white p-3">
        <div className="mb-4 px-3">
          <div className="text-base font-semibold text-slate-900">PPC Desk</div>
          <div className="text-xs text-slate-500">Plan · Load · Material · Control</div>
        </div>
        <Nav />
        <form action={signOut} className="mt-auto border-t border-slate-100 px-3 pt-3">
          <div className="truncate text-xs text-slate-500">{data?.claims.email}</div>
          <button className="mt-1 text-xs text-indigo-700">Sign out</button>
        </form>
      </aside>
      <main className="min-w-0 flex-1 p-5">{children}</main>
    </div>
  );
}
