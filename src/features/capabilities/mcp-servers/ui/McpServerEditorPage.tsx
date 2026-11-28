"use client";

import { use, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Check, Copy, Loader2, Plus, Save, Server, Trash2 } from "lucide-react";
import { v4 as uuidv4 } from "uuid";
import type { MCPServerPublicConfig } from "@/src/features/capabilities";
import { buildProjectHref, ProjectRequiredPanel, useProject } from "@/src/features/platform";
import {
  CatalogLoading,
  CATALOG_ICON_TILE_CLASS,
  ConfigSection,
  CONFIG_HELP_CLASS,
  CONFIG_LABEL_CLASS,
  CONFIG_LABEL_HINT_CLASS,
  CONFIG_PAGE_CLASS,
  configControlClass,
  ReadOnlyField,
  ResourceRelationshipsPanel,
  WorkspaceFrame,
  WORKSTATION_GHOST_BUTTON_CLASS,
  WORKSTATION_GHOST_SMALL_BUTTON_CLASS,
  WORKSTATION_PRIMARY_BUTTON_CLASS,
  WORKSTATION_SMALL_BUTTON_CLASS,
} from "@/src/features/resources/ui";
import { checkServerHealth } from "./checkServerHealth";

const AUTH_TYPE_LABELS = { none: "No auth", api_key: "API key header", bearer: "Bearer token" } as const;
const HEADER_FIELD_CLASS = "min-w-0 flex-[1_1_10rem]";
const OPTIONAL_HEADER_ON_CLASS = "inline-flex h-7 shrink-0 items-center rounded-[7px] border border-amber-300 bg-amber-50 px-2.5 text-pane-meta font-semibold text-amber-800 transition-colors hover:bg-amber-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--entity-500)] disabled:cursor-not-allowed disabled:opacity-45";

type McpServerEditorState = MCPServerPublicConfig & {
  auth_token?: string;
  credentials?: Record<string, string>;
};

type McpServerFieldErrors = Partial<
  Record<"name" | "url" | "health_url", string>
>;

type McpServerSaveErrorResponse = {
  error?: {
    code?: string;
    message?: string;
    details?: {
      field?: unknown;
    };
  };
};

type McpServerSaveFeedback = {
  message: string;
  technicalDetails: string;
  field?: keyof McpServerFieldErrors;
};

const URL_ERROR_CODES = new Set([
  "MCP_SERVER_URL_REQUIRED",
  "UNSAFE_MCP_TARGET",
]);

function validateHttpUrl(value: string, label: string): string | undefined {
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      return `${label} must use http or https.`;
    }
  } catch {
    return `${label} must be a valid URL.`;
  }

  return undefined;
}

function validateServer(server: McpServerEditorState): McpServerFieldErrors {
  const errors: McpServerFieldErrors = {};
  const name = server.name.trim();
  const url = server.url.trim();
  const healthUrl = server.health_url?.trim() || "";

  if (!name) {
    errors.name = "Server name is required.";
  }

  if (!url) {
    errors.url = "Server URL is required.";
  } else {
    errors.url = validateHttpUrl(url, "Server URL");
  }

  if (healthUrl) {
    errors.health_url = validateHttpUrl(healthUrl, "Health check URL");
  }

  return errors;
}

function getSaveErrorFeedback(
  payload: McpServerSaveErrorResponse | null
): McpServerSaveFeedback {
  const message = payload?.error?.message || "Failed to save MCP server.";
  const technicalDetails = payload?.error?.code
    ? `${payload.error.code}: ${message}`
    : message;
  const normalizedMessage = message.toLowerCase();
  const responseField = payload?.error?.details?.field;
  const errorField =
    responseField === "url" || responseField === "health_url"
      ? responseField
      : undefined;
  const isHealthUrlError =
    errorField === "health_url" ||
    normalizedMessage.includes("health check url");
  const isUrlError =
    URL_ERROR_CODES.has(payload?.error?.code || "") ||
    normalizedMessage.includes("server url") ||
    normalizedMessage.includes("mcp target") ||
    normalizedMessage.includes("hostname") ||
    /connection.*failed|failed.*connect|unable.*connect/.test(
      normalizedMessage
    );

  if (!isUrlError) {
    return {
      message: "Trellis couldn't save this MCP server. Please try again.",
      technicalDetails,
    };
  }

  const field = errorField || (isHealthUrlError ? "health_url" : "url");

  return {
    field,
    message: isHealthUrlError
      ? "Trellis couldn't reach the health check address. Check that the URL is correct and publicly reachable."
      : "Trellis couldn't connect to this server. Check the URL and make sure the server is online and publicly reachable.",
    technicalDetails,
  };
}

