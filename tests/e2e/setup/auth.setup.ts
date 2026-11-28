import { test as setup } from "@playwright/test";
import {
  cleanupCurrentPlaywrightHarnessState,
  cleanupStalePlaywrightHarnessState,
} from "../support/harnessCleanup";

setup("prepare Playwright harness state", async () => {
  await cleanupStalePlaywrightHarnessState();
  await cleanupCurrentPlaywrightHarnessState();
});
