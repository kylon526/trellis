import { type Page } from "@playwright/test";
import { ComponentObject } from "../base/ComponentObject";

export class ConfirmationDialog extends ComponentObject {
  constructor(page: Page) {
    super(page, page.getByRole("dialog", { name: /^delete /i }));
  }

  cancelButton() {
    return this.root.getByRole("button", { name: "Cancel", exact: true });
  }

  confirmButton() {
    return this.root.getByRole("button", { name: /^delete /i });
  }

  errorMessage() {
    return this.root.getByRole("alert");
  }
}
