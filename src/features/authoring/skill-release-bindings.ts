export type SkillReleaseBinding = { skill_id: string; skill_release_id: string };
export class SkillReleaseBindingError extends Error {}
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function normalizeSkillReleaseBindings(value: unknown, skillIds: string[], requireComplete = false): SkillReleaseBinding[] {
  if (!Array.isArray(value) || !Array.isArray(skillIds) || skillIds.some(id => typeof id !== "string" || !uuid.test(id))) throw new SkillReleaseBindingError("Skill releases must be an array of explicit Skill/release bindings with valid Skill IDs.");
  const seen = new Set<string>();
  const selected = new Set(skillIds.map(id => id.toLowerCase()));
  const bindings = value.map(item => {
    if (!item || typeof item !== "object" || typeof item.skill_id !== "string" || !uuid.test(item.skill_id)
      || typeof item.skill_release_id !== "string" || !uuid.test(item.skill_release_id)
      || !selected.has(item.skill_id.toLowerCase()) || seen.has(item.skill_id.toLowerCase())) {
      throw new SkillReleaseBindingError("Choose at most one explicit release for each attached Skill, from the same Project.");
    }
    seen.add(item.skill_id.toLowerCase());
    return { skill_id: item.skill_id.toLowerCase(), skill_release_id: item.skill_release_id.toLowerCase() };
  });
  if (requireComplete && (selected.size !== skillIds.length || bindings.length !== selected.size)) {
    throw new SkillReleaseBindingError("Choose an explicit released version for every attached Skill before releasing the Agent.");
  }
  // Agent Skill order is authoritative for execution and snapshot hashing.
  return skillIds.flatMap(id => bindings.filter(binding => binding.skill_id === id.toLowerCase()));
}
