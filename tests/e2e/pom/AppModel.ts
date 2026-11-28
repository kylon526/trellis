import type { Page } from "@playwright/test";
import { ConfirmationDialog } from "./components/ConfirmationDialog";
import { AgentsCatalogPage } from "./pages/AgentsCatalogPage";
import { AgentDetailsPage } from "./pages/AgentDetailsPage";
import { HelpPage } from "./pages/HelpPage";
import { LoginPage } from "./pages/LoginPage";
import { McpServerDetailsPage } from "./pages/McpServerDetailsPage";
import { McpServersDashboardPage } from "./pages/McpServersDashboardPage";
import { SkillDetailsPage } from "./pages/SkillDetailsPage";
import { SkillsDashboardPage } from "./pages/SkillsDashboardPage";

export class TrellisApp {
  readonly login: LoginPage;
  readonly help: HelpPage;
  readonly skills: SkillsDashboardPage;
  readonly agents: AgentsCatalogPage;
  readonly agentDetails: AgentDetailsPage;
  readonly skillDetails: SkillDetailsPage;
  readonly mcpServers: McpServersDashboardPage;
  readonly mcpServerDetails: McpServerDetailsPage;
  readonly confirmationDialog: ConfirmationDialog;

  constructor(page: Page, projectId?: string) {
    this.login = new LoginPage(page);
    this.help = new HelpPage(page);
    this.skills = new SkillsDashboardPage(page, projectId);
    this.agents = new AgentsCatalogPage(page, projectId);
    this.agentDetails = new AgentDetailsPage(page, projectId);
    this.skillDetails = new SkillDetailsPage(page, projectId);
    this.mcpServers = new McpServersDashboardPage(page, projectId);
    this.mcpServerDetails = new McpServerDetailsPage(page, projectId);
    this.confirmationDialog = new ConfirmationDialog(page);
  }
}
