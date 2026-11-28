import type { MCPServerConfig } from "@/src/features/capabilities/types";
import type { ExecutionLineage } from "@/src/infrastructure/persistence/execution-lineage";
import { recordCostEvent } from "@/src/infrastructure/persistence/execution-lineage";
import {
  assertRequiredMcpHeaders,
  getMcpHeadersForServer,
  type McpRuntimeHeaders,
} from "./runtime-headers";
import { logMcpRequest } from "./logging";
import type { McpCredentialResolver } from "./credentials";
import { CapabilityServiceError } from "@/src/features/capabilities/errors";
import { assertSafeMcpUrl } from "./security";

export type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue };

export type Result<T, E = string> =
  | { success: true; data: T }
  | { success: false; error: E };

interface McpRpcResponse {
  jsonrpc: "2.0";
  id: string;
  error?: { message: string; code: number };
  result?: JsonValue;
}

const isJsonRecord = (
  value: JsonValue
): value is { [key: string]: JsonValue } =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export function normalizeMcpToolOutput(result: JsonValue): JsonValue {
  if (!isJsonRecord(result)) return result;

  if (result.structuredContent !== undefined) {
    return result.structuredContent;
  }

  const content = result.content;
  if (!Array.isArray(content)) {
    return content !== undefined ? content : result;
  }

  if (content.length === 1 && isJsonRecord(content[0])) {
    const block = content[0];
    if (block.type === "text" && typeof block.text === "string") {
      try {
        return JSON.parse(block.text) as JsonValue;
      } catch {
        // Preserve non-JSON MCP text content in its existing content-block shape.
      }
    }
  }

  return content;
}

export class McpClient {
  private config: MCPServerConfig;
  private runtimeHeaders: McpRuntimeHeaders;
  private executionLineage?: ExecutionLineage;

  constructor(
    config: MCPServerConfig,
    runtimeHeaders: McpRuntimeHeaders = {},
    executionLineage?: ExecutionLineage,
    private readonly resolveCredentials?: McpCredentialResolver
  ) {
    this.config = config;
    this.runtimeHeaders = runtimeHeaders;
    this.executionLineage = executionLineage;
  }

  private async postRequest(
    method: string,
    params: Record<string, JsonValue> = {},
    options: { includeRuntimeHeaders?: boolean } = {}
  ): Promise<Result<JsonValue, string>> {
    try {
      await assertSafeMcpUrl(this.config.url, "MCP server URL");
    } catch {
      throw new CapabilityServiceError("UNSAFE_MCP_TARGET", 400, "The connection endpoint is not an allowed MCP target.");
    }
    const bundle = this.resolveCredentials ? await this.resolveCredentials() : null;
    const credentials = bundle?.values ?? { auth_token: this.config.auth_token || "" };
    const authToken = credentials.auth_token;
    if ((this.config.auth_type !== "none" && !authToken) || this.config.custom_header_keys.some(header =>
      header.source === "credential" && header.required && !credentials[header.credential_key || ""])) {
      throw new CapabilityServiceError("CREDENTIALS_UNAVAILABLE", 503, "Required connection credentials are missing. Replace the shared credentials and retry.");
    }
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    };

    if (this.config.auth_type === "api_key" && authToken) {
      headers["X-API-Key"] = authToken;
    } else if (this.config.auth_type === "bearer" && authToken) {
      headers["Authorization"] = `Bearer ${authToken}`;
    }

    if (options.includeRuntimeHeaders) {
      assertRequiredMcpHeaders(this.config, this.runtimeHeaders);
      Object.assign(
        headers,
        getMcpHeadersForServer(this.config, this.runtimeHeaders, credentials)
      );
    } else {
      Object.assign(headers, getMcpHeadersForServer(this.config, {}, credentials));
    }

    const toolName = typeof params.name === "string" ? params.name : undefined;
    logMcpRequest("info", {
      endpoint: this.config.url,
      method,
      toolName,
      status: "started",
    });

