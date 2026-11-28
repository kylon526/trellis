import { expect, test } from "@playwright/test";
import { LoginPage, SkillsDashboardPage } from "../../pom";
import { loginAsPlaywrightUser } from "../../support/auth";
import { resolvePlaywrightManagedAuthEmail } from "../../support/env";

test.use({
  storageState: {
    cookies: [],
    origins: [],
  },
});

test("unauthenticated users are redirected to login and land on Skills after signing in", async ({
  page,
}) => {
  const login = new LoginPage(page);
  const skills = new SkillsDashboardPage(page);

  await page.goto("/");
  await expect(page).toHaveURL(/\/login$/);
  await expect(login.heading()).toBeVisible();
  await expect(login.emailField()).toBeVisible();
  await expect(login.passwordField()).toBeVisible();

  await login.login(
    resolvePlaywrightManagedAuthEmail("negative-login"),
    "definitely-wrong-password"
  );
  await expect(login.errorMessage()).toBeVisible();

  await loginAsPlaywrightUser(page);
  await page.waitForLoadState("networkidle");

  const selectedProjectId = await page.evaluate(() => localStorage.getItem("selectedProjectId"));
  await skills.expectPathname(selectedProjectId ? `/projects/${selectedProjectId}/skills` : "/skills");
  await expect(skills.heading()).toBeVisible();
});