export function McpServerEditorPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const router = useRouter();
  const { currentProject } = useProject();
  const { id } = use(params);
  const isNew = id === "new";
  const [isCloning, setIsCloning] = useState(false);
  const isCreating = isNew || isCloning;
  const projectId = currentProject?.id;
  const hasProject = !!projectId;

  const [server, setServer] = useState<McpServerEditorState>({
    id: "",
    project_id: "",
    name: "",
    url: "",
    health_url: "",
    auth_type: "none",
    custom_header_keys: [],
    status: "Active",
    has_auth_token: false,
  });
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveErrorDetails, setSaveErrorDetails] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<McpServerFieldErrors>({});
  const [isCopied, setIsCopied] = useState(false);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const urlInputRef = useRef<HTMLInputElement>(null);
  const healthUrlInputRef = useRef<HTMLInputElement>(null);

  const clearFieldError = (field: keyof McpServerFieldErrors) => {
    setFieldErrors((current) => ({ ...current, [field]: undefined }));
    setSaveError(null);
    setSaveErrorDetails(null);
  };

  const handleCopyConfig = async () => {
    const snapshot = {
      name: server.name,
      url: server.url,
      health_url: server.health_url,
      auth_type: server.auth_type,
      custom_header_keys: server.custom_header_keys || [],
      status: server.status,
    };

    try {
      await navigator.clipboard.writeText(JSON.stringify(snapshot, null, 2));
      setIsCopied(true);
      setTimeout(() => setIsCopied(false), 2000);
    } catch (error) {
      console.error("Failed to copy to clipboard", error);
    }
  };

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;

    const fetchServer = async () => {
      if (!currentProject?.id) {
        setIsLoading(false);
        return;
      }

      setIsLoading(true);
      setLoadError(null);

      if (isNew) {
        setIsLoading(false);
        return;
      }

      try {
        const res = await fetch(
          `/api/mcp-servers/${id}?projectId=${currentProject.id}`,
          { signal }
        );
        const data = await res.json();
        if (!res.ok || !data.server) {
          throw new Error(data.error?.message || "Failed to load server.");
        }
        if (signal.aborted) return;
        const loadedServer: MCPServerPublicConfig = data.server;
        setServer(loadedServer);
        setIsLoading(false);

        void checkServerHealth(loadedServer, signal).then((status) => {
          if (signal.aborted || status === loadedServer.status) return;
          setServer((current) => current.health_url === loadedServer.health_url
            ? { ...current, status }
            : current
          );
        }).catch((error) => {
          if (!signal.aborted) console.error("Failed to check server health", error);
        });
      } catch (error) {
        if (signal.aborted) return;
        console.error("Failed to load server:", error);
        setLoadError(
          error instanceof Error ? error.message : "Failed to load server."
        );
      } finally {
        if (!signal.aborted) setIsLoading(false);
      }
    };

    void fetchServer();
    return () => controller.abort();
  }, [currentProject?.id, id, isNew]);

  const handleSave = async () => {
    if (!currentProject?.id) {
      return;
    }

    if (!isCreating && server.id !== id) {
      return;
    }

    setSaveError(null);
    setSaveErrorDetails(null);
    const nextFieldErrors = validateServer(server);
    setFieldErrors(nextFieldErrors);

    if (Object.values(nextFieldErrors).some(Boolean)) {
      setSaveError("Fix the highlighted fields before saving this MCP server.");

      if (nextFieldErrors.name) {
        nameInputRef.current?.focus();
      } else if (nextFieldErrors.url) {
        urlInputRef.current?.focus();
      } else {
        healthUrlInputRef.current?.focus();
      }
      return;
    }

    setIsSaving(true);
    setSaveSuccess(false);

    const finalServer = {
      ...server,
      credentials: server.credentials || server.auth_token
        ? { ...server.credentials, ...(server.auth_token ? { auth_token: server.auth_token } : {}) }
        : undefined,
      id: server.id || uuidv4(),
      project_id: server.project_id || currentProject?.id || "",
      name: server.name.trim(),
      url: server.url.trim(),
      health_url: server.health_url?.trim() || "",
    };

    try {
      const res = await fetch("/api/mcp-servers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(finalServer),
      });

      const data = (await res
        .json()
        .catch(() => null)) as McpServerSaveErrorResponse | null;

      if (!res.ok) {
        const feedback = getSaveErrorFeedback(data);
        setSaveError(feedback.message);
        setSaveErrorDetails(feedback.technicalDetails);

        const errorField = feedback.field;
        if (errorField) {
          setFieldErrors((current) => ({
            ...current,
            [errorField]: feedback.message,
          }));

          if (errorField === "health_url") {
            healthUrlInputRef.current?.focus();
          } else {
            urlInputRef.current?.focus();
          }
        }
        return;
      }

      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 2000);
      if (isCreating) {
        router.replace(buildProjectHref(projectId, "mcp-servers"));
      } else {
        router.push(buildProjectHref(projectId, "mcp-servers"));
      }
    } catch (error) {
      console.error("Error saving server:", error);
      setSaveError(
        "Trellis couldn't save this MCP server. Check your connection and try again."
      );
      setSaveErrorDetails(
        error instanceof Error ? error.message : "Failed to save MCP server."
      );
    } finally {
      setIsSaving(false);
    }
  };

  const isWaitingForExistingServer = hasProject && !isCreating && server.id !== id;
  const backHref = buildProjectHref(projectId, "mcp-servers");
  const title = isCreating ? "Add MCP Server" : server.name || "Untitled MCP Server";
  const headers = server.custom_header_keys || [];
  const updateHeader = (index: number, header: McpServerEditorState["custom_header_keys"][number]) =>
    setServer({ ...server, custom_header_keys: headers.map((current, headerIndex) => headerIndex === index ? header : current) });
  const credentialKeys = [...new Set(headers
    .filter(header => header.source === "credential" && (header.credential_key !== "auth_token" || server.auth_type === "none"))
    .map(header => header.credential_key!))];
  const fieldError = (field: keyof McpServerFieldErrors, testId: string) => fieldErrors[field]
    ? <p id={`mcp-server-${field.replace("_", "-")}-error`} data-testid={testId} className="mt-1.5 text-pane-meta text-red-700">{fieldErrors[field]}</p>
    : null;
  const requiredHint = (value: string) => value.trim() ? null : <span aria-hidden="true" className="font-normal text-red-600"> Required</span>;

  return (
    <WorkspaceFrame theme="mcp" testId="mcp-server-editor-page">
      <header data-testid="editor-top-panel"
        className="flex h-[50px] shrink-0 items-center gap-2 border-b border-slate-200 bg-white pl-3.5 pr-2.5 max-lg:pl-3">
        <button type="button" aria-label="Back to MCP Servers" title="Back to MCP Servers" onClick={() => router.push(backHref)}
          className={`${WORKSTATION_GHOST_BUTTON_CLASS} -ml-1.5 w-[30px] px-0`}>
          <ArrowLeft aria-hidden="true" />
        </button>
        <span aria-hidden="true" className={`${CATALOG_ICON_TILE_CLASS} h-[26px] w-[26px] max-sm:hidden [&_svg]:h-[15px] [&_svg]:w-[15px]`}><Server /></span>
        <h1 className="min-w-0 truncate text-pane-section font-[650] text-slate-900">{title}</h1>
        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          <button type="button" className={`${WORKSTATION_GHOST_BUTTON_CLASS} max-sm:hidden`} onClick={() => void handleCopyConfig()}>
            {isCopied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}{isCopied ? "Copied" : "Copy config"}
          </button>
          <button type="button" data-testid="editor-top-panel-save" className={WORKSTATION_PRIMARY_BUTTON_CLASS} onClick={() => void handleSave()}
            disabled={!hasProject || isWaitingForExistingServer || isSaving}
            title={hasProject ? undefined : "Select a project before creating MCP servers."}>
            {isSaving ? <Loader2 aria-hidden="true" className="animate-spin" /> : saveSuccess ? <Check aria-hidden="true" /> : <Save aria-hidden="true" />}
            {saveSuccess ? "Saved" : isCreating ? "Create Connection" : "Save Credentials"}
          </button>
        </div>
      </header>

      {isLoading || (isWaitingForExistingServer && !loadError) ? (
        <CatalogLoading label="Loading MCP server…" />
      ) : loadError ? (
        <p role="alert" className="m-3.5 rounded-[10px] border border-red-200 bg-red-50 p-4 text-pane-body text-red-800">{loadError}</p>
      ) : !hasProject ? (
        <ProjectRequiredPanel tone="emerald" className="m-3.5" resourceLabel="MCP servers" />
      ) : (
        <div className="app-scrollbar min-h-0 flex-1 overflow-y-auto bg-white">
          <div className={CONFIG_PAGE_CLASS}>
            {!isCreating && (
              <div className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-2.5 rounded-[10px] border border-slate-200 bg-slate-50 px-3.5 py-3">
                <p className="min-w-0 flex-1 basis-80 text-pane-meta leading-normal text-slate-600">
                  Connection settings are fixed. Create a new connection to change its name, endpoint, authentication scheme, or header definitions. Credentials can be replaced independently.
                </p>
                <button type="button" className={WORKSTATION_SMALL_BUTTON_CLASS} onClick={() => {
                  setServer({ ...server, id: "", auth_token: undefined, credentials: undefined, has_auth_token: false });
                  setIsCloning(true);
                  setSaveError(null);
                }}><Plus aria-hidden="true" />Create new connection</button>
              </div>
            )}
            {saveError ? (
              <div data-testid="mcp-server-editor-save-error" role="alert"
                className="mb-5 rounded-[10px] border border-red-200 bg-red-50 px-3.5 py-3 text-pane-body text-red-800">
                <p data-testid="mcp-server-editor-save-error-message">{saveError}</p>
                {saveErrorDetails ? (
                  <details className="mt-2.5 border-t border-red-200 pt-2.5">
                    <summary data-testid="mcp-server-editor-save-error-details-toggle" className="cursor-pointer text-pane-meta font-semibold text-red-700">
                      Show technical details
                    </summary>
                    <pre data-testid="mcp-server-editor-save-error-details"
                      className="mt-2 whitespace-pre-wrap break-words rounded-[7px] bg-white/70 p-2.5 font-mono text-pane-meta text-red-800">
                      {saveErrorDetails}
                    </pre>
                  </details>
                ) : null}
              </div>
            ) : null}

            {!isCreating && currentProject && (
              <ConfigSection title="Relationships" help="Skills and Agents that call this connection.">
                <ResourceRelationshipsPanel showSaveImpact refreshToken={saveSuccess} projectId={currentProject.id} kind="mcp-server" id={id} />
              </ConfigSection>
            )}

            <ConfigSection title="General" help="Names this connection in the MCP Servers list and in Skill tool nodes.">
              <div className="min-w-0">
                <label htmlFor="mcp-server-name" className={CONFIG_LABEL_CLASS}>Server name{requiredHint(server.name)}</label>
                <input ref={nameInputRef} id="mcp-server-name" data-testid="mcp-server-editor-name" type="text" required
                  disabled={!isCreating} value={server.name} placeholder="e.g. Internal Knowledge Graph"
                  aria-invalid={fieldErrors.name ? "true" : undefined}
                  aria-describedby={fieldErrors.name ? "mcp-server-name-error" : undefined}
                  className={configControlClass({ readOnly: !isCreating })}
                  onChange={(e) => {
                    setServer({ ...server, name: e.target.value });
                    clearFieldError("name");
                  }} />
                {fieldError("name", "mcp-server-editor-name-error")}
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <ReadOnlyField label="Internal ID" value={server.id || "Generated on save"} mono />
                <ReadOnlyField label="Status" value={server.status} help="Updated by health checks." />
              </div>
            </ConfigSection>

            <ConfigSection title="Connection" help="Where Trellis sends MCP requests, and an optional address it pings to report health.">
              <div className="min-w-0">
                <label htmlFor="mcp-server-url" className={CONFIG_LABEL_CLASS}>Server URL{requiredHint(server.url)}</label>
                <input ref={urlInputRef} id="mcp-server-url" data-testid="mcp-server-editor-url" type="url" required
                  disabled={!isCreating} value={server.url} placeholder="https://mcp.yourdomain.com/v1"
                  aria-invalid={fieldErrors.url ? "true" : undefined}
                  aria-describedby={fieldErrors.url ? "mcp-server-url-error" : undefined}
                  className={configControlClass({ readOnly: !isCreating, mono: true })}
                  onChange={(e) => {
                    setServer({ ...server, url: e.target.value });
                    clearFieldError("url");
                  }} />
                {fieldError("url", "mcp-server-editor-url-error")}
              </div>
              <div className="min-w-0">
                <label htmlFor="mcp-server-health-url" className={CONFIG_LABEL_CLASS}>Health check URL<span className={CONFIG_LABEL_HINT_CLASS}> optional</span></label>
                <input ref={healthUrlInputRef} id="mcp-server-health-url" data-testid="mcp-server-editor-health-url" type="url"
                  disabled={!isCreating} value={server.health_url || ""} placeholder="https://mcp.yourdomain.com/health"
                  aria-invalid={fieldErrors.health_url ? "true" : undefined}
                  aria-describedby={fieldErrors.health_url ? "mcp-server-health-url-error" : "mcp-server-health-url-help"}
                  className={configControlClass({ readOnly: !isCreating, mono: true })}
                  onChange={(e) => {
                    setServer({ ...server, health_url: e.target.value });
                    clearFieldError("health_url");
                  }} />
                {fieldError("health_url", "mcp-server-editor-health-url-error")}
                <p id="mcp-server-health-url-help" className={CONFIG_HELP_CLASS}>Pinged to report the server&apos;s real-time status.</p>
              </div>
            </ConfigSection>

            <ConfigSection title="Authentication" help="How Trellis authenticates to the server. Secrets are stored encrypted and never shown again.">
              <fieldset className="min-w-0">
                <legend className={CONFIG_LABEL_CLASS}>Authentication type</legend>
                <div className="grid gap-1.5 sm:grid-cols-3">
                  {(["none", "api_key", "bearer"] as const).map((type) => {
                    const selected = server.auth_type === type;
                    return <button key={type} type="button" disabled={!isCreating} aria-pressed={selected}
                      data-testid={`mcp-server-editor-auth-${type}`} onClick={() => setServer({ ...server, auth_type: type })}
                      className={`h-[34px] rounded-[7px] border px-2.5 text-pane-body font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--entity-500)] disabled:cursor-not-allowed ${selected
                        ? "border-[var(--entity-500)] bg-[var(--entity-50)] text-[var(--entity-700)]"
                        : "border-slate-200 bg-white text-slate-600 enabled:hover:border-slate-300 enabled:hover:bg-slate-50 disabled:opacity-60"}`}>
                      {AUTH_TYPE_LABELS[type]}
                    </button>;
                  })}
                </div>
              </fieldset>
              {server.auth_type !== "none" && (
                <div className="min-w-0">
                  <label htmlFor="mcp-server-auth-token" className={CONFIG_LABEL_CLASS}>{server.auth_type === "bearer" ? "Bearer token" : "API key"}</label>
                  <input id="mcp-server-auth-token" data-testid="mcp-server-editor-auth-token" type="password" autoComplete="new-password"
                    value={server.auth_token || ""} placeholder={server.auth_type === "bearer" ? "access_..." : "your-api-key"}
                    className={configControlClass({ mono: true })}
                    onChange={(e) => setServer({ ...server, auth_token: e.target.value })} />
                  {server.has_auth_token && !server.auth_token ? (
                    <p className={CONFIG_HELP_CLASS}>A secret is already stored. Leave this blank to keep it, or enter a new value to replace it.</p>
                  ) : null}
                </div>
              )}
              {credentialKeys.map(key => (
                <div key={key} className="min-w-0">
                  <label className={CONFIG_LABEL_CLASS} htmlFor={`credential-${key}`}>Shared credential: <span className="font-mono">{key}</span></label>
                  <input id={`credential-${key}`} type="password" autoComplete="new-password" className={configControlClass({ mono: true })}
                    value={server.credentials?.[key] || ""}
                    onChange={event => setServer({ ...server, credentials: { ...server.credentials, [key]: event.target.value } })} />
                  <p className={CONFIG_HELP_CLASS}>Supply all required credential fields when replacing the shared bundle.</p>
                </div>
              ))}
            </ConfigSection>

            <ConfigSection title="Custom headers" help="Choose fixed non-secret values, shared credential fields, or values supplied by callers at runtime.">
              {headers.length > 0 ? (
                <ol className="m-0 grid list-none gap-2 p-0">
                  {headers.map((headerKey, index) => (
                    <li key={index} className="flex flex-wrap items-center gap-2 rounded-[10px] border border-slate-200 bg-white p-2 shadow-[0_1px_2px_rgba(15,23,42,.04)]">
                      <div className="min-w-0 flex-[0_1_12rem]"><select aria-label={`Header ${index + 1} source`} disabled={!isCreating}
                        className={configControlClass({ readOnly: !isCreating })} value={headerKey.source || "runtime"}
                        onChange={event => {
                          const source = event.target.value as "runtime" | "fixed" | "credential";
                          updateHeader(index, { key: headerKey.key, required: headerKey.required, source,
                            ...(source === "fixed" ? { value: "" } : {}),
                            ...(source === "credential" ? { credential_key: "auth_token" } : {}) });
                        }}>
                        <option value="runtime">Caller supplied</option>
                        <option value="fixed">Fixed non-secret value</option>
                        <option value="credential">Shared credential</option>
                      </select></div>
                      <div className={HEADER_FIELD_CLASS}><input data-testid="mcp-server-editor-header-key" aria-label={`Header ${index + 1} name`} disabled={!isCreating} type="text"
                        value={headerKey.key} placeholder="X-Custom-Header" className={configControlClass({ readOnly: !isCreating, mono: true })}
                        onChange={(e) => updateHeader(index, { ...headerKey, key: e.target.value })} /></div>
                      {headerKey.source === "fixed" && <div className={HEADER_FIELD_CLASS}><input aria-label={`Header ${index + 1} fixed value`} disabled={!isCreating}
                        value={headerKey.value || ""} placeholder="Value" className={configControlClass({ readOnly: !isCreating, mono: true })}
                        onChange={event => updateHeader(index, { ...headerKey, value: event.target.value })} /></div>}
                      {headerKey.source === "credential" && <div className={HEADER_FIELD_CLASS}><input aria-label={`Header ${index + 1} credential field`} disabled={!isCreating}
                        value={headerKey.credential_key || ""} placeholder="Credential field" className={configControlClass({ readOnly: !isCreating, mono: true })}
                        onChange={event => updateHeader(index, { ...headerKey, credential_key: event.target.value })} /></div>}
                      <button data-testid="mcp-server-editor-toggle-header-required" type="button" disabled={!isCreating}
                        aria-pressed={!headerKey.required} title="Toggle optional header"
                        className={headerKey.required ? WORKSTATION_SMALL_BUTTON_CLASS : OPTIONAL_HEADER_ON_CLASS}
                        onClick={() => updateHeader(index, { ...headerKey, required: !headerKey.required })}>
                        Optional
                      </button>
                      <button data-testid="mcp-server-editor-remove-header" type="button" disabled={!isCreating} aria-label="Remove custom header" title="Remove header"
                        className={`${WORKSTATION_GHOST_SMALL_BUTTON_CLASS} w-7 px-0 hover:bg-red-50 hover:text-red-700`}
                        onClick={() => setServer({ ...server, custom_header_keys: headers.filter((_, headerIndex) => headerIndex !== index) })}>
                        <Trash2 aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="rounded-[10px] border border-slate-200 bg-slate-50 px-3.5 py-3 text-pane-body text-slate-600">No custom headers configured.</p>
              )}
              <button data-testid="mcp-server-editor-add-header" type="button" disabled={!isCreating}
                onClick={() => setServer({ ...server, custom_header_keys: [...headers, { key: "", required: true }] })}
                className="flex h-10 w-full items-center justify-center gap-1.5 rounded-[10px] border border-dashed border-slate-300 text-pane-body font-semibold text-slate-600 transition-colors hover:border-[var(--entity-300)] hover:bg-[var(--entity-50)] hover:text-[var(--entity-700)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--entity-500)] disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-slate-300 disabled:hover:bg-transparent disabled:hover:text-slate-600">
                <Plus aria-hidden="true" className="h-4 w-4" />Add header
              </button>
            </ConfigSection>
          </div>
        </div>
      )}
    </WorkspaceFrame>
  );
}

export default McpServerEditorPage;
