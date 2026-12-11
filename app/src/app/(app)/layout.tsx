import { Nav, MobileNav } from "@/components/Nav";
import { signOut } from "@/app/actions";
import { createClient, LOGIN_OFF } from "@/lib/supabase/server";

function Logo() {
  return (
    <div className="flex items-center gap-2.5">
      <div className="grid h-9 w-9 place-items-center rounded-xl bg-brand-400 text-[15px] font-bold text-brand-950 shadow-[0_0_0_4px_rgba(72,183,124,0.15)]">P</div>
      <div>
        <div className="text-[15px] font-semibold leading-tight text-white">PPC Desk</div>
        <div className="text-[11px] text-white/50">Plan · Load · Material · Control</div>
      </div>
    </div>
  );
}

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const email = LOGIN_OFF ? "" : String((await (await createClient()).auth.getClaims()).data?.claims.email ?? "");
  return (
    <div className="min-h-screen md:flex">
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col bg-gradient-to-b from-[#0d3526] to-brand-950 p-4 md:flex print:hidden">
        <div className="mb-7 px-1 pt-1">
          <Logo />
        </div>
        <div className="flex-1 overflow-y-auto">
          <Nav />
        </div>
        {LOGIN_OFF ? (
          <div className="mt-4 rounded-2xl bg-amber-400/10 p-3 text-xs text-amber-200">Login is off: anyone with this link can open and edit.</div>
        ) : (
        <form action={signOut} className="mt-4 flex items-center gap-3 rounded-2xl bg-white/6 p-3">
          <div className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand-300 text-sm font-semibold uppercase text-brand-950">{email.slice(0, 1) || "?"}</div>
          <div className="min-w-0">
            <div className="truncate text-xs text-white/80" title={email}>{email}</div>
            <button className="text-xs text-brand-300 hover:text-brand-200">Sign out</button>
          </div>
        </form>
        )}
      </aside>
      <header className="space-y-3 bg-brand-950 p-3 md:hidden print:hidden">
        <Logo />
        <MobileNav />
      </header>
      <main className="min-w-0 flex-1 p-4 md:p-6 lg:p-8">{children}</main>
    </div>
  );
}
