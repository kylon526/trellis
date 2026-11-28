import { NextResponse } from "next/server.js";
import { createClient } from "./server";

export async function requireAuthenticatedSupabase() {
  const sessionClient = await createClient();
  const {
    data: { user },
    error,
  } = await sessionClient.auth.getUser();

  if (error || !user) {
    return {
      response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
    };
  }

  return { supabase: sessionClient, user };
}
