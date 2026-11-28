import { type Page } from "@playwright/test";
import { ComponentObject } from "../base/ComponentObject";

export class AgentPlaygroundPanel extends ComponentObject {
  constructor(page: Page) {
    super(page, page.getByTestId("agent-playground-panel"));
  }

  closeButton() {
    return this.root.getByRole("button", { name: "Return to editor", exact: true });
  }

  errorBanner() {
    return this.root.getByRole("alert");
  }

  history() {
    return this.page.getByTestId("agent-playground-history");
  }

  inputField() {
    return this.root.getByRole("textbox", { name: "Test message", exact: true });
  }

  mcpHeaderValue(headerKey: string) {
    return this.root.getByPlaceholder(`Value for ${headerKey}`);
  }

  sendButton() {
    return this.root.getByRole("button", { name: "Send test message", exact: true });
  }

  runConfigButton() {
    return this.page.getByTestId("agent-playground-run-config");
  }

  runModeButton(mode: "standard" | "debug" | "verbose") {
    return this.page.getByTestId(`agent-playground-run-mode-${mode}`);
  }

  modelStrategyButton(strategy: "fast" | "reasoning") {
    return this.page.getByTestId(
      `agent-playground-model-strategy-${strategy}`
    );
  }

  async selectRunMode(mode: "standard" | "debug" | "verbose") {
    const modeButton = this.runModeButton(mode);

    if (!(await modeButton.isVisible())) {
      await this.runConfigButton().click();
    }

    await modeButton.click();
  }
}
