export const DEFAULT_SKILL_NAME = "New Skill";

export function sanitizeSkillName(name: string) {
  return name.trim();
}

export function normalizeSkillName(name: string) {
  return sanitizeSkillName(name).toLocaleLowerCase();
}

export function isDefaultSkillName(name: string) {
  const normalized = sanitizeSkillName(name);

  if (normalized === DEFAULT_SKILL_NAME) {
    return true;
  }

  const suffixMatch = normalized.match(/^New Skill (\d+)$/);
  if (!suffixMatch) {
    return false;
  }

  return Number(suffixMatch[1]) >= 2;
}

export function getNextDefaultSkillName(existingNames: string[]) {
  const normalizedNames = new Set(existingNames.map(normalizeSkillName));

  if (!normalizedNames.has(normalizeSkillName(DEFAULT_SKILL_NAME))) {
    return DEFAULT_SKILL_NAME;
  }

  let suffix = 2;
  while (
    normalizedNames.has(normalizeSkillName(`${DEFAULT_SKILL_NAME} ${suffix}`))
  ) {
    suffix += 1;
  }

  return `${DEFAULT_SKILL_NAME} ${suffix}`;
}
