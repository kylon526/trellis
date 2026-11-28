import { type Page } from "@playwright/test";
import { ComponentObject } from "../base/ComponentObject";
import { ScopeSelectorDialog } from "./ScopeSelectorDialog";

export class AppHeader extends ComponentObject {
  readonly scopeDialog: ScopeSelectorDialog;

  constructor(page: Page) {
    super(page, page.getByTestId("sidebar-nav"));
    this.scopeDialog = new ScopeSelectorDialog(page);
  }

  scopeLauncher() {
    return this.page.getByTestId("scope-launcher");
  }

  helpButton() {
    return this.page.getByTestId("sidebar-help");
  }

  userMenuButton() {
    return this.page.getByTestId("sidebar-user-menu");
  }

  userMenu() {
    return this.page.getByRole("menu");
  }

  signOutButton() {
    return this.userMenu().getByRole("menuitem", { name: /sign out/i });
  }

  async openScopeDialog(): Promise<void> {
    await this.scopeLauncher().click();
  }

  async openUserMenu(): Promise<void> {
    await this.userMenuButton().click();
  }
}
