import type { Page } from "@playwright/test";
import { AuthenticatedRoutePage } from "../base/AuthenticatedRoutePage";

function escapeForRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export class McpServersDashboardPage extends AuthenticatedRoutePage {
  constructor(page: Page, projectId?: string) {
    super(page, projectId);
  }

  heading() {
    return this.page.getByRole("heading", {
      name: "MCP Servers",
      exact: true,
    });
  }

  addServerButton() {
    return this.page.getByTestId("mcp-servers-dashboard-add-server");
  }

  serverCard(name: string) {
    return this.page
      .getByTestId("mcp-servers-dashboard-server-card")
      .filter({
        has: this.page.getByText(new RegExp(`^${escapeForRegex(name)}$`)),
      })
      .first();
  }

  deleteButton(name: string) {
    return this.serverCard(name).getByTestId(
      "mcp-servers-dashboard-delete-server"
    );
  }

  async goto(): Promise<void> {
    await this.gotoProjectPath("mcp-servers");
  }
}
