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
    <main className="flex min-h-screen items-center justify-center bg-slate-100 p-4">
      <form onSubmit={submit} className="card w-full max-w-sm space-y-4 p-6 shadow-sm">
        <div>
          <div className="text-lg font-semibold">PPC Desk</div>
          <p className="muted">Production planning & control</p>
        </div>
        <label className="block text-sm">
          Email
          <input name="email" type="email" required autoComplete="email" className="input mt-1 w-full" />
        </label>
        <label className="block text-sm">
          Password
          <input name="password" type="password" required minLength={6} autoComplete={mode === "in" ? "current-password" : "new-password"} className="input mt-1 w-full" />
        </label>
        {err && <p className="text-sm text-red-700">{err}</p>}
        <button className="btn-primary w-full justify-center" disabled={busy}>
          {busy ? "Please wait…" : mode === "in" ? "Sign in" : "Create account"}
        </button>
        <button type="button" className="w-full text-center text-sm text-indigo-700" onClick={() => setMode(mode === "in" ? "up" : "in")}>
          {mode === "in" ? "First time? Create an account" : "Have an account? Sign in"}
        </button>
      </form>
    </main>
  );
}
