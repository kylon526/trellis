import { type Page } from "@playwright/test";
import { ComponentObject } from "../base/ComponentObject";

export class EntityIdentityDialog extends ComponentObject {
  constructor(page: Page) {
    super(page, page.getByTestId("entity-identity-dialog"));
  }

  titleField() {
    return this.page.getByTestId("entity-identity-name");
  }

  descriptionField() {
    return this.page.getByTestId("entity-identity-description");
  }

  submitButton() {
    return this.page.getByTestId("entity-identity-submit");
  }

  deleteButton() {
    return this.page.getByTestId("entity-identity-delete");
  }

  async fill(name: string, description: string): Promise<void> {
    await this.titleField().fill(name);
    await this.descriptionField().fill(description);
  }
}
