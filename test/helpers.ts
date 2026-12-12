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

export function sseText(items: unknown[]): string {
  return [...items.map((item) => JSON.stringify(item)), "[DONE]"].map((data) => `data: ${data}\n\n`).join("");
}

export type SSEEnd = "close" | "stay open" | Error;

export function sseFetch(parts: string[], end: SSEEnd = "close") {
  return vi.fn<Fetch>((_url, init) => {
    const encoder = new TextEncoder();
    const queue = [...parts];
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        init.signal?.addEventListener("abort", () => {
          controller.error(new DOMException("The operation was aborted.", "AbortError"));
        });
      },
      pull(controller) {
        const part = queue.shift();
        if (part !== undefined) controller.enqueue(encoder.encode(part));
        else if (end === "close") controller.close();
        else if (end instanceof Error) controller.error(end);
      },
    });
    return Promise.resolve(new Response(body, { headers: { "content-type": "text/event-stream" } }));
  });
}

export function chunk(delta: object, finishReason: string | null = null, extra: object = {}) {
  return {
    id: "chatcmpl_1",
    object: "chat.completion.chunk",
    created: 1765400000,
    model: "labd",
    choices: [{ index: 0, delta, finish_reason: finishReason }],
    ...extra,
  };
}

export const CREDITS = {
  percentLeft: 80,
  monthPercentLeft: 75,
  topUpBars: [],
  resetsAt: "2027-01-01T00:00:00.000Z",
  topUpUrl: "https://thedevlabs.io/developer/billing",
};
