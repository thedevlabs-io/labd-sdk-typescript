import { readFile } from "node:fs/promises";
import { describe, expect, it, vi } from "vitest";
import { InternalServerError, NotFoundError, type ChatCompletionStreamEvent, type Fetch } from "../src/index.js";
import { testClient } from "./helpers.js";

// The fixtures copy the responses that labd-agent's test/openai.test.ts asserts (labd-agent PRs 22 to 26).
// Values that those tests match loosely, such as ids, times and most credit fields, are filled in.
const FIXTURES = new URL("fixtures/labd-agent/", import.meta.url);
const REQUEST_ID = "5f0e7a2c-1b3d-4e6f-8a9b-0c1d2e3f4a5b";
const MESSAGES = [{ role: "user" as const, content: "Why?" }];
const TOOL_CALL = { id: "call-1", type: "function", function: { name: "read_file", arguments: '{"path":"a.ts"}' } };

async function reply(name: string, status = 200): Promise<Response> {
  const contentType = name.endsWith(".sse") ? "text/event-stream" : "application/json";
  const body = await readFile(new URL(name, FIXTURES), "utf8");
  return new Response(body, { status, headers: { "content-type": contentType, "x-request-id": REQUEST_ID } });
}

async function labdAgent(...names: string[]) {
  const replies = await Promise.all(names.map((name) => reply(name, name.startsWith("error-") ? 404 : 200)));
  const fetch = vi.fn<Fetch>();
  for (const response of replies) fetch.mockResolvedValueOnce(response);
  return testClient(fetch, { maxRetries: 0 });
}

describe("the client against labd-agent's responses", () => {
  it("reads a completion with usage and credits", async () => {
    const client = await labdAgent("completion.json");
    const completion = await client.chat.completions.create({ messages: MESSAGES });
    expect(completion.choices[0]?.message.content).toBe("Hi");
    expect(completion.usage?.total_tokens).toBe(1500);
    expect(completion.credits?.percentLeft).toBe(86);
  });

  it("reads a completion without credits", async () => {
    const client = await labdAgent("completion-without-credits.json");
    const completion = await client.chat.completions.create({ messages: MESSAGES });
    expect(completion.choices[0]?.message.content).toBe("Hi");
    expect(completion.credits).toBeUndefined();
  });

  it("builds the final completion of a stream with usage and credits", async () => {
    const client = await labdAgent("stream-with-usage.sse");
    const stream = client.chat.completions.stream({ messages: MESSAGES, stream_options: { include_usage: true } });
    const final = await stream.finalChatCompletion();
    expect(final.choices[0]).toEqual({ index: 0, message: { role: "assistant", content: "Hi" }, finish_reason: "stop" });
    expect(final.usage?.total_tokens).toBe(1500);
    expect(final.credits?.percentLeft).toBe(86);
  });

  it("reads a tool call that arrives whole in one chunk, past a ping comment", async () => {
    const client = await labdAgent("stream-tool-call.sse");
    const stream = client.chat.completions.stream({ messages: MESSAGES });
    const events: ChatCompletionStreamEvent[] = [];
    for await (const event of stream) events.push(event);
    const final = await stream.finalChatCompletion();
    expect(events).toContainEqual({ type: "tool_calls.function.arguments.done", index: 0, name: "read_file", arguments: '{"path":"a.ts"}' });
    expect(final.choices[0]).toMatchObject({ message: { content: "Reading.", tool_calls: [TOOL_CALL] }, finish_reason: "tool_calls" });
    expect(final.credits?.percentLeft).toBe(86);
  });

  it("runs a tool and returns the answer", async () => {
    const client = await labdAgent("tool-call-completion.json", "completion.json");
    const handler = vi.fn(({ path }: { path: string }) => `contents of ${path}`);
    const tool = { type: "function" as const, function: { name: "read_file", parameters: { type: "object" } }, handler };
    const completion = await client.chat.completions.runTools({ messages: MESSAGES }, { tools: [tool] });
    expect(handler).toHaveBeenCalledWith({ path: "a.ts" });
    expect(completion.choices[0]?.message.content).toBe("Hi");
  });

  it("raises the error body as NotFoundError with the request id", async () => {
    const client = await labdAgent("error-model-not-found.json");
    const error = await client.chat.completions.create({ messages: MESSAGES }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(NotFoundError);
    expect(error).toMatchObject({ status: 404, code: "model_not_found", type: "not_found_error", requestId: REQUEST_ID });
  });

  it("raises a failure after the stream started as InternalServerError", async () => {
    const client = await labdAgent("stream-error.sse");
    const stream = await client.chat.completions.create({ messages: MESSAGES, stream: true });
    const chunks: unknown[] = [];
    const reading = (async () => {
      for await (const chunk of stream) chunks.push(chunk);
    })();
    await expect(reading).rejects.toBeInstanceOf(InternalServerError);
    await expect(reading).rejects.toMatchObject({ code: "upstream", message: "labd is busy right now. Try again in a minute." });
    expect(chunks).toHaveLength(1);
  });
});
