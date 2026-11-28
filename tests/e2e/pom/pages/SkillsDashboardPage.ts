import type { Page } from "@playwright/test";
import { AuthenticatedRoutePage } from "../base/AuthenticatedRoutePage";
import { SkillDeleteDialog } from "../components/SkillDeleteDialog";

function escapeForRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export class SkillsDashboardPage extends AuthenticatedRoutePage {
  readonly skillDeleteDialog: SkillDeleteDialog;

  constructor(page: Page, projectId?: string) {
    super(page, projectId);
    this.skillDeleteDialog = new SkillDeleteDialog(page);
  }

  heading() {
    return this.page.getByRole("heading", { name: /^skills$/i });
  }

  createSkillButton() {
    return this.page.getByRole("button", { name: /create skill/i });
  }

  skillCard(name: string) {
    return this.page.getByTestId("skills-card").filter({
      has: this.page.getByRole("link", { name, exact: true }),
    });
  }

  /** The catalog row link, named by the Skill name, that opens the editor. */
  editButton(name: string) {
    return this.skillCard(name).getByRole("link", { name, exact: true });
  }

  deleteButton(name: string) {
    return this.skillCard(name).getByRole("button", {
      name: new RegExp(`delete skill ${escapeForRegex(name)}`, "i"),
    });
  }

  async goto(): Promise<void> {
    await this.gotoProjectPath("skills");
  }
}
