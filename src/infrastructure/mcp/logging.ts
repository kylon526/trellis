import { isRuntimeDebugLoggingEnabled } from "@/src/infrastructure/logging/runtime";

type McpLogLevel = "info" | "warn" | "error";

type McpRequestLogContext = {
  endpoint: string;
  method: string;
  status: string;
  toolName?: string;
};

type McpNodeLogContext = {
  nodeId: string;
  serverId?: string;
  toolName?: string;
  status: string;
};

const sanitizeEndpoint = (endpoint: string) => {
  try {
    const url = new URL(endpoint);
    url.username = "";
    url.password = "";
    url.search = "";
    url.hash = "";
    return url.toString();
  } catch {
    return endpoint.split("?")[0];
  }
};

const formatParts = (parts: Record<string, string | undefined>) =>
  Object.entries(parts)
    .filter(([, value]) => Boolean(value))
    .map(([key, value]) => `${key}=${value}`)
    .join(" ");

function shouldLog(level: McpLogLevel) {
  return level !== "info" || isRuntimeDebugLoggingEnabled();
}

function writeLog(level: McpLogLevel, message: string) {
  if (!shouldLog(level)) {
    return;
  }

  if (level === "error") {
    console.error(message);
    return;
  }

  if (level === "warn") {
    console.warn(message);
    return;
  }

  console.info(message);
}

export const logMcpRequest = (
  level: McpLogLevel,
  context: McpRequestLogContext
) => {
  writeLog(
    level,
    `[MCP] ${formatParts({
      endpoint: sanitizeEndpoint(context.endpoint),
      method: context.method,
      tool: context.toolName,
      status: context.status,
    })}`
  );
};

export const logMcpNode = (level: McpLogLevel, context: McpNodeLogContext) => {
  writeLog(
    level,
    `[MCP] ${formatParts({
      node: context.nodeId,
      server: context.serverId,
      tool: context.toolName,
      status: context.status,
    })}`
  );
};
