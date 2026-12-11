"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { createBrowserClient } from "@supabase/ssr";

export default function Login() {
  const [mode, setMode] = useState<"in" | "up">("in");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    const f = new FormData(e.currentTarget);
    const sb = createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
    const creds = { email: String(f.get("email")), password: String(f.get("password")) };
    const { data, error } = mode === "in" ? await sb.auth.signInWithPassword(creds) : await sb.auth.signUp(creds);
    setBusy(false);
    if (error) return setErr(error.message);
    if (!data.session) return setErr("Account created. Confirm the email Supabase sent, then sign in.");
    router.replace("/");
    router.refresh();
  }
  return (
    <main className="grid min-h-screen lg:grid-cols-[1.1fr_1fr]">
      <section className="relative hidden overflow-hidden bg-gradient-to-br from-[#0d3526] via-brand-950 to-[#061a12] p-12 text-white lg:flex lg:flex-col">
        <div className="absolute -right-24 -top-24 h-96 w-96 rounded-full bg-brand-400/20 blur-3xl" />
        <div className="absolute -bottom-32 -left-16 h-96 w-96 rounded-full bg-brand-600/25 blur-3xl" />
        <div className="relative flex items-center gap-2.5">
          <div className="grid h-10 w-10 place-items-center rounded-xl bg-brand-400 font-bold text-brand-950">P</div>
          <span className="text-lg font-semibold">PPC Desk</span>
        </div>
        <div className="relative mt-auto max-w-md space-y-6">
          <h1 className="text-4xl font-bold leading-tight tracking-tight">Plan the month. Run the day. Never stop a line for material.</h1>
          <ul className="space-y-3 text-sm text-white/75">
            {["Customer schedule → production plan → shifts & manpower", "MRP with safety stock and supplier schedules", "Today's plan with shortages and operator moves"].map((t) => (
              <li key={t} className="flex items-center gap-3">
                <span className="grid h-6 w-6 place-items-center rounded-full bg-brand-400/20 text-brand-300">✓</span>
                {t}
              </li>
            ))}
          </ul>
        </div>
      </section>
      <section className="flex items-center justify-center bg-[#eef2ef] p-6">
        <form onSubmit={submit} className="card w-full max-w-sm space-y-5 p-8">
          <div>
            <div className="mb-4 grid h-10 w-10 place-items-center rounded-xl bg-brand-800 font-bold text-white lg:hidden">P</div>
            <h2 className="text-2xl font-bold tracking-tight">{mode === "in" ? "Welcome back" : "Create your account"}</h2>
            <p className="muted mt-1">Production planning &amp; control</p>
          </div>
          <label className="block text-sm font-medium text-slate-700">
            Email
            <input name="email" type="email" required autoComplete="email" className="input mt-1.5 w-full" />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Password
            <input name="password" type="password" required minLength={6} autoComplete={mode === "in" ? "current-password" : "new-password"} className="input mt-1.5 w-full" />
          </label>
          {err && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}
          <button className="btn-primary w-full py-2.5" disabled={busy}>
            {busy ? "Please wait…" : mode === "in" ? "Sign in" : "Create account"}
          </button>
          <button type="button" className="w-full text-center text-sm text-brand-700 hover:text-brand-900" onClick={() => setMode(mode === "in" ? "up" : "in")}>
            {mode === "in" ? "First time? Create an account" : "Have an account? Sign in"}
          </button>
        </form>
      </section>
    </main>
  );
}
