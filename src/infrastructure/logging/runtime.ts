const RUNTIME_DEBUG_ENV_VAR = "TRELLIS_RUNTIME_DEBUG";

export function isRuntimeDebugLoggingEnabled() {
  if (process.env.NODE_ENV !== "production") {
    return true;
  }

  const override = process.env[RUNTIME_DEBUG_ENV_VAR]?.trim().toLowerCase();
  return override === "1" || override === "true";
}

export function logRuntimeDebug(message: string, ...args: unknown[]) {
  if (!isRuntimeDebugLoggingEnabled()) {
    return;
  }

  console.info(message, ...args);
}
