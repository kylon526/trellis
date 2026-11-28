import { type Page } from "@playwright/test";
import { ComponentObject } from "../base/ComponentObject";

export class SkillPlaygroundPanel extends ComponentObject {
  constructor(page: Page) {
    super(page, page.getByTestId("skill-playground-panel"));
  }

  closeButton() {
    return this.page.getByTestId("skill-playground-close");
  }

  chatTab() {
    return this.page.getByTestId("skill-playground-tab-chat");
  }

  stateTab() {
    return this.page.getByTestId("skill-playground-tab-state");
  }

  chatPanel() {
    return this.page.getByTestId("skill-playground-chat-panel");
  }

  statePanel() {
    return this.page.getByTestId("skill-playground-state-panel");
  }

  errorBanner() {
    return this.page.getByTestId("skill-playground-error");
  }

  /** The reply composer shown while a run is paused for human input. */
  inputField() {
    return this.page.getByTestId("skill-playground-input");
  }

  /** The structured trigger input form shown before a run starts. */
  inputForm() {
    return this.root.getByRole("form", { name: "Skill input" });
  }

  inputFor(fieldName: string) {
    return this.inputForm().getByLabel(fieldName, { exact: true });
  }

  runButton() {
    return this.inputForm().getByRole("button", { name: "Run Skill" });
  }

  mcpHeaderValue(headerKey: string) {
    return this.root.getByPlaceholder(`Value for ${headerKey}`);
  }

  sendButton() {
    return this.page.getByTestId("skill-playground-send");
  }
}
