import { test, expect } from "@playwright/test";
import { deliverThenSettle, runAfterResponse } from "@/src/features/execution/streaming";

test("the outcome is delivered before bookkeeping starts, and every task settles before returning", async () => {
  const events: string[] = [];
  const task = (name: string, ms: number, fail = false) => async () => {
    events.push(`${name}:start`);
    await new Promise(resolve => setTimeout(resolve, ms));
    events.push(`${name}:end`);
    if (fail) throw new Error(`${name} failed`);
  };

  await deliverThenSettle(() => events.push("deliver"), [task("log", 20, true), task("lineage", 5)]);
  events.push("close");

  expect(events[0]).toBe("deliver");
  expect(events.at(-1)).toBe("close");
  expect(events).toEqual(expect.arrayContaining(["log:end", "lineage:end"]));
  expect(events.indexOf("log:end")).toBeLessThan(events.indexOf("close"));
});

test("bookkeeping still settles when delivery fails", async () => {
  let settled = false;
  await expect(deliverThenSettle(() => { throw new Error("stream closed"); }, [async () => { settled = true; }]))
    .rejects.toThrow("stream closed");
  expect(settled).toBe(true);
});

test("outside a request, after-response bookkeeping runs inline and is awaited", async () => {
  let done = false;
  await runAfterResponse(async () => {
    await new Promise(resolve => setTimeout(resolve, 5));
    done = true;
  });
  expect(done).toBe(true);
});
