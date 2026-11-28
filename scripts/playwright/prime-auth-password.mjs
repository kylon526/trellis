import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const playwrightAdminPasswordPath = join(
  process.cwd(),
  "tests/e2e/.local/playwright-admin-password.txt"
);

function generatePlaywrightAdminPassword() {
  return randomBytes(24).toString("base64url");
}

function readExistingPassword() {
  try {
    const value = readFileSync(playwrightAdminPasswordPath, "utf8").trim();
    return value || null;
  } catch {
    return null;
  }
}

const existingPassword = readExistingPassword();

if (existingPassword) {
  console.log(
    `Reusing existing Playwright auth password from ${playwrightAdminPasswordPath}.`
  );
  process.exit(0);
}

mkdirSync(dirname(playwrightAdminPasswordPath), { recursive: true });

writeFileSync(
  playwrightAdminPasswordPath,
  `${generatePlaywrightAdminPassword()}\n`,
  {
    encoding: "utf8",
    mode: 0o600,
  }
);

console.log(
  `Created Playwright auth password file at ${playwrightAdminPasswordPath}.`
);
