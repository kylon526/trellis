import { type Page } from "@playwright/test";
import { ComponentObject } from "../base/ComponentObject";

export class UnsavedChangesDialog extends ComponentObject {
  constructor(page: Page) {
    super(page, page.getByTestId("unsaved-changes-dialog"));
  }

  cancelButton() {
    return this.page.getByTestId("unsaved-changes-cancel");
  }

  discardButton() {
    return this.page.getByTestId("unsaved-changes-discard");
  }

  saveButton() {
    return this.page.getByTestId("unsaved-changes-save");
  }
}
