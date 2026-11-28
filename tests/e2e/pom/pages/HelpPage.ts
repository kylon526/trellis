import type { Page } from "@playwright/test";
import { AuthenticatedRoutePage } from "../base/AuthenticatedRoutePage";

export class HelpPage extends AuthenticatedRoutePage {
  constructor(page: Page) {
    super(page);
  }
}
