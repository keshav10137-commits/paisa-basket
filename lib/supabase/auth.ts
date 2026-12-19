import { createClient } from "./server";
import { hasSupabaseConfig } from "./config";

export async function authenticatedClient() {
  if (!hasSupabaseConfig()) return { status: "unconfigured" as const };
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user || data.user.is_anonymous)
    return { status: "unauthorized" as const };
  return { status: "ok" as const, supabase, user: data.user };
}
