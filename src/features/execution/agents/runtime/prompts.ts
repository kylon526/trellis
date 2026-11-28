export const AGENT_FINAL_USER_TEMPLATE = "Original user request:\n{__user_input__}\n\nDelegation results:\n{__delegation_results__}\n\nStructured response:\n{__structured_response__}\n\nInternal assistant draft from the orchestration pass.\nUse this only as fallback context if the delegated results are empty:\n{__internal_draft__}";

export function renderAgentPrompt(template: string, values: Record<string, string>) {
  return template.replace(/\{(__[a-z_]+__)\}/g, (token, key: string) => values[key] ?? token);
}
