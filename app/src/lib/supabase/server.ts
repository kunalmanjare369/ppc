import { createServerClient } from "@supabase/ssr";
import { createClient as createAdminClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { connection } from "next/server";

/**
 * PPC_LOGIN_OFF=1 switches the login off: the server talks to the database with the secret
 * service-role key (never sent to the browser). Anyone with the site's link can then use the app.
 * Remove the variable (and redeploy) to bring the login back.
 */
export const LOGIN_OFF = process.env.PPC_LOGIN_OFF === "1";

export async function createClient() {
  if (LOGIN_OFF) {
    await connection(); // always read live data: without cookies() Next would freeze pages at build time
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!key) throw new Error("PPC_LOGIN_OFF=1 needs SUPABASE_SERVICE_ROLE_KEY set on the server.");
    return createAdminClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, key, { auth: { persistSession: false, autoRefreshToken: false } }) as unknown as Awaited<ReturnType<typeof sessionClient>>;
  }
  return sessionClient();
}

async function sessionClient() {
  const cookieStore = await cookies();
  return createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (list) => {
        try {
          list.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
        } catch {
          // called from a Server Component: the proxy refreshes the session instead
        }
      },
    },
  });
}
