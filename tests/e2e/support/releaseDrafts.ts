import type { Page } from "@playwright/test";

/**
 * Answers every App, Skill, and Agent release-note draft request with fixed
 * text, so tests that open a release composer never reach the drafting model.
 * Drafts never replace text a test types into the composer.
 */
export async function fakeReleaseNoteDrafts(page: Page) {
  await page.route("**/api/projects/*/*/*/release-notes", route =>
    route.fulfill({ json: { changelog: "Drafted summary", releaseNotes: "" } }));
}
