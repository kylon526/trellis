import { expect, type ConsoleMessage, type Page, type Request, type Response } from "@playwright/test";

type Matcher<T> = string | RegExp | ((value: T) => boolean);

type FailureRecord = {
  kind: "console" | "pageerror" | "requestfailed" | "response";
  detail: string;
};

function matches<T>(matcher: Matcher<T>, value: T, text: string): boolean {
  if (typeof matcher === "string") {
    return text.includes(matcher);
  }

  if (matcher instanceof RegExp) {
    return matcher.test(text);
  }

  return matcher(value);
}

function describeRequest(request: Request): string {
  return `${request.method()} ${request.url()}`;
}

function describeResponse(response: Response): string {
  return `${response.status()} ${response.request().method()} ${response.url()}`;
}

export class PageFailurePolicy {
  private readonly failures: FailureRecord[] = [];
  private readonly pendingConsoleFailures: Promise<void>[] = [];
  private readonly allowedConsole = new Set<Matcher<ConsoleMessage>>();
  private readonly allowedPageErrors = new Set<Matcher<Error>>();
  private readonly allowedRequestFailures = new Set<Matcher<Request>>();
  private readonly allowedResponses = new Set<Matcher<Response>>();

  constructor(private readonly page: Page) {}

  allowConsoleMessage(matcher: Matcher<ConsoleMessage>): void {
    this.allowedConsole.add(matcher);
  }

  allowPageError(matcher: Matcher<Error>): void {
    this.allowedPageErrors.add(matcher);
  }

  allowRequestFailure(matcher: Matcher<Request>): void {
    this.allowedRequestFailures.add(matcher);
  }

  allowResponseFailure(matcher: Matcher<Response>): void {
    this.allowedResponses.add(matcher);
  }

  private isAllowed<T>(
    matchers: Set<Matcher<T>>,
    value: T,
    detail: string
  ): boolean {
    for (const matcher of matchers) {
      if (matches(matcher, value, detail)) {
        return true;
      }
    }

    return false;
  }

  private async describeConsoleMessage(message: ConsoleMessage): Promise<string> {
    const baseText = message.text();
    if (baseText && !baseText.includes("JSHandle@")) {
      return baseText;
    }

    const serializedArgs = await Promise.all(
      message.args().map(async (arg) => {
        try {
          const described = await arg.evaluate((value) => {
            if (typeof value === "string") return value;

            if (value instanceof Error) {
              return `${value.name}: ${value.message}`;
            }

            if (
              value &&
              typeof value === "object" &&
              "message" in value &&
              typeof (value as { message?: unknown }).message === "string"
            ) {
              const maybeName =
                "name" in value && typeof (value as { name?: unknown }).name === "string"
                  ? `${String((value as { name?: string }).name)}: `
                  : "";
              return `${maybeName}${String((value as { message: string }).message)}`;
            }

            return JSON.stringify(value);
          });

          if (described) {
            return described;
          }
        } catch {}

        return arg.toString();
      })
    );

    const detail = serializedArgs
      .map((value) => value.trim())
      .filter(Boolean)
      .join(" ");

    return detail || baseText || "Unknown console error";
  }

  readonly onConsole = (message: ConsoleMessage): void => {
    if (message.type() !== "error") {
      return;
    }

    const pendingFailure = this.describeConsoleMessage(message).then((detail) => {
      if (this.isAllowed(this.allowedConsole, message, detail)) {
        return;
      }

      this.failures.push({
        kind: "console",
        detail,
      });
    });

    this.pendingConsoleFailures.push(pendingFailure);
  };

  readonly onPageError = (error: Error): void => {
    const detail = error.message || String(error);
    if (this.isAllowed(this.allowedPageErrors, error, detail)) {
      return;
    }

    this.failures.push({
      kind: "pageerror",
      detail,
    });
  };

  readonly onRequestFailed = (request: Request): void => {
    const errorText = request.failure()?.errorText || "Unknown failure";
    if (
      errorText.includes("ERR_ABORTED") ||
      errorText.includes("NS_BINDING_ABORTED") ||
      errorText.toLowerCase().includes("cancelled")
    ) {
      return;
    }

    const detail = `${describeRequest(request)} :: ${errorText}`;
    if (this.isAllowed(this.allowedRequestFailures, request, detail)) {
      return;
    }

    this.failures.push({
      kind: "requestfailed",
      detail,
    });
  };

  readonly onResponse = (response: Response): void => {
    if (response.status() < 500) {
      return;
    }

    const detail = describeResponse(response);
    if (this.isAllowed(this.allowedResponses, response, detail)) {
      return;
    }

    this.failures.push({
      kind: "response",
      detail,
    });
  };

  attach(): void {
    this.page.on("console", this.onConsole);
    this.page.on("pageerror", this.onPageError);
    this.page.on("requestfailed", this.onRequestFailed);
    this.page.on("response", this.onResponse);
  }

  detach(): void {
    this.page.off("console", this.onConsole);
    this.page.off("pageerror", this.onPageError);
    this.page.off("requestfailed", this.onRequestFailed);
    this.page.off("response", this.onResponse);
  }

  async assertNoFailures(): Promise<void> {
    await Promise.all(this.pendingConsoleFailures);

    if (this.failures.length === 0) {
      return;
    }

    const rendered = this.failures
      .map((failure, index) => `${index + 1}. [${failure.kind}] ${failure.detail}`)
      .join("\n");

    expect(
      this.failures,
      `Unexpected browser failures were captured:\n${rendered}`
    ).toHaveLength(0);
  }
}
