import { APIConnectionError, APITimeoutError, APIUserAbortError, errorFromResponse, type APIError } from "./errors.js";

export type Fetch = (url: string, init: RequestInit) => Promise<Response>;

export type HttpRequest = { url: string; init: RequestInit };

export type SendPolicy = {
  fetch: Fetch;
  timeout: number;
  maxRetries: number;
  signal?: AbortSignal | undefined;
};

export type HttpResponse = { response: Response; controller: AbortController };

type Attempt = { sent: HttpResponse } | { retryInMs: number };

const MAX_RETRY_AFTER_MS = 60_000;
const INITIAL_RETRY_DELAY_MS = 500;
const MAX_RETRY_DELAY_MS = 8_000;

export async function send(request: HttpRequest, policy: SendPolicy): Promise<HttpResponse> {
  for (let retry = 0; ; retry++) {
    const attempt = await attemptOnce(request, policy, retry);
    if ("sent" in attempt) return attempt.sent;
    await sleep(attempt.retryInMs, policy.signal);
  }
}

export async function readText({ response, controller }: HttpResponse): Promise<string> {
  try {
    return await response.text();
  } catch (error) {
    throw controller.signal.aborted ? new APIUserAbortError() : new APIConnectionError(error);
  }
}

async function attemptOnce(request: HttpRequest, policy: SendPolicy, retry: number): Promise<Attempt> {
  const canRetry = retry < policy.maxRetries;
  let sent: HttpResponse;
  try {
    sent = await fetchOnce(request, policy);
  } catch (error) {
    if (canRetry && error instanceof APIConnectionError) return { retryInMs: backoffMs(retry) };
    throw error;
  }
  const { response } = sent;
  if (response.ok) return { sent };
  const error = await errorFromResponse(response);
  if (!canRetry || !isRetryable(error)) throw error;
  return { retryInMs: retryDelayMs(response.headers, retry) };
}

async function fetchOnce(request: HttpRequest, policy: SendPolicy): Promise<HttpResponse> {
  const userSignal = policy.signal;
  if (userSignal?.aborted) throw new APIUserAbortError();
  const controller = new AbortController();
  userSignal?.addEventListener("abort", () => controller.abort(), { once: true });
  const timer = setTimeout(() => controller.abort(), policy.timeout);
  try {
    const response = await policy.fetch(request.url, { ...request.init, signal: controller.signal });
    return { response, controller };
  } catch (error) {
    throw fetchError(error, controller, userSignal);
  } finally {
    clearTimeout(timer);
  }
}

function fetchError(error: unknown, controller: AbortController, userSignal: AbortSignal | undefined): APIError {
  if (userSignal?.aborted) return new APIUserAbortError();
  if (controller.signal.aborted) return new APITimeoutError();
  return new APIConnectionError(error);
}

// The server sends x-should-retry: false after it charged a call, so a retry cannot charge it again.
// The allowance resets at the start of the next month, so a retry cannot succeed sooner.
function isRetryable({ status, code, headers }: APIError): boolean {
  const shouldRetry = headers?.get("x-should-retry");
  if (shouldRetry === "true") return true;
  if (shouldRetry === "false") return false;
  if (status === undefined || code === "allowance_exhausted") return false;
  return status === 408 || status === 409 || status === 429 || status >= 500;
}

function retryDelayMs(headers: Headers, retry: number): number {
  const retryAfterMs = parseRetryAfterMs(headers.get("retry-after"));
  const useRetryAfter = retryAfterMs !== undefined && retryAfterMs >= 0 && retryAfterMs <= MAX_RETRY_AFTER_MS;
  return useRetryAfter ? retryAfterMs : backoffMs(retry);
}

function parseRetryAfterMs(value: string | null): number | undefined {
  if (value === null) return undefined;
  const seconds = Number(value);
  const ms = Number.isNaN(seconds) ? Date.parse(value) - Date.now() : seconds * 1000;
  return Number.isNaN(ms) ? undefined : ms;
}

function backoffMs(retry: number): number {
  const delay = Math.min(INITIAL_RETRY_DELAY_MS * 2 ** retry, MAX_RETRY_DELAY_MS);
  return delay * (1 - Math.random() * 0.25);
}

function sleep(ms: number, signal: AbortSignal | undefined): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        reject(new APIUserAbortError());
      },
      { once: true },
    );
  });
}
