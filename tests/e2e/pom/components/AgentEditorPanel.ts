import { type Page } from "@playwright/test";
import { ComponentObject } from "../base/ComponentObject";

export class AgentEditorPanel extends ComponentObject {
  constructor(page: Page) {
    super(page, page.getByTestId("agent-editor-shell"));
  }

  heading() {
    return this.page.getByRole("heading", { level: 1 });
  }

  testButton() {
    return this.page.getByTestId("agent-editor-test");
  }

  saveButton() {
    return this.page.getByTestId("agent-editor-save");
  }

  viewTabs() {
    return this.root.getByRole("tablist", { name: "Agent views" });
  }

  configurationTab() {
    return this.viewTabs().getByRole("tab", { name: "Configuration", exact: true });
  }

  releasesTab() {
    return this.viewTabs().getByRole("tab", { name: "Releases", exact: true });
  }

  toolbar() {
    return this.page.getByTestId("agent-editor-toolbar");
  }

  createReleaseButton() {
    return this.toolbar().getByRole("button", { name: "Create release", exact: true });
  }

  releaseComposer() {
    return this.page.getByRole("form", { name: "Create release" });
  }

  releaseHistory() {
    return this.page.getByRole("navigation", { name: "Release history" });
  }

  versionButton() {
    return this.page.getByTestId("agent-editor-version");
  }

  versionMenu() {
    return this.page.getByRole("menu", { name: "Version" });
  }

  versionOption(name: string | RegExp) {
    return this.versionMenu().getByRole("menuitemradio", { name });
  }

  readOnlyBanner() {
    return this.page.getByTestId("agent-editor-release-banner");
  }

  backToWorkingCopyButton() {
    return this.readOnlyBanner().getByRole("button", { name: "Back to working copy", exact: true });
  }

  testReleaseLink() {
    return this.page.getByTestId("agent-editor-test-release");
  }

  saveState() {
    return this.page.getByTestId("agent-editor-save-state");
  }

  advancedConfigurationButton() {
    return this.root.getByRole("button", { name: "Advanced configuration", exact: true });
  }

  nameField() {
    return this.root.getByLabel("Agent Name", { exact: true });
  }

  descriptionField() {
    return this.root.getByRole("textbox", {
      name: "Agent Description",
      exact: true,
    });
  }

  skillSearch() {
    return this.root.getByRole("searchbox", { name: "Search project Skills" });
  }

  skillOption(name: string) {
    return this.root.getByRole("checkbox", { name, exact: true });
  }

  removeSkillButton(name: string) {
    return this.root.getByRole("button", { name: `Remove skill ${name}`, exact: true });
  }

  systemPromptField() {
    return this.root.getByRole("textbox", { name: "Behavior Prompt", exact: true });
  }
}
