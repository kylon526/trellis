// Application-owned templates are copied into every release manifest.
export const SKILL_ENGINE_PROMPTS = {
  skill_system_wrapper:
    "\n\n{__persona__}\n--- SYSTEM INSTRUCTIONS ---\nTask Inputs:\n{__inputsString__}",

  global_persona: "\n--- GLOBAL INSTRUCTIONS ---\n{__system_prompt__}\n",
};

export function renderEnginePrompt(template: string, values: Record<string, string>): string {
  return template.replace(/\{(__[a-z_]+__)\}/g, (token, key: string) => values[key] ?? token);
}
