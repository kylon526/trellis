import type { startExecutionLineage } from "@/src/infrastructure/persistence/execution-lineage";
import type { FileExportHandler } from "../skills/runtime/utils/file-exporter";
import { executeAgentManifest } from "../skills";
import type { ManifestExecutionReporter } from "../skills/runtime/types";
import { resumeInterruptedSkill, runExecutiveAgent, type SkillInterruptPayload } from "../agents";
import type { AgentExecutionReporter } from "../agents";
import type { ReleaseRunClaim } from "./context";
import type { parseReleaseRunRequest } from "./request";
import type { parseConnectionHeaders, resolveResourceRelease } from "./resolve";

// Playground and App invocation share the same frozen execution path. Target
// authorization and conversation claims happen before entering the executor.
export async function executeReleasedTarget({ resolved, body, claim, connectionHeaders, resourceId,
  agentReporter, skillReporter, fileExportHandler, lineage }: {
  resolved: Awaited<ReturnType<typeof resolveResourceRelease>>;
  body: ReturnType<typeof parseReleaseRunRequest>; claim: ReleaseRunClaim;
  connectionHeaders: ReturnType<typeof parseConnectionHeaders>; resourceId: string;
  agentReporter: AgentExecutionReporter; skillReporter: ManifestExecutionReporter;
  fileExportHandler: FileExportHandler; lineage: Awaited<ReturnType<typeof startExecutionLineage>>;
}) {
  let pending: SkillInterruptPayload | undefined;
  let final: Record<string, unknown>;
  if (resolved.agent) {
    const frozen = { snapshot: resolved.agent.snapshot_json, profile: body.profile, manifests: resolved.manifests, connectionHeaders };
    const reporter = { ...agentReporter, onSkillInterrupt: (interrupt: SkillInterruptPayload) => { pending = interrupt; } };
    // The request parser guarantees text input for Agent targets.
    let input = typeof body.input === "string" ? body.input : "";
    let resumedResult: unknown;
    if (body.resume && claim.interrupt) {
      const resumed = await resumeInterruptedSkill(resolved.skills, resolved.servers, claim.interrupt, body.resume.data,
        reporter, {}, fileExportHandler, frozen);
      if (resumed.status === "completed") {
        resumedResult = resumed.result.result;
        input = `A paused Skill completed with this result. Continue the original task without rerunning it:\n${JSON.stringify(resumedResult)}`;
      }
    }
    const result = pending ? undefined : await runExecutiveAgent(resolved.agent.snapshot_json.source, resolved.skills,
      resolved.servers, input, claim.threadId, reporter, { frozen, fileExportHandler, lineage,
        modelStrategy: body.profile === "fast" ? "fast" : "reasoning" });
    pending = pending ?? result?.interrupt;
    final = { type: "final", message: result?.message ?? "", structuredResponse: result?.structuredResponse ?? resumedResult ?? null };
  } else {
    const manifest = resolved.skillReleases[0].execution_manifest_json;
    const result = await executeAgentManifest(manifest, body.input, claim.threadId, body.resume?.data,
      skillReporter, resolved.servers, {}, fileExportHandler, lineage, { manifest, connectionHeaders });
    if (result.status === "interrupted") pending = { skillId: resourceId, skillName: resolved.skills[0].name,
      skillThreadId: claim.threadId, node: result.node!, nodeLabel: result.nodeLabel,
      feedbackRequest: result.feedbackRequest, state: result.state };
    final = { type: "final", result: result.result };
  }
  return { pending, final };
}
