import { createClient } from "@supabase/supabase-js";
import { getSupabaseAdminEnv } from "@/src/infrastructure/runtime/env";

export function createAdminClient() {
  const { url, serviceRoleKey } = getSupabaseAdminEnv();

  return createClient(
    url,
    serviceRoleKey
  );
}