    try {
      const response = await fetch(`${this.config.url}`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: crypto.randomUUID(),
          method,
          params,
        }),
        // The target URL is validated before execution; reject redirects so an
        // external endpoint cannot pivot runtime requests into a private network.
        redirect: "error",
      });

      if (!response.ok) {
        logMcpRequest("error", {
          endpoint: this.config.url,
          method,
          toolName,
          status: String(response.status),
        });
        return { success: false, error: response.status === 401 || response.status === 403
          ? "MCP_AUTH_FAILED: The service rejected the shared credentials. Replace them and retry."
          : `HTTP ${response.status}: The MCP service rejected the request.` };
      }

      const contentType = response.headers.get("content-type") || "";

      if (contentType.includes("text/event-stream")) {
        const reader = response.body?.getReader();
        if (!reader) {
          logMcpRequest("error", {
            endpoint: this.config.url,
            method,
            toolName,
            status: "stream_reader_missing",
          });
          return { success: false, error: "No stream reader available" };
        }

        const decoder = new TextDecoder();
        let finalResult: JsonValue | null = null;
        let lineBuffer = "";

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          lineBuffer += decoder.decode(value, { stream: true });

          let lineEndIndex;
          while ((lineEndIndex = lineBuffer.indexOf("\n")) !== -1) {
            const line = lineBuffer.slice(0, lineEndIndex).trim();
            lineBuffer = lineBuffer.slice(lineEndIndex + 1);

            if (line.startsWith("data: ")) {
              const dataStr = line.slice(6).trim();
              try {
                const parsed = JSON.parse(dataStr);

                if (parsed.result !== undefined) {
                  finalResult = parsed.result as JsonValue;
                }
                if (parsed.error) {
                  logMcpRequest("error", {
                    endpoint: this.config.url,
                    method,
                    toolName,
                    status: "rpc_error",
                  });
                  return { success: false, error: "MCP service returned an RPC error." };
                }
              } catch {
                continue;
              }
            }
          }
        }

        if (finalResult !== null) {
          logMcpRequest("info", {
            endpoint: this.config.url,
            method,
            toolName,
            status: String(response.status),
          });
          return { success: true, data: finalResult };
        }
        logMcpRequest("error", {
          endpoint: this.config.url,
          method,
          toolName,
          status: "stream_no_result",
        });
        return { success: false, error: "Stream ended without a result" };
      }

      const data = (await response.json()) as McpRpcResponse;
      if (data.error) {
        logMcpRequest("error", {
          endpoint: this.config.url,
          method,
          toolName,
          status: "rpc_error",
        });
        return { success: false, error: "MCP service returned an RPC error." };
      }

      if (data.result === undefined) {
        logMcpRequest("error", {
          endpoint: this.config.url,
          method,
          toolName,
          status: "rpc_no_result",
        });
        return {
          success: false,
          error: "RPC response did not include a result.",
        };
      }

      logMcpRequest("info", {
        endpoint: this.config.url,
        method,
        toolName,
        status: String(response.status),
      });
      return { success: true, data: data.result };
    } catch {
      logMcpRequest("error", {
        endpoint: this.config.url,
        method,
        toolName,
        status: "network_error",
      });
      return { success: false, error: "UPSTREAM_UNAVAILABLE: Connection to the MCP service failed." };
    }
  }

  async callTool(
    toolName: string,
    args: Record<string, JsonValue>
  ): Promise<Result<JsonValue, string>> {
    const result = await this.postRequest(
      "tools/call",
      {
        name: toolName,
        arguments: args,
      },
      { includeRuntimeHeaders: true }
    );

    if (result.success) {
      const output = normalizeMcpToolOutput(result.data);

      if (this.executionLineage) {
        try {
          await recordCostEvent({
            sessionId: this.executionLineage.sessionId,
            scopeId: this.executionLineage.scopeId,
            costSourceType: "tool_call",
            provider: "mcp",
            vendorOperation: toolName,
            model: this.config.name || null,
            amountUsd: 0,
            usageJson: {
              serverId: this.config.id,
              serverName: this.config.name,
              serverUrl: this.config.url,
              toolName,
            },
            metadataJson: {
              runtimeHeaders: Object.keys(this.runtimeHeaders),
            },
          });
        } catch (error) {
          console.warn("Failed to record MCP tool event:", error);
        }
      }

      return { success: true, data: output };
    }

    return result;
  }

  async listTools(): Promise<Result<JsonValue, string>> {
    const result = await this.postRequest("tools/list", {});

    if (result.success) {
      const tools =
        isJsonRecord(result.data) && result.data.tools !== undefined
          ? result.data.tools
          : result.data;
      return { success: true, data: tools };
    }

    return result;
  }
}
