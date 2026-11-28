import { NextResponse } from "next/server.js";

function isLoopbackHostname(hostname: string): boolean {
  return (
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    hostname === "::1" ||
    hostname === "[::1]"
  );
}

function areOriginsEquivalent(left: string, right: string): boolean {
  try {
    const leftUrl = new URL(left);
    const rightUrl = new URL(right);

    if (leftUrl.protocol !== rightUrl.protocol) {
      return false;
    }

    if (leftUrl.port !== rightUrl.port) {
      return false;
    }

    if (leftUrl.hostname === rightUrl.hostname) {
      return true;
    }

    return (
      isLoopbackHostname(leftUrl.hostname) &&
      isLoopbackHostname(rightUrl.hostname)
    );
  } catch {
    return false;
  }
}

function getAllowedOrigins(req: Request): string[] {
  const reqUrl = new URL(req.url);
  const protocol = req.headers.get("x-forwarded-proto") || reqUrl.protocol.replace(/:$/, "");
  const hostCandidates = [
    req.headers.get("x-forwarded-host"),
    req.headers.get("host"),
    reqUrl.host,
  ].filter((value): value is string => Boolean(value && value.trim()));

  return Array.from(
    new Set(
      hostCandidates.map((host) => `${protocol}://${host.trim()}`)
    )
  );
}

type RequestPolicy = {
  key: string;
  userId: string;
  maxRequests: number;
  windowMs: number;
  requireTrustedOrigin?: boolean;
};

type PolicyBucket = {
  count: number;
  resetAt: number;
};

const policyBuckets = new Map<string, PolicyBucket>();

function isTrustedOrigin(req: Request): boolean {
  const allowedOrigins = getAllowedOrigins(req);
  const origin = req.headers.get("origin");
  const referer = req.headers.get("referer");
  const fetchSite = req.headers.get("sec-fetch-site");

  if (fetchSite === "cross-site") {
    return false;
  }

  if (origin) {
    return allowedOrigins.some((allowedOrigin) =>
      areOriginsEquivalent(origin, allowedOrigin)
    );
  }

  if (!referer) {
    return false;
  }

  try {
    return allowedOrigins.some((allowedOrigin) =>
      areOriginsEquivalent(new URL(referer).origin, allowedOrigin)
    );
  } catch {
    return false;
  }
}

/**
 * Rejects cookie-authenticated mutations that do not come from this origin.
 * Use directly for inexpensive authoring writes that need CSRF protection but
 * not throttling; `enforceRequestPolicy` applies it before throttling.
 */
export function rejectUntrustedOrigin(req: Request): NextResponse | null {
  if (isTrustedOrigin(req)) return null;
  return NextResponse.json(
    { error: "Untrusted request origin." },
    { status: 403 }
  );
}

/**
 * Enforces a lightweight per-user guardrail on expensive authenticated routes.
 * Why: these APIs currently rely on cookie auth, so same-origin checks and
 * best-effort throttling close the biggest abuse gaps without changing runtime UX.
 */
export function enforceRequestPolicy(
  req: Request,
  policy: RequestPolicy
): NextResponse | null {
  if (policy.requireTrustedOrigin !== false) {
    const untrusted = rejectUntrustedOrigin(req);
    if (untrusted) return untrusted;
  }

  const now = Date.now();
  const bucketKey = `${policy.key}:${policy.userId}`;
  const existing = policyBuckets.get(bucketKey);

  if (!existing || existing.resetAt <= now) {
    policyBuckets.set(bucketKey, {
      count: 1,
      resetAt: now + policy.windowMs,
    });
    return null;
  }

  if (existing.count >= policy.maxRequests) {
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((existing.resetAt - now) / 1000)
    );

    return NextResponse.json(
      { error: "Rate limit exceeded. Please retry shortly." },
      {
        status: 429,
        headers: { "Retry-After": String(retryAfterSeconds) },
      }
    );
  }

  existing.count += 1;
  policyBuckets.set(bucketKey, existing);
  return null;
}
