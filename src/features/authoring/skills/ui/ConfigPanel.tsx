"use client";

import Link from "next/link";
import { buildProjectHref } from "@/src/features/platform";

import type { SkillRelease } from "../../releases/types";
import { releaseMessage, releasePlaygroundHref } from "../../releases/ui/releaseViewHelpers";

import { TagEditor } from "@/src/features/resources/ui";

import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  ChevronRight,
  Loader2,
  Network,
  Play,
  Plus,
  Save,
  Sparkles,
} from "lucide-react";
import { v4 as uuidv4 } from "uuid";
import {
  createDefaultSkillOrchestration,
  createDefaultModelConfig,
  DEFAULT_SKILL_CONFIG,
  REDACTED_NODE_INPUT_CONSTANT,
  redactNodeInputConstants,
  validateBranchNodes,
  validateExecutionConnections,
  type ManifestNode,
  type OrchestrationConfig,
  type PersistenceConfig,
  type SkillConfig,
} from "@/src/features/authoring";
import { ModelConfigSelector } from "@/src/features/authoring/ui/ModelConfigSelector";
import {
  DEFAULT_REASONING_EFFORT,
  REASONING_EFFORT_OPTIONS,
  SKILL_MODEL_NAME,
  isReasoningEffort,
} from "@/src/features/authoring/model-config";
import { getCompatibleReasoningEffort, getSupportedModel } from "@/src/features/authoring/model-registry";
import type { MCPServerConfig } from "@/src/features/capabilities";
import { openDraftPlayground } from "@/src/features/execution/sandbox";
import { getExecutionTopology } from "@/src/features/execution/graph";
import { useToast } from "@/src/components/layout/Toast";
import {
  OrchestrationCanvas,
  type InputMappingValidationDetails,
  type OrchestrationCanvasRef,
} from "@/src/features/authoring/canvas/ui/OrchestrationCanvas";
import {
  WORKSPACE_ENTITY_THEME,
} from "@/src/features/authoring/workspace/ui/workspaceEntityTheme";
import { buildSkillEditorHref } from "./navigation";
import type { UnsavedChangesGuard } from "../../workspace/useUnsavedChangesGuard";
import {
  WorkstationHeader,
  WorkstationSaveState,
  WORKSTATION_BUTTON_CLASS,
  WORKSTATION_GHOST_BUTTON_CLASS,
  WORKSTATION_GHOST_SMALL_BUTTON_CLASS,
  WORKSTATION_PRIMARY_BUTTON_CLASS,
  type SaveStateTone,
  type WorkstationViewOption,
} from "../../workspace/ui/WorkstationHeader";
import {
  CONFIG_HELP_CLASS,
  CONFIG_LABEL_CLASS,
  CONFIG_LABEL_HINT_CLASS,
  CONFIG_PAGE_CLASS,
  ConfigSection,
  configControlClass,
  durationHint,
  resizeTextareaToContent,
} from "../../workspace/ui/SettingsForm";
import { FrozenSkillConfiguration, FrozenSkillGraph } from "./FrozenSkillViews";
import { ReadOnlyReleaseBanner, ReleaseContextPending } from "../../releases/ui/ReleaseWorkbench";
import { SkillReleasesView } from "./SkillReleasesView";
import { useResourceReleases } from "../../releases/ui/useResourceReleases";
import { useReleaseDraft } from "../../releases/ui/useReleaseDraft";

type SkillView = "graph" | "configuration" | "releases";

const SKILL_VIEWS: Array<WorkstationViewOption<SkillView>> = [
  { id: "graph", label: "Graph" },
  { id: "configuration", label: "Configuration" },
  { id: "releases", label: "Releases" },
];

function SkillSaveState({ tone, label }: { tone: SaveStateTone; label: string }) {
  return <WorkstationSaveState tone={tone} label={label} testId="skill-editor-save-state" />;
}

interface ConfigPanelProps {
  config: SkillConfig;
  setConfig: React.Dispatch<React.SetStateAction<SkillConfig>>;
  session: Pick<UnsavedChangesGuard<SkillConfig>, "resetDirty" | "registerSaveHandler" | "saveDraft" | "isDirty">;
  projectId: string;
  isNew: boolean;
  availableServers: MCPServerConfig[];
  activeNodeId?: string | null;
  isLoading?: boolean;
  onBack?: () => void;
}

const DEFAULT_PERSISTENCE: PersistenceConfig = {
  checkpointer: "postgresSaver",
  ttl_seconds: 3600,
  store_ttl: 3600,
};

function normalizeSavedSkill(
  currentConfig: SkillConfig,
  skill: Partial<SkillConfig>,
  projectId: string
): SkillConfig {
  return {
    ...DEFAULT_SKILL_CONFIG,
    ...currentConfig,
    ...skill,
    project_id: skill.project_id || projectId,
    model: createDefaultModelConfig({
      ...currentConfig.model,
      ...(skill.model || {}),
    }),
    orchestration: skill.orchestration || currentConfig.orchestration,
  };
}

function areStateSchemasEqual(
  left: Record<string, string> | undefined,
  right: Record<string, string> | undefined
) {
  const leftEntries = Object.entries(left || {});
  const rightSchema = right || {};

  return (
    leftEntries.length === Object.keys(rightSchema).length &&
    leftEntries.every(([key, value]) => rightSchema[key] === value)
  );
}

