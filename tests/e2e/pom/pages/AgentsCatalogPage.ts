import type { Page } from "@playwright/test";
import { AuthenticatedRoutePage } from "../base/AuthenticatedRoutePage";
import { EntityIdentityDialog } from "../components/EntityIdentityDialog";
import { EntityDeleteDialog } from "../components/EntityDeleteDialog";

export class AgentsCatalogPage extends AuthenticatedRoutePage {
  readonly identityDialog: EntityIdentityDialog;
  readonly deleteDialog: EntityDeleteDialog;

  constructor(page: Page, projectId?: string) {
    super(page, projectId);
    this.identityDialog = new EntityIdentityDialog(page);
    this.deleteDialog = new EntityDeleteDialog(page);
  }

  heading() {
    return this.page.getByRole("heading", { level: 1, name: "Agents", exact: true });
  }

  createButton() {
    return this.page.getByRole("button", { name: "Create Agent", exact: true });
  }

  agentCard(name: string) {
    return this.page.getByRole("list", { name: "Agents", exact: true })
      .getByRole("listitem").filter({
        has: this.page.getByRole("link", { name, exact: true }),
      });
  }

  /** The catalog row link, named by the Agent name, that opens the Agent. */
  openLink(name: string) {
    return this.agentCard(name).getByRole("link", { name, exact: true });
  }

  deleteButton(name: string) {
    return this.agentCard(name).getByRole("button", { name: `Delete agent ${name}`, exact: true });
  }

  emptyState() {
    return this.page.getByRole("status").filter({ hasText: "No agents yet" });
  }

  retryButton() {
    return this.page.getByRole("button", { name: "Retry loading agents" });
  }

  loadError() {
    return this.page.getByRole("alert", { name: "Agents load error", exact: true });
  }

  async goto(): Promise<void> {
    await this.gotoProjectPath("agents");
  }
}
