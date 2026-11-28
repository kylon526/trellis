import { NextResponse } from "next/server.js";
import { ModelConfigError, SkillReleaseBindingError } from "@/src/features/authoring";
import { CapabilityServiceError } from "@/src/features/capabilities";
import { DataConnectionValidationError, GraphValidationError, ImmutableInputValidationError } from "@/src/features/execution/skills";
import { ReleaseError } from "./snapshot";

export function toReleaseErrorResponse(error: unknown) {
  if (error instanceof ReleaseError) {
    return NextResponse.json({ error: { ...error.details, code: error.code, message: error.message } }, { status: error.status });
  }
  if (error instanceof CapabilityServiceError) {
    return NextResponse.json({ error: { code: error.code, message: error.message } }, { status: error.status });
  }
  if (error instanceof SkillReleaseBindingError || error instanceof ModelConfigError || error instanceof GraphValidationError || error instanceof DataConnectionValidationError || error instanceof ImmutableInputValidationError) {
    return NextResponse.json({ error: { code: "RELEASE_NOT_READY", message: error.message } }, { status: 422 });
  }
  if (error instanceof SyntaxError) return NextResponse.json({ error: { code: "INVALID_REQUEST", message: "Supply a JSON request body." } }, { status: 400 });
  return NextResponse.json({ error: { code: "INTERNAL_ERROR", message: "The release operation failed." } }, { status: 500 });
}
