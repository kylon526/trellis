import { type Page } from "@playwright/test";
import { ComponentObject } from "../base/ComponentObject";

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export class ScopeSelectorDialog extends ComponentObject {
  constructor(page: Page) {
    super(page, page.getByTestId("scope-selector-dialog"));
  }

  closeButton() {
    return this.root.getByRole("button", { name: /close scope selector/i });
  }

  createOrganizationButton() {
    return this.page.getByTestId("scope-organizations-section-create");
  }

  createProjectButton() {
    return this.page.getByTestId("scope-projects-section-create");
  }

  private section(sectionTestId: string) {
    return this.page.getByTestId(sectionTestId);
  }

  private sectionSelectButton(sectionTestId: string, name: string) {
    return this.section(sectionTestId)
      .getByRole("button", {
        name: new RegExp(`^${escapeRegExp(name)}(?:\\b|\\s|$)`, "i"),
      })
      .first();
  }

  private sectionEditButton(sectionTestId: string, name: string) {
    return this.section(sectionTestId)
      .getByRole("button", {
        name: new RegExp(`^Edit ${escapeRegExp(name)}$`, "i"),
      })
      .first();
  }

  organizationRow(name: string) {
    return this.sectionSelectButton("scope-organizations-section", name);
  }

  organizationEditButton(name: string) {
    return this.sectionEditButton("scope-organizations-section", name);
  }

  projectRow(name: string) {
    return this.sectionSelectButton("scope-projects-section", name);
  }

  projectEditButton(name: string) {
    return this.sectionEditButton("scope-projects-section", name);
  }

  async selectOrganization(name: string): Promise<void> {
    await this.organizationRow(name).click();
  }

  async selectProject(name: string): Promise<void> {
    await this.projectRow(name).click();
  }
}
