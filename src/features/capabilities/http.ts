import { TagValidationError } from "@/src/features/resources/tags";
import { ResourceDeletionError } from "@/src/features/resources/errors";
import { NextResponse } from "next/server";
import { CapabilityServiceError } from "./errors";

export function toCapabilityErrorResponse(error: unknown) {
  if (error instanceof TagValidationError) {
    return NextResponse.json({ error: { code: "INVALID_TAGS", message: error.message } }, { status: 400 });
  }
  if (error instanceof ResourceDeletionError) {
    return NextResponse.json({ error: {
      code: error.status === 409 ? "RESOURCE_IN_USE" : "RESOURCE_NOT_FOUND",
      message: error.message, details: { consumers: error.consumers },
    } }, { status: error.status });
  }
  if (error instanceof CapabilityServiceError) {
    return NextResponse.json(
      {
        error: {
          code: error.code,
          message: error.message,
          details: error.details,
        },
      },
      { status: error.status }
    );
  }

  const message = error instanceof Error ? error.message : "Unknown error";
  return NextResponse.json(
    {
      error: {
        code: "INTERNAL_ERROR",
        message: "Unexpected server error.",
        details: { cause: message },
      },
    },
    { status: 500 }
  );
}
