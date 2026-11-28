import { type Page } from "@playwright/test";
import { ComponentObject } from "../base/ComponentObject";

export class SkillEditorPanel extends ComponentObject {
  constructor(page: Page) {
    super(page, page.getByTestId("skill-editor-shell"));
  }

  heading() {
    return this.page.getByRole("heading", { level: 1 });
  }

  testSkillButton() {
    return this.page.getByTestId("skill-editor-test");
  }

  saveChangesButton() {
    return this.page.getByTestId("skill-editor-save");
  }

  viewTabs() {
    return this.root.getByRole("tablist", { name: "Skill views" });
  }

  graphTab() {
    return this.viewTabs().getByRole("tab", { name: "Graph", exact: true });
  }

  configurationTab() {
    return this.viewTabs().getByRole("tab", { name: "Configuration", exact: true });
  }

  releasesTab() {
    return this.viewTabs().getByRole("tab", { name: "Releases", exact: true });
  }

  graphPanel() {
    return this.page.getByRole("tabpanel", { name: "Graph", exact: true });
  }

  graphPanelAlert() {
    return this.graphPanel().getByRole("alert");
  }

  configurationPanel() {
    return this.page.getByTestId("skill-editor-configuration-panel");
  }

  toolbar() {
    return this.page.getByTestId("skill-editor-toolbar");
  }

  createReleaseButton() {
    return this.toolbar().getByRole("button", { name: "Create release", exact: true });
  }

  releaseComposer() {
    return this.page.getByRole("form", { name: "Create release" });
  }

  versionButton() {
    return this.page.getByTestId("skill-editor-version");
  }

  versionMenu() {
    return this.page.getByRole("menu", { name: "Version" });
  }

  versionOption(name: string | RegExp) {
    return this.versionMenu().getByRole("menuitemradio", { name });
  }

  readOnlyBanner() {
    return this.page.getByTestId("skill-editor-release-banner");
  }

  backToWorkingCopyButton() {
    return this.readOnlyBanner().getByRole("button", { name: "Back to working copy", exact: true });
  }

  testReleaseLink() {
    return this.page.getByTestId("skill-editor-test-release");
  }

  saveState() {
    return this.page.getByTestId("skill-editor-save-state");
  }

  releaseCanvas() {
    return this.page.getByTestId("skill-editor-release-canvas");
  }

  canvas() {
    return this.page.getByTestId("skill-editor-canvas");
  }

  canvasNodeById(nodeId: string) {
    return this.canvas().getByTestId(`rf__node-${nodeId}`);
  }

  descriptionField() {
    return this.page.getByPlaceholder("What does this skill accomplish?");
  }

  titleField() {
    return this.page.getByLabel("Skill Title");
  }

  advancedConfigurationButton() {
    return this.configurationPanel().getByRole("button", { name: "Advanced configuration", exact: true });
  }

  modelField() {
    return this.page.getByLabel("Model", { exact: true });
  }

  reasoningLevelField() {
    return this.page.getByLabel("Reasoning level", { exact: true });
  }

  threadTtlField() {
    return this.page.locator("#skill-thread-ttl");
  }

  storeTtlField() {
    return this.page.locator("#skill-store-ttl");
  }
}
