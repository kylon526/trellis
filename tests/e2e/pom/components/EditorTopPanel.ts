import { type Page } from "@playwright/test";
import { ComponentObject } from "../base/ComponentObject";

export class EditorTopPanel extends ComponentObject {
  constructor(page: Page) {
    super(page, page.getByTestId("editor-top-panel"));
  }

  title() {
    return this.root.getByRole("heading", { level: 1 });
  }

  saveButton() {
    return this.page.getByTestId("editor-top-panel-save");
  }
}
