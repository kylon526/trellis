import { type Page } from "@playwright/test";
import { ComponentObject } from "../base/ComponentObject";

export class SkillDeleteDialog extends ComponentObject {
  constructor(page: Page) {
    super(page, page.getByTestId("skill-delete-dialog"));
  }

  confirmField() {
    return this.page.getByTestId("skill-delete-confirm");
  }

  submitButton() {
    return this.page.getByTestId("skill-delete-submit");
  }

  detailsToggleButton() {
    return this.page.getByTestId("skill-delete-toggle-details");
  }
}
