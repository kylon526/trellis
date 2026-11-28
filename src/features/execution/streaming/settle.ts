import { after } from "next/server.js";

/**
 * Delivers a run's result first, then waits for every bookkeeping task (activity
 * logs, lineage finalization) to settle. Callers close their stream afterward,
 * so the client sees the result without waiting on bookkeeping, and the
 * bookkeeping still finishes before the response ends. Bookkeeping failures are
 * ignored, as they were when these writes ran before delivery.
 *
 * Writes that a client's next request depends on, such as recording a pending
 * interrupt, are not bookkeeping and must finish before delivery.
 */
export async function deliverThenSettle(
  deliver: () => void,
  bookkeeping: Array<() => Promise<unknown>>
) {
  try {
    deliver();
  } finally {
    await Promise.allSettled(bookkeeping.map(task => task()));
  }
}

/**
 * Runs bookkeeping after a non-streamed response is sent, using Next's `after`
 * so the platform keeps the function alive until it finishes. Outside a request
 * (for example, when a route handler is called directly in tests) it runs inline.
 */
export async function runAfterResponse(task: () => Promise<unknown>) {
  try {
    after(task);
  } catch {
    await task();
  }
}
