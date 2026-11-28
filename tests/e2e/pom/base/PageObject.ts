import { expect, type Page } from "@playwright/test";

export class PageObject {
  protected readonly page: Page;

  constructor(page: Page) {
    this.page = page;
  }

  protected async gotoPath(path: string): Promise<void> {
    await this.page.goto(path);
  }

  async expectPathname(pathname: string | RegExp): Promise<void> {
    const currentPathname = () => new URL(this.page.url()).pathname;

    if (typeof pathname === "string") {
      await expect.poll(currentPathname).toBe(pathname);
      return;
    }

    await expect.poll(currentPathname).toMatch(pathname);
  }
}
