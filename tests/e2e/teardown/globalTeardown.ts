import { cleanupCurrentPlaywrightHarnessState } from "../support/harnessCleanup";

export default async function globalTeardown() {
  await cleanupCurrentPlaywrightHarnessState({
    removeRunRecordOnSuccess: true,
  });
}