function normalizeStateSchema(schema: Record<string, string> | undefined) {
  return Object.entries(schema || {}).reduce<Record<string, string>>(
    (nextSchema, [rawKey, rawTypeHint]) => {
      const key = rawKey.trim();
      if (!key) return nextSchema;

      nextSchema[key] =
        typeof rawTypeHint === "string" && rawTypeHint.trim().length > 0
          ? rawTypeHint.trim()
          : "unknown";

      return nextSchema;
    },
    {}
  );
}

function sanitizeNodeDataForDescriptionGeneration(node: ManifestNode) {
  if (node.type === "constant_value") {
    return {
      ...node.data,
      value: REDACTED_NODE_INPUT_CONSTANT,
    };
  }
  if (node.type === "build_array") {
    return {
      ...node.data,
      items: (node.data.items ?? []).map(item =>
        "source" in item && item.source === "constant"
          ? { ...item, value: REDACTED_NODE_INPUT_CONSTANT }
          : item
      ),
    };
  }
  if (node.type !== "tool" && node.type !== "mcp_node") {
    return node.data;
  }

  return {
    ...node.data,
    input_mapping: redactNodeInputConstants(node.data.input_mapping),
  };
}

function normalizeInferredStateSchema(
  inferredSchema: Record<string, string> | undefined,
  currentStateSchema: Record<string, string> | undefined
) {
  const normalizedCurrentStateSchema = normalizeStateSchema(currentStateSchema);

  return Object.entries(inferredSchema || {}).reduce<Record<string, string>>(
    (nextSchema, [rawKey, rawTypeHint]) => {
      const key = rawKey.trim();
      if (!key) return nextSchema;

      const typeHint =
        typeof rawTypeHint === "string" && rawTypeHint.trim().length > 0
          ? rawTypeHint.trim()
          : "unknown";
      const currentTypeHint = normalizedCurrentStateSchema[key];

      nextSchema[key] =
        typeHint === "unknown" &&
        typeof currentTypeHint === "string" &&
        currentTypeHint.trim().length > 0
          ? currentTypeHint.trim()
          : typeHint;

      return nextSchema;
    },
    {}
  );
}

function resolveStateSchema({
  persistedStateSchema,
  inferredStateSchema,
  previousInferredStateSchema,
}: {
  persistedStateSchema: Record<string, string> | undefined;
  inferredStateSchema?: Record<string, string>;
  previousInferredStateSchema?: Record<string, string>;
}) {
  const normalizedPersistedStateSchema = normalizeStateSchema(
    persistedStateSchema
  );

  if (inferredStateSchema === undefined) {
    return normalizedPersistedStateSchema;
  }

  const previousInferredKeys = new Set(
    Object.keys(normalizeStateSchema(previousInferredStateSchema))
  );
  const nextSchema = Object.entries(normalizedPersistedStateSchema).reduce<
    Record<string, string>
  >((schema, [key, typeHint]) => {
    if (!previousInferredKeys.has(key)) {
      schema[key] = typeHint;
    }
    return schema;
  }, {});

  return {
    ...nextSchema,
    ...normalizeInferredStateSchema(
      inferredStateSchema,
      normalizedPersistedStateSchema
    ),
  };
}

