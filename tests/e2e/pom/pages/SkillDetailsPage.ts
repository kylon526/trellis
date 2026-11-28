import type { Page } from "@playwright/test";
import { EntityIdentityDialog } from "../components/EntityIdentityDialog";
import { SkillEditorPanel } from "../components/SkillEditorPanel";
import { SkillPlaygroundPanel } from "../components/SkillPlaygroundPanel";
import { UnsavedChangesDialog } from "../components/UnsavedChangesDialog";
import { AuthenticatedRoutePage } from "../base/AuthenticatedRoutePage";

export class SkillDetailsPage extends AuthenticatedRoutePage {
  readonly editor: SkillEditorPanel;
  readonly playground: SkillPlaygroundPanel;
  readonly identityDialog: EntityIdentityDialog;
  readonly unsavedChangesDialog: UnsavedChangesDialog;

  constructor(page: Page, projectId?: string) {
    super(page, projectId);
    this.editor = new SkillEditorPanel(page);
    this.playground = new SkillPlaygroundPanel(page);
    this.identityDialog = new EntityIdentityDialog(page);
    this.unsavedChangesDialog = new UnsavedChangesDialog(page);
  }

  backButton() {
    return this.page.getByRole("button", { name: "Back to Skills", exact: true });
  }

  async goto(id: string): Promise<void> {
    await this.gotoProjectPath("skills", id);
  }
}
