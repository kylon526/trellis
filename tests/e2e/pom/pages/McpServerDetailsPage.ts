import type { Page } from "@playwright/test";
import { EditorTopPanel } from "../components/EditorTopPanel";
import { AuthenticatedRoutePage } from "../base/AuthenticatedRoutePage";

export class McpServerDetailsPage extends AuthenticatedRoutePage {
  readonly topPanel: EditorTopPanel;

  constructor(page: Page, projectId?: string) {
    super(page, projectId);
    this.topPanel = new EditorTopPanel(page);
  }

  serverNameField() {
    return this.page.getByTestId("mcp-server-editor-name");
  }

  serverUrlField() {
    return this.page.getByTestId("mcp-server-editor-url");
  }

  healthUrlField() {
    return this.page.getByTestId("mcp-server-editor-health-url");
  }

  authOption(type: "none" | "api_key" | "bearer") {
    return this.page.getByTestId(`mcp-server-editor-auth-${type}`);
  }

  authTokenField() {
    return this.page.getByTestId("mcp-server-editor-auth-token");
  }

  addHeaderButton() {
    return this.page.getByTestId("mcp-server-editor-add-header");
  }

  headerKeyFields() {
    return this.page.getByTestId("mcp-server-editor-header-key");
  }

  headerRequiredToggles() {
    return this.page.getByTestId("mcp-server-editor-toggle-header-required");
  }

  async goto(id: string): Promise<void> {
    await this.gotoProjectPath("mcp-servers", id);
  }
}
