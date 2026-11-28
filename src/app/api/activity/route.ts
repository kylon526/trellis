import { NextResponse } from "next/server";
import { getRequestId, safeLogActivity } from "@/src/infrastructure/activity-log";
import { createAdminClient } from "@/src/infrastructure/supabase/admin";
import { requireAuthenticatedSupabase } from "@/src/infrastructure/supabase/route-auth";

const PUBLIC_ACTIONS = new Set(["auth.login.failed"]);
const AUTHENTICATED_ACTIONS = new Set([
  "auth.login.succeeded",
  "auth.password.changed",
]);

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const action = typeof body.action === "string" ? body.action : "";
  const requestId = getRequestId(req);

  if (PUBLIC_ACTIONS.has(action)) {
    await safeLogActivity(createAdminClient(), {
      actorType: "system",
      action,
      status: "failed",
      requestId,
      error: { reason: "authentication_failed" },
    });
    return NextResponse.json({ success: true });
  }

  if (!AUTHENTICATED_ACTIONS.has(action)) {
    return NextResponse.json({ error: "Unsupported activity action." }, { status: 400 });
  }

  const auth = await requireAuthenticatedSupabase();
  if ("response" in auth) return auth.response;

  await safeLogActivity(auth.supabase, {
    actorId: auth.user.id,
    actorType: "user",
    action,
    status: "succeeded",
    requestId,
  });

  return NextResponse.json({ success: true });
}
