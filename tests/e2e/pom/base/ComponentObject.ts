import { expect, type Locator, type Page } from "@playwright/test";

export class ComponentObject {
  protected readonly page: Page;
  readonly root: Locator;

  constructor(page: Page, root: Locator) {
    this.page = page;
    this.root = root;
  }

  async expectVisible(): Promise<void> {
    await expect(this.root).toBeVisible();
  }
}
