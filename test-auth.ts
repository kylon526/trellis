import { requireAuthenticatedSupabase } from "./src/infrastructure/supabase/route-auth.ts";

async function test() {
  console.log("Calling without arguments...");
  const auth = await requireAuthenticatedSupabase();
  console.log("Auth result:", auth);
}

test();
