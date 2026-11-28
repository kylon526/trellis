export interface MCPServerCustomHeaderKey {
  key: string;
  required: boolean;
  source?: "runtime" | "fixed" | "credential";
  value?: string;
  credential_key?: string;
}

export interface MCPServerConfig {
  id: string;
  project_id: string;
  name: string;
  url: string;
  health_url?: string;
  auth_type: "none" | "api_key" | "bearer";
  auth_token?: string;
  has_auth_token?: boolean;
  credential_generation?: number;
  custom_header_keys: MCPServerCustomHeaderKey[];
  status: "Active" | "Inactive" | "Error";
}

export interface MCPServerPublicConfig extends Omit<
  MCPServerConfig,
  "auth_token"
> {
  has_auth_token: boolean;
}

export interface McpJsonSchema {
  type?: string | string[];
  properties?: Record<string, McpJsonSchema>;
  items?: McpJsonSchema | McpJsonSchema[];
  anyOf?: McpJsonSchema[];
  oneOf?: McpJsonSchema[];
  [key: string]: unknown;
}

export interface McpToolDefinition {
  name: string;
  description?: string;
  inputSchema?: McpJsonSchema;
  outputSchema?: McpJsonSchema;
}
