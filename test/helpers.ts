import { vi } from "vitest";
import { Labd, type ClientOptions, type Fetch } from "../src/index.js";

export const FAKE_API_KEY = "labd_fake_test_key";
export const BASE_URL = "https://labd.test/v1";

export function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
}

export function mockFetch(...replies: (Response | Error)[]) {
  const fetch = vi.fn<Fetch>();
  for (const reply of replies) {
    if (reply instanceof Error) fetch.mockRejectedValueOnce(reply);
    else fetch.mockResolvedValueOnce(reply);
  }
  return fetch;
}

export function hangingFetch() {
  return vi.fn<Fetch>(
    (_url, init) =>
      new Promise((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => {
          reject(new DOMException("The operation was aborted.", "AbortError"));
        });
      }),
  );
}

export function testClient(fetch: Fetch, options: ClientOptions = {}): Labd {
  return new Labd({ apiKey: FAKE_API_KEY, baseURL: BASE_URL, fetch, ...options });
}

export function requestOf(fetch: ReturnType<typeof mockFetch>, call = 0): { url: string; init: RequestInit } {
  const args = fetch.mock.calls[call];
  if (!args) throw new Error(`fetch was not called ${call + 1} times.`);
  return { url: args[0], init: args[1] };
}
