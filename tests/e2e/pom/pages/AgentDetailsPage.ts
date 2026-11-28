import type { Page } from "@playwright/test";
import { AuthenticatedRoutePage } from "../base/AuthenticatedRoutePage";
import { AgentPlaygroundPanel } from "../components/AgentPlaygroundPanel";
import { AgentEditorPanel } from "../components/AgentEditorPanel";
import { UnsavedChangesDialog } from "../components/UnsavedChangesDialog";

export class AgentDetailsPage extends AuthenticatedRoutePage {
  readonly editor: AgentEditorPanel;
  readonly playground: AgentPlaygroundPanel;
  readonly unsavedChangesDialog: UnsavedChangesDialog;

  constructor(page: Page, projectId?: string) {
    super(page, projectId);
    this.editor = new AgentEditorPanel(page);
    this.playground = new AgentPlaygroundPanel(page);
    this.unsavedChangesDialog = new UnsavedChangesDialog(page);
  }

  backButton() {
    return this.page.getByRole("button", { name: "Back to Agents", exact: true });
  }

  async goto(id: string): Promise<void> {
    await this.gotoProjectPath("agents", id);
  }
}
