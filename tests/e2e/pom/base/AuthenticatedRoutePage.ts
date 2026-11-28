import type { Page } from "@playwright/test";
import { AppHeader } from "../components/AppHeader";
import { SidebarNav } from "../components/SidebarNav";
import { PageObject } from "./PageObject";
import { buildProjectHref, getProjectIdFromPath, type ProjectSection } from "@/src/features/platform/navigation";

export class AuthenticatedRoutePage extends PageObject {
  readonly header: AppHeader;
  readonly sidebar: SidebarNav;

  constructor(page: Page, private readonly initialProjectId?: string) {
    super(page);
    this.header = new AppHeader(page);
    this.sidebar = new SidebarNav(page);
  }

  protected async gotoProjectPath(section: ProjectSection, resourceId?: string): Promise<void> {
    const url = new URL(this.page.url());
    const projectId = getProjectIdFromPath(url.pathname) ?? (
      /^https?:$/.test(url.protocol)
        ? await this.page.evaluate(() => localStorage.getItem("selectedProjectId"))
        : null
    ) ?? this.initialProjectId;
    await this.gotoPath(buildProjectHref(projectId, section, resourceId));
  }
}
