import { afterEach, describe, expect, it, vi } from "vitest";
import {
  APIConnectionError,
  APIError,
  APITimeoutError,
  APIUserAbortError,
  AuthenticationError,
  BadRequestError,
  InternalServerError,
  Labd,
  LabdError,
  NotFoundError,
  PermissionDeniedError,
  RateLimitError,
} from "../src/index.js";
import { BASE_URL, FAKE_API_KEY, hangingFetch, jsonResponse, mockFetch, requestOf, testClient } from "./helpers.js";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("requests", () => {
  it("sends the API key and the JSON body to the base URL and parses the reply", async () => {
    const fetch = mockFetch(jsonResponse({ ok: true }));
    const result = await testClient(fetch).post("/things", { name: "a" });
    const { url, init } = requestOf(fetch);
    expect(result).toEqual({ ok: true });
    expect(url).toBe(`${BASE_URL}/things`);
    expect(init.method).toBe("POST");
    expect(init.headers).toEqual({ Authorization: `Bearer ${FAKE_API_KEY}`, "Content-Type": "application/json" });
    expect(init.body).toBe('{"name":"a"}');
  });

  it("reads the API key and the base URL from the environment", async () => {
    vi.stubEnv("LABD_API_KEY", "labd_fake_env_key");
    vi.stubEnv("LABD_BASE_URL", "https://staging.labd.test/v1/");
    const fetch = mockFetch(jsonResponse({}));
    await new Labd({ fetch }).get("/models");
    const { url, init } = requestOf(fetch);
    expect(url).toBe("https://staging.labd.test/v1/models");
    expect(init.headers).toEqual({ Authorization: "Bearer labd_fake_env_key" });
  });

  it("refuses to start without an API key", () => {
    vi.stubEnv("LABD_API_KEY", "");
    expect(() => new Labd()).toThrow(LabdError);
  });
});

describe("errors", () => {
  it.each([
    [400, BadRequestError],
    [401, AuthenticationError],
    [403, PermissionDeniedError],
    [404, NotFoundError],
    [413, APIError],
    [429, RateLimitError],
    [500, InternalServerError],
    [503, InternalServerError],
  ])("maps status %i to its error class with the request id and the error fields", async (status, ErrorClass) => {
    const body = { error: { message: "Nope.", type: "some_error", code: "some_code", param: "model" } };
    const fetch = mockFetch(jsonResponse(body, status, { "x-request-id": "req_123" }));
    const error = await testClient(fetch, { maxRetries: 0 }).get("/x").catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ErrorClass);
    expect(error).toMatchObject({
      message: `${status} Nope.`,
      status,
      requestId: "req_123",
      body,
      code: "some_code",
      type: "some_error",
      param: "model",
    });
  });

  it("reads the message from a labd error body", async () => {
    const fetch = mockFetch(jsonResponse({ code: "unauthorized", message: "Sign in again." }, 401));
    await expect(testClient(fetch).get("/me")).rejects.toMatchObject({ message: "401 Sign in again.", code: "unauthorized" });
  });
});

describe("retries", () => {
  it("waits for the server's 60 second Retry-After and then retries", async () => {
    vi.useFakeTimers();
    const fetch = mockFetch(jsonResponse({}, 503, { "retry-after": "60" }), jsonResponse({ ok: true }));
    const result = testClient(fetch).get("/x");
    await vi.advanceTimersByTimeAsync(59_999);
    expect(fetch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    await expect(result).resolves.toEqual({ ok: true });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("retries a connection error with backoff", async () => {
    vi.useFakeTimers();
    const fetch = mockFetch(new TypeError("fetch failed"), jsonResponse({ ok: true }));
    const result = testClient(fetch).get("/x");
    await vi.advanceTimersByTimeAsync(500);
    await expect(result).resolves.toEqual({ ok: true });
  });

  it("gives up after maxRetries", async () => {
    vi.useFakeTimers();
    const fetch = mockFetch(new TypeError("down"), new TypeError("down"), new TypeError("down"));
    const result = expect(testClient(fetch).get("/x")).rejects.toBeInstanceOf(APIConnectionError);
    await vi.advanceTimersByTimeAsync(10_000);
    await result;
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("does not retry a 503 with x-should-retry: false, so a charged call is not charged again", async () => {
    const fetch = mockFetch(jsonResponse({ error: { message: "Busy." } }, 503, { "x-should-retry": "false", "retry-after": "60" }));
    await expect(testClient(fetch).get("/x")).rejects.toBeInstanceOf(InternalServerError);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("retries a 400 with x-should-retry: true", async () => {
    vi.useFakeTimers();
    const fetch = mockFetch(jsonResponse({ error: { message: "Bad." } }, 400, { "x-should-retry": "true" }), jsonResponse({ ok: true }));
    const result = testClient(fetch).get("/x");
    await vi.advanceTimersByTimeAsync(500);
    await expect(result).resolves.toEqual({ ok: true });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("does not retry a 400", async () => {
    const fetch = mockFetch(jsonResponse({ error: { message: "Bad." } }, 400));
    await expect(testClient(fetch).get("/x")).rejects.toBeInstanceOf(BadRequestError);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("does not retry when the monthly allowance is used up", async () => {
    const body = { error: { message: "The monthly allowance is used up.", code: "allowance_exhausted" } };
    const fetch = mockFetch(jsonResponse(body, 429, { "retry-after": "3600" }));
    await expect(testClient(fetch).get("/x")).rejects.toMatchObject({ code: "allowance_exhausted" });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("uses the backoff when Retry-After is longer than a minute", async () => {
    vi.useFakeTimers();
    const fetch = mockFetch(jsonResponse({}, 503, { "retry-after": "3600" }), jsonResponse({ ok: true }));
    const result = testClient(fetch).get("/x");
    await vi.advanceTimersByTimeAsync(500);
    await expect(result).resolves.toEqual({ ok: true });
  });
});

describe("timeouts and cancellation", () => {
  it("throws APITimeoutError when the server does not answer in time", async () => {
    vi.useFakeTimers();
    const fetch = hangingFetch();
    const result = expect(testClient(fetch, { timeout: 1000, maxRetries: 0 }).get("/x")).rejects.toBeInstanceOf(APITimeoutError);
    await vi.advanceTimersByTimeAsync(1000);
    await result;
  });

  it("throws APIUserAbortError when the caller aborts, without a retry", async () => {
    const fetch = hangingFetch();
    const controller = new AbortController();
    const result = testClient(fetch).get("/x", { signal: controller.signal });
    controller.abort();
    await expect(result).rejects.toBeInstanceOf(APIUserAbortError);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
