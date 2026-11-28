import { requireAuthenticatedSupabase } from "@/src/infrastructure/supabase/route-auth";
import { rejectUntrustedOrigin } from "@/src/infrastructure/security/request-policy";
import { ReleaseError } from "@/src/features/authoring/releases";

// Author mutations are inexpensive writes, like Skill and Agent authoring, so they
// need CSRF protection but not a shared per-user throttle. Expensive App author
// operations (release-notes generation) apply their own request policy.
export async function requireAppAuthor(req: Request) {
  if (req.headers.has("authorization")) throw new ReleaseError("INVALID_API_KEY", 401, "App keys authorize runtime invocation only. Use an author session for this operation.");
  const auth = await requireAuthenticatedSupabase();
  if ("response" in auth) return auth;
  if (!["GET", "HEAD"].includes(req.method)) {
    const denied = rejectUntrustedOrigin(req);
    if (denied) return { response: denied };
  }
  return auth;
}
