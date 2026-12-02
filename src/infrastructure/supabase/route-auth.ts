import { NextResponse } from "next/server.js";
import { createClient } from "./server";

export async function requireAuthenticatedSupabase(
  requireAuth: boolean = true
) {
  console.log("Debug: requireAuth is", requireAuth);
  const sessionClient = await createClient();
  let user = null;
  let error = null;

  if (requireAuth) {
    console.log("Debug: entering requireAuth block");
    const {
      data: { user: authUser },
      error: authError,
    } = await sessionClient.auth.getUser();
    user = authUser;
    error = authError;
    if (error || !user) {
      console.log("Debug: auth failed", error);
      return {
        response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
      };
    }
  }

  return { supabase: sessionClient, user: user as any };
}
