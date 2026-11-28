import type { Page } from "@playwright/test";
import { PageObject } from "../base/PageObject";

export class LoginPage extends PageObject {
  constructor(page: Page) {
    super(page);
  }

  heading() {
    return this.page.getByRole("heading", { name: /sign in to trellis/i });
  }

  emailField() {
    return this.page.getByPlaceholder("Email address...");
  }

  passwordField() {
    return this.page.getByPlaceholder("Access password...");
  }

  submitButton() {
    return this.page.getByRole("button", { name: /access trellis/i });
  }

  errorMessage() {
    return this.page.getByText(/incorrect password/i);
  }

  async login(email: string, password: string): Promise<void> {
    await this.emailField().fill(email);
    await this.passwordField().fill(password);
    await this.submitButton().click();
  }
}
