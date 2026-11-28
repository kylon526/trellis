import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getSupabasePublicEnv } from "@/src/infrastructure/runtime/env";

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const isAuthRoute = pathname.startsWith("/login");
  const isApiRoute = pathname.startsWith("/api");
  const isApiPreflight = isApiRoute && request.method === "OPTIONS";
  const isReadinessRoute = pathname === "/api/health";
  const allowAnonymousRunRoute = /^\/api\/(?:agents|skills)\/[^/]+\/run$/.test(pathname)
    || /^\/api\/apps\/[^/]+\/(?:preview|releases\/[^/]+)\/[^/]+\/run$/.test(pathname);

  if (isApiPreflight || isReadinessRoute) {
    return NextResponse.next({
      request,
    });
  }

  let supabaseResponse = NextResponse.next({
    request,
  });
  const { url, anonKey } = getSupabasePublicEnv();

  const supabase = createServerClient(
    url,
    anonKey,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          );
          supabaseResponse = NextResponse.next({
            request,
          });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  // getClaims verifies the JWT locally against the cached JWKS when the
  // project uses asymmetric signing keys, avoiding an Auth server round trip
  // on every navigation; it falls back to getUser for symmetric keys. API
  // routes still re-check the user with getUser before touching data.
  const { data } = await supabase.auth.getClaims();
  const user = data?.claims;

  if (!user && isApiRoute && !allowAnonymousRunRoute) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // Redirect to /login if there is no user and it's not an API or login route
  if (!user && !isAuthRoute && !isApiRoute) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    return NextResponse.redirect(url);
  }

  // Redirect to / if the user is already logged in but tries to access /login
  if (user && isAuthRoute) {
    const url = request.nextUrl.clone();
    url.pathname = "/";
    return NextResponse.redirect(url);
  }

  return supabaseResponse;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
