import { NextResponse } from "next/server";

// External execution is always bound to an App preview or immutable App release.
export async function POST() {
  return NextResponse.json({ error: { code: "INVOCATION_API_RETIRED", message: "Use an App preview or release endpoint. Internal working-state tests remain available in Playground." } }, { status: 410 });
}