export const ConfigPanel = ({
  config,
  setConfig,
  session: { resetDirty, registerSaveHandler, saveDraft, isDirty },
  projectId,
  isNew,
  activeNodeId,
  availableServers,
  isLoading,
  onBack,
}: ConfigPanelProps) => {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { addToast } = useToast();
  const theme = WORKSPACE_ENTITY_THEME.skill;
  const [view, setView] = useState<SkillView>(() => {
    const requested = searchParams.get("view");
    return requested === "releases" || requested === "configuration" ? requested : "graph";
  });
  // A selected release is page-wide context: Graph and Configuration show that frozen version.
  const [releaseId, setReleaseId] = useState<string | null>(() => (!isNew && searchParams.get("release")) || null);
  const [focusReleaseComposer, setFocusReleaseComposer] = useState(false);
  const panelBaseId = useId();
  const tabId = (target: SkillView) => `${panelBaseId}-tab-${target}`;
  const panelId = (target: SkillView) => `${panelBaseId}-panel-${target}`;
  const shouldAutoOpenPlayground = searchParams.get("playground") === "1";

  const [isSaving, setIsSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [isGeneratingDescription, setIsGeneratingDescription] =
    useState(false);
  const [isAdvancedOpen, setIsAdvancedOpen] = useState(false);
  const advancedId = useId();
  const advancedSummaryId = useId();
  const titleErrorId = useId();
  const [liveStateSchema, setLiveStateSchema] = useState<
    Record<string, string>
  >(resolveStateSchema({ persistedStateSchema: config.state_schema }));
  const [invalidInputMappings, setInvalidInputMappings] = useState<
    Map<string, InputMappingValidationDetails>
  >(() => new Map());
  const [isInputMappingValidationPending, setIsInputMappingValidationPending] =
    useState(false);

  const canvasRef = useRef<OrchestrationCanvasRef>(null);
  const descriptionTextareaRef = useRef<HTMLTextAreaElement>(null);
  const canvasDraftRef = useRef<OrchestrationConfig | null>(
    config.orchestration || null
  );
  const inferredStateSchemaRef = useRef<{
    skillKey: string;
    schema: Record<string, string>;
  }>({
    skillKey: config.id || "__draft__",
    schema: {},
  });

  const currentSkillKey = config.id || "__draft__";
  const getPreviousInferredStateSchema = useCallback(
    () =>
      inferredStateSchemaRef.current.skillKey === currentSkillKey
        ? inferredStateSchemaRef.current.schema
        : {},
    [currentSkillKey]
  );
  const setPreviousInferredStateSchema = useCallback(
    (schema: Record<string, string>) => {
      inferredStateSchemaRef.current = {
        skillKey: currentSkillKey,
        schema,
      };
    },
    [currentSkillKey]
  );

  const handleConfigChange = useCallback(
    (updates: Partial<SkillConfig>) => {
      setConfig((prev) => ({
        ...prev,
        ...updates,
      }));
    },
    [setConfig]
  );

  const releases = useResourceReleases({
    kind: "skill",
    projectId,
    resourceId: config.id,
    enabled: !isNew && !isLoading && Boolean(config.id),
    selectedReleaseId: isNew ? null : releaseId,
  });
  const draftReleaseNotes = useReleaseDraft({ kind: "skill", resourceId: config.id,
    url: isNew || !projectId || !config.id ? null : `/api/projects/${projectId}/skills/${config.id}/release-notes`,
    revision: config.draft_revision, list: releases.list });
  const isReleaseContext = !isNew && releaseId !== null;
  const isReadOnlyView = isReleaseContext && view !== "releases";
  const contextRelease = isReleaseContext && releases.detail?.status === "ready" ? releases.detail.release : null;
  const contextVersion = contextRelease?.version
    ?? releases.list.releases.find((release) => release.id === releaseId)?.version;

  useEffect(() => {
    if (view !== "configuration" || isReadOnlyView) return;

    const textarea = descriptionTextareaRef.current;
    if (textarea) resizeTextareaToContent(textarea);
  }, [view, isReadOnlyView, config.description]);

  const handleCanvasChange = useCallback(
    (orchestration: OrchestrationConfig) => {
      canvasDraftRef.current = orchestration;
      setConfig((prev) => ({
        ...prev,
        orchestration,
      }));
    },
    [setConfig]
  );

  const handleInputMappingValidityChange = useCallback(
    (
      mappingKey: string,
      isValid: boolean,
      details?: InputMappingValidationDetails
    ) => {
      setInvalidInputMappings((previousMappings) => {
        const nextMappings = new Map(previousMappings);
        if (isValid) {
          nextMappings.delete(mappingKey);
        } else if (details) {
          nextMappings.set(mappingKey, details);
        }
        if (nextMappings.size === previousMappings.size) {
          const previousDetails = previousMappings.get(mappingKey);
          const nextDetails = nextMappings.get(mappingKey);
          if (previousDetails === nextDetails) return previousMappings;
          if (
            previousDetails?.nodeId === nextDetails?.nodeId &&
            previousDetails?.nodeLabel === nextDetails?.nodeLabel &&
            previousDetails?.inputKey === nextDetails?.inputKey
          ) {
            return previousMappings;
          }
        }
        return nextMappings;
      });
    },
    []
  );

  const hasInvalidInputMappings = invalidInputMappings.size > 0;
  const invalidInputNodeLabels = Array.from(
    new Set(
      Array.from(invalidInputMappings.values()).map((issue) => issue.nodeLabel)
    )
  );
  const invalidInputNodeLabelsText = invalidInputNodeLabels.join(", ");

  const handleInferredStateSchemaChange = useCallback(
    (schema: Record<string, string>) => {
      const previousInferredStateSchema = getPreviousInferredStateSchema();
      const nextInferredStateSchema = normalizeInferredStateSchema(
        schema,
        config.state_schema
      );
      const nextSchema = resolveStateSchema({
        persistedStateSchema: config.state_schema,
        inferredStateSchema: nextInferredStateSchema,
        previousInferredStateSchema,
      });

      setPreviousInferredStateSchema(nextInferredStateSchema);
      setLiveStateSchema(nextSchema);
    },
    [
      config.state_schema,
      getPreviousInferredStateSchema,
      setPreviousInferredStateSchema,
    ]
  );

  useEffect(() => {
    const nextSchema = resolveStateSchema({
      persistedStateSchema: config.state_schema,
    });

    setLiveStateSchema((previousSchema) =>
      areStateSchemasEqual(previousSchema, nextSchema)
        ? previousSchema
        : nextSchema
    );
  }, [config.state_schema]);

  useEffect(() => {
    if (inferredStateSchemaRef.current.skillKey === currentSkillKey) {
      return;
    }

    inferredStateSchemaRef.current = {
      skillKey: currentSkillKey,
      schema: {},
    };
  }, [currentSkillKey]);

  useEffect(() => {
    if (!shouldAutoOpenPlayground || isLoading || !config.id) {
      return;
    }

    router.replace(`${buildProjectHref(projectId, "playground")}?${new URLSearchParams({ kind: "skill", id: config.id })}`);
  }, [
    config.id,
    projectId,
    isNew,
    isLoading,
    router,
    shouldAutoOpenPlayground,
  ]);

  const persistSkill = useCallback(
    async (overrides?: Partial<SkillConfig>, navigateAfterCreate = true) => {
      if (isSaving) return null;
      if (isGeneratingDescription || !config.name.trim()) {
        addToast(isGeneratingDescription
          ? "Wait for description generation to finish before saving."
          : "Enter a Skill title before saving.", "error");
        return null;
      }
      if (
        isInputMappingValidationPending ||
        canvasRef.current?.isInputMappingValidationPending()
      ) {
        addToast(
          "Wait for constant validation to finish before saving.",
          "error"
        );
        return null;
      }

      const canvasValidationIssues =
        canvasRef.current?.getInputMappingValidationIssues() || [];
      const invalidNodeLabelsText = Array.from(
        new Set([
          ...Array.from(invalidInputMappings.values()).map(
            (issue) => issue.nodeLabel
          ),
          ...canvasValidationIssues.map((issue) => issue.nodeLabel),
        ])
      ).join(", ");
      if (hasInvalidInputMappings || canvasValidationIssues.length > 0) {
        addToast(
          `Correct invalid constant values in ${invalidNodeLabelsText} before saving the skill.`,
          "error"
        );
        return null;
      }

      if (canvasRef.current && !canvasRef.current.areRequiredInputDefinitionsAvailable()) {
        addToast(
          "Cannot validate required inputs until the connected tool definitions are available. Wait for them to load or check the tool configuration before saving.",
          "error"
        );
        return null;
      }

      const dataConnectionIssues =
        canvasRef.current?.getDataConnectionValidationIssues() ?? [];
      if (dataConnectionIssues.length > 0) {
        addToast(
          `Correct data connections before saving: ${dataConnectionIssues.join(" ")}`,
          "error"
        );
        return null;
      }

      const unconnectedInputs = canvasRef.current?.getUnconnectedRequiredInputs() ?? [];
      if (unconnectedInputs.length > 0) {
        addToast(
          `Connect required inputs before saving the skill: ${unconnectedInputs
            .map(issue => `${issue.nodeLabel} (${issue.inputKey})`)
            .join(", ")}.`,
          "error"
        );
        return null;
      }

      setIsSaving(true);
      setSaveSuccess(false);

      try {
        const workingConfig: SkillConfig = {
          ...config,
          ...overrides,
        };
        const latestCanvasData =
          canvasRef.current?.getCanvasData() ||
          workingConfig.orchestration ||
          createDefaultSkillOrchestration();

        const finalStateSchema = latestCanvasData.editor === undefined
          ? resolveStateSchema({
              persistedStateSchema: workingConfig.state_schema,
              inferredStateSchema:
                canvasRef.current?.getInferredStateSchema(),
              previousInferredStateSchema: getPreviousInferredStateSchema(),
            })
          : resolveStateSchema({
              persistedStateSchema: workingConfig.state_schema,
              inferredStateSchema: {},
              previousInferredStateSchema: getPreviousInferredStateSchema(),
            });

        const canvasNodes = latestCanvasData.nodes || [];

        const branchIssues = validateBranchNodes(
          canvasNodes,
          latestCanvasData.edges || []
        );
        if (branchIssues.length > 0) {
          addToast(`Complete Path Selector configuration before saving: ${branchIssues.join("; ")}.`, "error");
          return;
        }

        if (!canvasNodes.some((node) => node.type === "trigger")) {
          addToast(
            "Your graph is missing a Trigger (API Input) node.",
            "error"
          );
          return;
        }

        const executionTopology = getExecutionTopology(
          canvasNodes,
          latestCanvasData.edges || []
        );
        const executionConnectionIssues = validateExecutionConnections(
          executionTopology.nodes,
          executionTopology.edges
        );
        if (executionConnectionIssues.length > 0) {
          addToast(`Correct execution connections before saving: ${executionConnectionIssues.join("; ")}.`, "error");
          return;
        }

        // A trigger-only draft is valid and runs with an empty result, as in the catalog/API.
        if (executionTopology.nodes.length > 1 && !canvasNodes.some((node) => node.type === "response")) {
          addToast(
            "Your graph is missing a Response (API Output) node.",
            "error"
          );
          return;
        }

        const requiredServers = Array.from(
          new Set(
            canvasNodes
              .filter(
                (node): node is Extract<ManifestNode, { type: "mcp_node" }> =>
                  node.type === "mcp_node" &&
                  typeof node.data.serverId === "string"
              )
              .map((node) => node.data.serverId as string)
          )
        );

        const existingSkillId = workingConfig.id?.trim() || "";
        const finalId = isNew ? existingSkillId || uuidv4() : existingSkillId;

        if (!finalId) {
          throw new Error(
            "Existing skill identity is missing. Reload the skill and try again."
          );
        }

        const finalConfig: SkillConfig = {
          ...workingConfig,
          id: finalId,
          project_id: workingConfig.project_id || projectId,
          mcp_servers: requiredServers,
          state_schema: finalStateSchema,
          persistence: {
            ...workingConfig.persistence,
            checkpointer: "postgresSaver",
            ttl_seconds: workingConfig.persistence?.ttl_seconds || 3600,
            store_ttl: workingConfig.persistence?.store_ttl || 3600,
          },
          orchestration: {
            nodes: latestCanvasData.nodes,
            edges: latestCanvasData.edges,
            viewport: latestCanvasData.viewport,
            editor: latestCanvasData.editor,
          },
        };

        const isExistingSkill = !isNew;
        const response = await fetch(
          isExistingSkill
            ? `/api/skills/${finalId}?projectId=${projectId}`
            : "/api/skills",
          {
            method: isExistingSkill ? "PUT" : "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(finalConfig),
          }
        );
        const responseBody = await response.json().catch(() => null);

        if (!response.ok) {
          const message =
            responseBody &&
            typeof responseBody === "object" &&
            "error" in responseBody &&
            typeof responseBody.error === "string"
              ? responseBody.error
              : `Save failed: ${response.status}`;
          throw new Error(message);
        }

        const savedSkill =
          responseBody &&
          typeof responseBody === "object" &&
          "skill" in responseBody &&
          responseBody.skill &&
          typeof responseBody.skill === "object"
            ? normalizeSavedSkill(
                finalConfig,
                responseBody.skill as Partial<SkillConfig>,
                projectId
              )
            : finalConfig;

        setConfig(savedSkill);
        resetDirty(savedSkill);
        setLiveStateSchema(savedSkill.state_schema || {});

        if (isNew && savedSkill.id && navigateAfterCreate) {
          router.replace(buildSkillEditorHref(projectId, savedSkill.id));
        }

        setSaveSuccess(true);
        addToast("Skill configuration saved successfully.", "success");
        window.setTimeout(() => setSaveSuccess(false), 2400);
        return savedSkill;
      } catch (error) {
        addToast(
          error instanceof Error
            ? error.message
            : "Failed to save skill configuration.",
          "error"
        );
        return null;
      } finally {
        setIsSaving(false);
      }
    },
    [
      addToast,
      config,
      getPreviousInferredStateSchema,
      hasInvalidInputMappings,
      invalidInputMappings,
      isInputMappingValidationPending,
      isNew,
      isSaving,
      isGeneratingDescription,
      projectId,
      resetDirty,
      router,
      setConfig,
    ]
  );

  const handleSaveSkill = useCallback(async () => {
    return Boolean(await persistSkill());
  }, [persistSkill]);

  useEffect(
    () => registerSaveHandler(async () => Boolean(await persistSkill(undefined, false))),
    [persistSkill, registerSaveHandler]
  );

  const handleGenerateDescription = async () => {
    if (isGeneratingDescription) return;

    const orchestration =
      canvasRef.current?.getCanvasData() ||
      canvasDraftRef.current ||
      config.orchestration ||
      createDefaultSkillOrchestration();
    const referencedServerIds = new Set(
      orchestration.nodes.flatMap((node) =>
        node.type === "mcp_node" && typeof node.data.serverId === "string"
          ? [node.data.serverId]
          : []
      )
    );

    setIsGeneratingDescription(true);
    try {
      const response = await fetch("/api/skills/generate-description", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: config.name,
          description: config.description,
          system_prompt: config.system_prompt,
          workflow_context: {
            nodes: orchestration.nodes.map((node) => ({
              id: node.id,
              type: node.type,
              data: sanitizeNodeDataForDescriptionGeneration(node),
            })),
            edges: orchestration.edges.map((edge) => ({
              source: edge.source,
              target: edge.target,
              label: edge.data?.label,
            })),
            state_schema: liveStateSchema,
            referenced_mcp_servers: availableServers
              .filter((server) => referencedServerIds.has(server.id))
              .map((server) => ({
                id: server.id,
                name: server.name,
              })),
          },
        }),
      });
      const payload = (await response.json().catch(() => null)) as {
        description?: unknown;
        error?: unknown;
      } | null;

      if (!response.ok) {
        throw new Error(
          typeof payload?.error === "string"
            ? payload.error
            : "Failed to generate a skill description."
        );
      }

      const description =
        typeof payload?.description === "string"
          ? payload.description.trim()
          : "";
      if (!description) {
        throw new Error("The generated skill description was empty.");
      }

      handleConfigChange({ description });
      addToast("Skill description generated", "success");
    } catch (error: unknown) {
      console.error(error);
      addToast(
        error instanceof Error
          ? error.message
          : "Failed to generate a skill description.",
        "error"
      );
    } finally {
      setIsGeneratingDescription(false);
    }
  };

  const handleOpenPlayground = () => {
    const orchestration = canvasRef.current?.getCanvasData() || config.orchestration;
    const snapshot: SkillConfig = {
      ...config, orchestration,
      state_schema: resolveStateSchema({ persistedStateSchema: config.state_schema,
        inferredStateSchema: {}, previousInferredStateSchema: getPreviousInferredStateSchema() }),
    };
    try {
      // The live canvas snapshot carries viewport and other non-edit state, so
      // only refresh the recovery draft when there are real unsaved edits.
      if (isDirty) saveDraft(snapshot);
      router.push(openDraftPlayground({ kind: "skill", config: snapshot, projectId, editorId: isNew ? "new" : config.id }));
    } catch {
      addToast("Could not preserve the Skill draft. Try opening Playground again.", "error");
    }
  };

  const changeView = (next: SkillView) => {
    if (next === view) return;
    if (next === "configuration") {
      setIsAdvancedOpen(false);
      canvasRef.current?.clearSelection();
    }
    setFocusReleaseComposer(false);
    setView(next);
  };

  const selectVersion = (nextReleaseId: string | null) => {
    setReleaseId(nextReleaseId);
    setFocusReleaseComposer(false);
  };

  const releaseTestHref = (release: SkillRelease) =>
    releasePlaygroundHref(buildProjectHref(projectId, "playground"), "skill", config.id, release.id);

  const handleCreateRelease = async (changelog: string, releaseNotes: string) => {
    // Releases freeze the saved working revision only; never the editor draft.
    if (isNew || isDirty || isSaving || !config.draft_revision || !releases.collectionUrl) {
      return "Save your working changes before creating a release.";
    }
    try {
      const response = await fetch(releases.collectionUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ expectedRevision: config.draft_revision, changelog, releaseNotes }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.release) {
        throw new Error(releaseMessage(data?.error, "Could not create the release."));
      }
      const created = data.release as SkillRelease;
      releases.rememberRelease(created);
      setReleaseId(created.id);
      addToast(`Released v${created.version} from saved revision ${created.source_revision}.`, "success");
      return null;
    } catch (error) {
      return error instanceof Error ? error.message : "Could not create the release.";
    }
  };

  const handleShellKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (!(event.metaKey || event.ctrlKey) || event.altKey || event.key.toLowerCase() !== "s") return;
    const target = event.target as HTMLElement;
    // The working canvas owns its own shortcuts; dialogs keep native behavior.
    if (target.closest('[role="dialog"], [data-testid="skill-editor-canvas"]')) return;
    event.preventDefault();
    if (!isReadOnlyView) void handleSaveSkill();
  };

  if (isLoading) {
    return (
      <div
        style={theme.style}
        className="flex h-full items-center justify-center bg-transparent"
      >
        <div className="flex flex-col items-center gap-4">
          <Loader2 className="h-10 w-10 animate-spin text-[var(--entity-500)]" />
          <p className="app-label text-slate-400">Loading skill editor...</p>
        </div>
      </div>
    );
  }

  const isTitleMissing = !config.name.trim();
  const configuredModel = getSupportedModel(config.model?.model_name || SKILL_MODEL_NAME);
  const configuredEffort = getCompatibleReasoningEffort(configuredModel, isReasoningEffort(config.model?.reasoning_effort)
    ? config.model.reasoning_effort
    : DEFAULT_REASONING_EFFORT);
  const configuredEffortLabel = REASONING_EFFORT_OPTIONS
    .find((option) => option.id === configuredEffort)?.label.replace(/ \(default\)$/, "") ?? configuredEffort;
  const threadTtlHint = durationHint(config.persistence?.ttl_seconds);
  const storeTtlHint = durationHint(config.persistence?.store_ttl);
  const advancedSummary = [
    configuredModel.label,
    `Reasoning: ${configuredEffortLabel}`,
    threadTtlHint && `Thread ${threadTtlHint}`,
    storeTtlHint && `Store ${storeTtlHint}`,
  ].filter(Boolean).join(" · ");

  const workingRevisionText = isNew
    ? "Not saved yet"
    : `${config.draft_revision ? `rev ${config.draft_revision}` : "Saved"}${isDirty ? " + unsaved edits" : ""}`;

  let headerStatus: React.ReactNode = null;
  let headerActions: React.ReactNode;
  if (view === "releases") {
    // The releases view shows the composer whenever no release is selected.
    headerActions = releaseId && !isNew ? (
      <button
        type="button"
        className={WORKSTATION_PRIMARY_BUTTON_CLASS}
        onClick={() => { setReleaseId(null); setFocusReleaseComposer(true); }}
      >
        <Plus aria-hidden="true" />
        Create release
      </button>
    ) : null;
  } else if (isReadOnlyView) {
    headerStatus = <SkillSaveState tone="locked" label="Read-only release" />;
    headerActions = contextRelease ? (
      <Link
        data-testid="skill-editor-test-release"
        className={WORKSTATION_BUTTON_CLASS}
        href={releaseTestHref(contextRelease)}
        title={`Open Playground pinned to release ${contextRelease.id}`}
      >
        <Play aria-hidden="true" />
        Test v{contextRelease.version}
      </Link>
    ) : (
      <button type="button" className={WORKSTATION_BUTTON_CLASS} disabled>
        <Play aria-hidden="true" />
        Test {contextVersion ? `v${contextVersion}` : "release"}
      </button>
    );
  } else {
    headerStatus = isSaving
      ? <SkillSaveState tone="saving" label="Saving…" />
      : isDirty
        ? <SkillSaveState tone="dirty" label="Unsaved changes" />
        : isNew
          ? <SkillSaveState tone="neutral" label="Not saved yet" />
          : <SkillSaveState tone="saved" label={saveSuccess ? "Saved just now" : config.draft_revision ? `Saved · rev ${config.draft_revision}` : "Saved"} />;
    headerActions = (
      <>
        <button
          data-testid="skill-editor-test"
          type="button"
          disabled={isSaving || isGeneratingDescription}
          onClick={handleOpenPlayground}
          title="Test the working copy in Playground"
          className={WORKSTATION_BUTTON_CLASS}
        >
          <Play aria-hidden="true" />
          <span className="max-sm:sr-only">Test</span>
        </button>
        <button
          data-testid="skill-editor-save"
          type="button"
          onClick={handleSaveSkill}
          aria-keyshortcuts="Control+S Meta+S"
          title="Save working copy (⌘/Ctrl S)"
          disabled={
            isSaving ||
            !config.name.trim() ||
            hasInvalidInputMappings ||
            isInputMappingValidationPending
          }
          className={WORKSTATION_PRIMARY_BUTTON_CLASS}
        >
          {isSaving ? (
            <Loader2 aria-hidden="true" className="animate-spin" />
          ) : (
            <Save aria-hidden="true" />
          )}
          Save
        </button>
      </>
    );
  }

  const releasePending = (
    <ReleaseContextPending
      detail={releases.detail}
      version={contextVersion}
      onRetry={releases.retryDetail}
      onBack={() => selectVersion(null)}
    />
  );

  return (
    <div
      style={theme.style}
      className="relative flex h-full min-h-0 w-full overflow-hidden bg-transparent"
    >
      <div
        data-testid="skill-editor-shell"
        onKeyDown={handleShellKeyDown}
        className="relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-none border border-slate-200 bg-white"
      >
        <WorkstationHeader
          name={config.name}
          untitledLabel="Untitled Skill"
          description={config.description}
          icon={<Network />}
          leading={onBack && (
            <button type="button" aria-label="Back to Skills" title="Back to Skills" onClick={onBack}
              className={`${WORKSTATION_GHOST_BUTTON_CLASS} -ml-1.5 w-[30px] px-0`}>
              <ArrowLeft aria-hidden="true" />
            </button>
          )}
          views={SKILL_VIEWS}
          viewsLabel="Skill views"
          testIdPrefix="skill-editor"
          view={view}
          onViewChange={changeView}
          tabId={tabId}
          panelId={panelId}
          releaseCount={releases.list.status === "ready" ? releases.list.releases.length : null}
          context={isNew ? null : releaseId ? { kind: "release", id: releaseId, version: contextVersion } : { kind: "working" }}
          list={releases.list}
          workingDetail={`Editable · ${workingRevisionText}`}
          onSelectVersion={selectVersion}
          onRetryReleases={releases.reloadList}
          status={headerStatus}
          actions={headerActions}
        />

        {hasInvalidInputMappings && !isReadOnlyView ? (
          <p
            data-testid="skill-editor-input-mapping-errors"
            className="shrink-0 border-b border-red-100 bg-red-50 px-3.5 py-1.5 type-ui text-sm font-semibold text-red-600"
            role="alert"
          >
            Invalid constant values in: {invalidInputNodeLabelsText}.
          </p>
        ) : null}

        <div
          role="tabpanel"
          id={panelId("graph")}
          aria-labelledby={tabId("graph")}
          hidden={view !== "graph"}
          className={view === "graph" ? "relative flex min-h-0 flex-1 flex-col overflow-hidden bg-slate-50/30" : "hidden"}
        >
          {isReadOnlyView && view === "graph" && (
            <ReadOnlyReleaseBanner what="graph" testId="skill-editor-release-banner" version={contextVersion} release={contextRelease ?? undefined} onBack={() => selectVersion(null)} />
          )}
          <div className="relative min-h-0 flex-1">
            {/* The working canvas stays mounted so its draft, history, and validation survive view and version changes. */}
            <div className={isReadOnlyView ? "hidden" : "absolute inset-0"}>
              <div className="app-subtle-grid absolute inset-0 opacity-70" />
              <div
                data-testid="skill-editor-canvas"
                className="absolute inset-0 rounded-none bg-white/20"
              >
                <OrchestrationCanvas
                  ref={canvasRef}
                  initialData={config.orchestration}
                  availableServers={availableServers}
                  skillModel={config.model}
                  activeNodeId={activeNodeId}
                  fitViewOnMount
                  fitViewMaxZoom={1}
                  readOnly={false}
                  onSave={handleSaveSkill}
                  onChange={handleCanvasChange}
                  onInferredStateSchemaChange={handleInferredStateSchemaChange}
                  onInputMappingValidityChange={
                    handleInputMappingValidityChange
                  }
                  onInputMappingValidationPendingChange={
                    setIsInputMappingValidationPending
                  }
                />
              </div>
            </div>
            {isReadOnlyView && view === "graph" && (
              contextRelease ? <FrozenSkillGraph release={contextRelease} /> : releasePending
            )}
          </div>
        </div>

        <div
          role="tabpanel"
          id={panelId("configuration")}
          aria-labelledby={tabId("configuration")}
          data-testid="skill-editor-configuration-panel"
          hidden={view !== "configuration"}
          className={view === "configuration" ? "flex min-h-0 flex-1 flex-col overflow-hidden bg-white" : "hidden"}
        >
          {view === "configuration" && isReadOnlyView && (
            <>
              <ReadOnlyReleaseBanner what="configuration" testId="skill-editor-release-banner" version={contextVersion} release={contextRelease ?? undefined} onBack={() => selectVersion(null)} />
              <div className="min-h-0 flex-1">
                {contextRelease ? <FrozenSkillConfiguration key={contextRelease.id} release={contextRelease} /> : releasePending}
              </div>
            </>
          )}
          {view === "configuration" && !isReadOnlyView && (
            <div className="app-scrollbar min-h-0 flex-1 overflow-y-auto">
              <div
                aria-label="Skill configuration, working copy"
                role="group"
                className={CONFIG_PAGE_CLASS}
              >
                <ConfigSection title="General" help="Agents read the title and description to decide when to call this Skill.">
                  <div>
                    <label htmlFor="skill-title" className={CONFIG_LABEL_CLASS}>
                      Skill Title
                    </label>
                    <input
                      id="skill-title"
                      type="text"
                      required
                      value={config.name || ""}
                      onChange={(event) =>
                        handleConfigChange({ name: event.target.value })
                      }
                      placeholder="Untitled Skill"
                      aria-invalid={isTitleMissing || undefined}
                      aria-describedby={isTitleMissing ? titleErrorId : undefined}
                      className={configControlClass()}
                    />
                    {isTitleMissing && (
                      <p id={titleErrorId} className="mt-1.5 text-pane-meta text-red-700">
                        Add a title to save this Skill.
                      </p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="skill-description"
                      className={CONFIG_LABEL_CLASS}
                    >
                      Skill Description
                    </label>
                    <div className="relative">
                      <textarea
                        id="skill-description"
                        ref={descriptionTextareaRef}
                        rows={4}
                        value={config.description || ""}
                        onChange={(event) => {
                          resizeTextareaToContent(event.currentTarget);
                          handleConfigChange({
                            description: event.target.value,
                          });
                        }}
                        placeholder="What does this skill accomplish?"
                        className={`${configControlClass({ multiline: true, inlineAction: true })} min-h-[112px] resize-none overflow-hidden`}
                      />
                      <button
                        type="button"
                        onClick={handleGenerateDescription}
                        disabled={isGeneratingDescription}
                        aria-label={
                          isGeneratingDescription
                            ? "Generating skill description"
                            : "Generate skill description with AI"
                        }
                        aria-busy={isGeneratingDescription}
                        title="Generate a description from the graph"
                        className={`${WORKSTATION_GHOST_SMALL_BUTTON_CLASS} absolute bottom-[7px] right-[7px]`}
                      >
                        {isGeneratingDescription ? (
                          <Loader2 aria-hidden="true" className="animate-spin" />
                        ) : (
                          <Sparkles aria-hidden="true" className="text-[var(--entity-600)]" />
                        )}
                        {isGeneratingDescription ? "Generating…" : "Generate"}
                      </button>
                    </div>
                  </div>

                  <TagEditor tags={config.tags} onChange={tags => handleConfigChange({ tags })} />
                </ConfigSection>

                <div className="border-t border-slate-100 pt-5">
                  <button
                    type="button"
                    aria-label="Advanced configuration"
                    aria-expanded={isAdvancedOpen}
                    aria-controls={advancedId}
                    aria-describedby={isAdvancedOpen ? undefined : advancedSummaryId}
                    onClick={() => setIsAdvancedOpen(value => !value)}
                    className="flex h-10 w-full min-w-0 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-left transition-colors hover:border-slate-300 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--entity-500)]"
                  >
                    <ChevronRight aria-hidden="true" className={`h-4 w-4 shrink-0 text-slate-400 transition-transform ${isAdvancedOpen ? "rotate-90" : ""}`} />
                    <span className="shrink-0 text-pane-section font-[650] text-slate-900">Advanced configuration</span>
                    {!isAdvancedOpen && (
                      <span id={advancedSummaryId} className="ml-auto min-w-0 truncate pl-3 text-pane-meta text-slate-500 max-sm:sr-only">
                        {advancedSummary}
                      </span>
                    )}
                  </button>
                  <div id={advancedId} hidden={!isAdvancedOpen} className="pt-3">
                    <ConfigSection title="Model configuration" help="The Skill's model and reasoning. Tools use it unless they override the Skill model.">
                      <ModelConfigSelector
                        value={config.model}
                        variant="settings"
                        className="grid items-start gap-4 md:grid-cols-2"
                        onChange={(model) => handleConfigChange({ model })}
                      />
                    </ConfigSection>

                    <ConfigSection title="Persistence" help="How long thread and store data are retained between runs.">
                      <div className="grid gap-4 md:grid-cols-2">
                        <div className="min-w-0">
                          <label htmlFor="skill-checkpointer" className={CONFIG_LABEL_CLASS}>Checkpointer</label>
                          <input
                            id="skill-checkpointer"
                            type="text"
                            value="postgresSaver"
                            readOnly
                            className={configControlClass({ readOnly: true, mono: true })}
                          />
                        </div>
                      </div>

                      <div className="grid gap-4 md:grid-cols-2">
                        <div className="min-w-0">
                          <label
                            htmlFor="skill-thread-ttl"
                            className={CONFIG_LABEL_CLASS}
                          >
                            Thread TTL <span className={CONFIG_LABEL_HINT_CLASS}>(seconds)</span>
                          </label>
                          <input
                            id="skill-thread-ttl"
                            type="number"
                            min="0"
                            value={config.persistence?.ttl_seconds || 0}
                            aria-describedby={threadTtlHint ? "skill-thread-ttl-hint" : undefined}
                            onChange={(event) =>
                              handleConfigChange({
                                persistence: {
                                  ...(config.persistence ||
                                    DEFAULT_PERSISTENCE),
                                  checkpointer: "postgresSaver",
                                  ttl_seconds:
                                    parseInt(event.target.value, 10) || 0,
                                },
                              })
                            }
                            className={configControlClass({ mono: true })}
                          />
                          {threadTtlHint && <p id="skill-thread-ttl-hint" className={CONFIG_HELP_CLASS}>{threadTtlHint}</p>}
                        </div>
                        <div className="min-w-0">
                          <label
                            htmlFor="skill-store-ttl"
                            className={CONFIG_LABEL_CLASS}
                          >
                            Store TTL <span className={CONFIG_LABEL_HINT_CLASS}>(seconds)</span>
                          </label>
                          <input
                            id="skill-store-ttl"
                            type="number"
                            min="0"
                            value={config.persistence?.store_ttl || 0}
                            aria-describedby={storeTtlHint ? "skill-store-ttl-hint" : undefined}
                            onChange={(event) =>
                              handleConfigChange({
                                persistence: {
                                  ...(config.persistence ||
                                    DEFAULT_PERSISTENCE),
                                  checkpointer: "postgresSaver",
                                  store_ttl:
                                    parseInt(event.target.value, 10) || 0,
                                },
                              })
                            }
                            className={configControlClass({ mono: true })}
                          />
                          {storeTtlHint && <p id="skill-store-ttl-hint" className={CONFIG_HELP_CLASS}>{storeTtlHint}</p>}
                        </div>
                      </div>
                    </ConfigSection>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        <div
          role="tabpanel"
          id={panelId("releases")}
          aria-labelledby={tabId("releases")}
          hidden={view !== "releases"}
          className={view === "releases" ? "min-h-0 flex-1 overflow-hidden bg-white" : "hidden"}
        >
          {view === "releases" && (isNew ? (
            <p role="status" className="p-5 text-pane-body text-slate-600">Save this Skill before creating a release.</p>
          ) : (
            <SkillReleasesView
              list={releases.list}
              selectedReleaseId={releaseId}
              detail={releases.detail}
              focusComposer={focusReleaseComposer}
              working={{ revision: config.draft_revision, isDirty, isSaving, isNew }}
              testHref={releaseTestHref}
              onSelect={selectVersion}
              onRetryList={releases.reloadList}
              onRetryDetail={releases.retryDetail}
              onOpenGraph={() => changeView("graph")}
              onSaveWorking={() => void handleSaveSkill()}
              onCreate={handleCreateRelease}
              generate={draftReleaseNotes}
            />
          ))}
        </div>
      </div>
    </div>
  );
};
