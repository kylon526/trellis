import type { SupabaseClient } from "@supabase/supabase-js";

type JsonPrimitive = string | number | boolean | null;
type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };
type JsonRecord = Record<string, JsonValue>;

export type ActivityActorType = "user" | "system" | "api_key";
export type ActivityStatus =
  | "succeeded"
  | "failed"
  | "started"
  | "completed"
  | "interrupted"
  | "resumed"
  | "denied";

type ActivityEvent = {
  actorId?: string | null;
  actorType?: ActivityActorType;
  projectId?: string | null;
  entityType?: string | null;
  entityId?: string | null;
  action: string;
  status?: ActivityStatus;
  threadId?: string | null;
  requestId?: string | null;
  activityGroupId?: string | null;
  summary?: unknown;
  error?: unknown;
};

const REDACTED = "[REDACTED]";
const MAX_STRING_LENGTH = 500;
const MAX_ARRAY_LENGTH = 20;
const MAX_OBJECT_KEYS = 40;
const MAX_DEPTH = 4;

const SENSITIVE_KEY_PARTS = [
  "authorization",
  "auth_token",
  "cookie",
  "header",
  "password",
  "secret",
  "token",
];

const LARGE_BODY_KEY_PARTS = [
  "content",
  "file",
  "input",
  "prompt",
  "raw",
  "source_data",
  "sourcedata",
  "system_prompt",
];

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function isSensitiveKey(key: string) {
  const normalized = key.toLowerCase();
  return SENSITIVE_KEY_PARTS.some((part) => normalized.includes(part));
}

function shouldOmitBodyValue(key: string) {
  const normalized = key.toLowerCase();
  return LARGE_BODY_KEY_PARTS.some((part) => normalized.includes(part));
}

function truncateString(value: string) {
  return value.length > MAX_STRING_LENGTH
    ? `${value.slice(0, MAX_STRING_LENGTH)}...`
    : value;
}

function sanitizeActivityValue(
  value: unknown,
  key = "",
  depth = 0
): JsonValue {
  if (key && (isSensitiveKey(key) || shouldOmitBodyValue(key))) {
    return REDACTED;
  }

  if (value === null || typeof value === "boolean" || typeof value === "number") {
    return value;
  }

  if (typeof value === "string") {
    return truncateString(value);
  }

  if (depth >= MAX_DEPTH) {
    return "[TRUNCATED]";
  }

  if (Array.isArray(value)) {
    return value
      .slice(0, MAX_ARRAY_LENGTH)
      .map((item) => sanitizeActivityValue(item, key, depth + 1));
  }

  if (isRecord(value)) {
    return Object.fromEntries(
      Object.entries(value)
        .slice(0, MAX_OBJECT_KEYS)
        .map(([entryKey, entryValue]) => [
          entryKey,
          sanitizeActivityValue(entryValue, entryKey, depth + 1),
        ])
    );
  }

  return String(value);
}

function normalizeJsonRecord(value: unknown): JsonRecord {
  const sanitized = sanitizeActivityValue(value);
  return isRecord(sanitized) ? (sanitized as JsonRecord) : { value: sanitized };
}

function asUuidOrNull(value?: string | null) {
  if (!value) return null;
  const normalized = value.trim();
  return UUID_PATTERN.test(normalized) ? normalized : null;
}

function toChangedFields(before: unknown, after: unknown) {
  if (!isRecord(before) || !isRecord(after)) {
    return [];
  }

  return Array.from(new Set([...Object.keys(before), ...Object.keys(after)]))
    .filter((key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]))
    .sort();
}

export function summarizeChanges(before: unknown, after: unknown): JsonRecord {
  const changedFields = toChangedFields(before, after);
  return {
    changed_fields: changedFields.filter(
      (field) => !isSensitiveKey(field) && !shouldOmitBodyValue(field)
    ),
    redacted_fields: changedFields.filter(
      (field) => isSensitiveKey(field) || shouldOmitBodyValue(field)
    ),
  };
}

export function getRequestId(req: Request) {
  return (
    req.headers.get("x-request-id") ||
    req.headers.get("x-vercel-id") ||
    req.headers.get("cf-ray") ||
    null
  );
}

export function getActivityGroupId(req: Request) {
  const groupId = req.headers.get("x-activity-group-id")?.trim();
  return groupId || getRequestId(req);
}

export async function logActivity(
  supabase: SupabaseClient,
  event: ActivityEvent
) {
  const { error } = await supabase.from("activity_log").insert({
    actor_id: event.actorId ?? null,
    actor_type: event.actorType ?? (event.actorId ? "user" : "system"),
    project_id: asUuidOrNull(event.projectId),
    entity_type: event.entityType ?? null,
    entity_id: asUuidOrNull(event.entityId),
    action: event.action,
    status: event.status ?? "succeeded",
    thread_id: event.threadId ?? null,
    request_id: event.requestId ?? null,
    activity_group_id: event.activityGroupId ?? event.requestId ?? null,
    summary_json: normalizeJsonRecord(event.summary ?? {}),
    error_json: normalizeJsonRecord(event.error ?? {}),
  });

  if (error) {
    console.warn("[activity_log] Failed to persist activity event:", error.message);
  }
}

export async function safeLogActivity(
  supabase: SupabaseClient,
  event: ActivityEvent
) {
  try {
    await logActivity(supabase, event);
  } catch (error) {
    console.warn(
      "[activity_log] Failed to persist activity event:",
      error instanceof Error ? error.message : "Unknown error"
    );
  }
}
