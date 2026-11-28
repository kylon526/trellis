import { type Page } from "@playwright/test";
import { ComponentObject } from "../base/ComponentObject";

export class SidebarNav extends ComponentObject {
  constructor(page: Page) {
    super(page, page.getByTestId("sidebar-nav"));
  }

  agentsLink() {
    return this.root.getByRole("link", { name: "Agents", exact: true });
  }

  analyticsLink() {
    return this.page.getByTestId("sidebar-link-analytics");
  }

  skillsLink() {
    return this.page.getByTestId("sidebar-link-skills");
  }

  mcpLink() {
    return this.page.getByTestId("sidebar-link-mcpServers");
  }

  async openSkills(): Promise<void> {
    await this.skillsLink().click();
  }
}
