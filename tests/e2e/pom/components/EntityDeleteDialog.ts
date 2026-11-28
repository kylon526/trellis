import { type Page } from "@playwright/test";
import { ComponentObject } from "../base/ComponentObject";

export class EntityDeleteDialog extends ComponentObject {
  constructor(page: Page) {
    super(page, page.getByTestId("entity-delete-dialog"));
  }

  confirmField() {
    return this.page.getByTestId("entity-delete-confirm");
  }

  submitButton() {
    return this.page.getByTestId("entity-delete-submit");
  }
}
