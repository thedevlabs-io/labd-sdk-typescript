import { describe, expect, it } from "vitest";
import { APIConnectionError, APIUserAbortError, InternalServerError, type ChatCompletionChunk, type ChatCompletionStreamEvent, type ChatCompletionTool, type ResponseFormat } from "../src/index.js";
import { CREDITS, chunk, jsonResponse, mockFetch, requestOf, sseFetch, sseText, testClient } from "./helpers.js";

const MESSAGES = [{ role: "user" as const, content: "Hi" }];

const COMPLETION = {
  id: "chatcmpl_1",
  object: "chat.completion",
  created: 1765400000,
  model: "labd",
  choices: [{ index: 0, message: { role: "assistant", content: "Hello.", refusal: null }, logprobs: null, finish_reason: "stop" }],
  usage: { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 },
  credits: CREDITS,
};

const TEXT_CHUNKS = [
  chunk({ role: "assistant", content: "Hel" }),
  chunk({ content: "lo." }),
  chunk({}, "stop"),
  { ...chunk({}), choices: [], usage: { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 }, credits: CREDITS },
];

async function collect<Item>(items: AsyncIterable<Item>): Promise<Item[]> {
  const collected: Item[] = [];
  for await (const item of items) collected.push(item);
  return collected;
}

describe("chat.completions.create", () => {
  it("posts the params and returns the completion", async () => {
    const fetch = mockFetch(jsonResponse(COMPLETION));
    const completion = await testClient(fetch).chat.completions.create({ model: "labd", messages: MESSAGES, effort: "high" });
    const { url, init } = requestOf(fetch);
    expect(completion).toEqual(COMPLETION);
    expect(url).toBe("https://labd.test/v1/chat/completions");
    expect(init.body).toBe(JSON.stringify({ model: "labd", messages: MESSAGES, effort: "high" }));
  });

  it("sends the OpenAI fields that labd ignores, so OpenAI SDK code compiles unchanged", async () => {
    const fetch = mockFetch(jsonResponse(COMPLETION));
    const ignored = { temperature: 0.2, top_p: 1, presence_penalty: 0, frequency_penalty: 0, seed: 1, user: "u-1" };
    const tools: ChatCompletionTool[] = [{ type: "function", function: { name: "weather", strict: true } }];
    await testClient(fetch).chat.completions.create({ model: "labd", messages: MESSAGES, tools, ...ignored });
    expect(requestOf(fetch).init.body).toBe(JSON.stringify({ model: "labd", messages: MESSAGES, tools, ...ignored }));
  });

  it("takes a json_schema format only with its schema, as labd does", () => {
    const formats: ResponseFormat[] = [
      { type: "json_schema", json_schema: { name: "answer", schema: { type: "object" } } },
      // @ts-expect-error: labd answers 400 to a json_schema without a schema.
      { type: "json_schema", json_schema: { name: "answer" } },
    ];
    expect(formats).toHaveLength(2);
  });

  it("streams chunks when the SSE events arrive split across network reads", async () => {
    const text = sseText(TEXT_CHUNKS);
    const parts = text.match(/[\s\S]{1,7}/g) ?? [];
    const client = testClient(sseFetch(parts));
    const stream = await client.chat.completions.create({ model: "labd", messages: MESSAGES, stream: true });
    expect(await collect(stream)).toEqual(TEXT_CHUNKS);
  });

  it("throws the error event inside the stream as the class of its error type", async () => {
    const error = { error: { message: "labd is busy right now.", type: "api_error", code: "upstream", param: null } };
    const parts = [sseText([chunk({ content: "Hel" })]).replace("data: [DONE]\n\n", ""), `data: ${JSON.stringify(error)}\n\n`];
    const stream = await testClient(sseFetch(parts)).chat.completions.create({ model: "labd", messages: MESSAGES, stream: true });
    const thrown = await collect(stream).catch((caught: unknown) => caught);
    expect(thrown).toBeInstanceOf(InternalServerError);
    expect(thrown).toMatchObject({ message: "labd is busy right now.", status: undefined, code: "upstream" });
  });

  it("throws APIConnectionError when the stream closes with no [DONE] and no error event", async () => {
    const parts = [sseText([chunk({ content: "Hel" })]).replace("data: [DONE]\n\n", "")];
    const stream = await testClient(sseFetch(parts)).chat.completions.create({ model: "labd", messages: MESSAGES, stream: true });
    const received: ChatCompletionChunk[] = [];
    const reading = (async () => {
      for await (const item of stream) received.push(item);
    })();
    await expect(reading).rejects.toBeInstanceOf(APIConnectionError);
    expect(received).toHaveLength(1);
  });

  it("ends the iteration when the caller aborts mid-stream", async () => {
    const fetch = sseFetch([sseText([chunk({ content: "Hel" })]).replace("data: [DONE]\n\n", "")], "stay open");
    const stream = await testClient(fetch).chat.completions.create({ model: "labd", messages: MESSAGES, stream: true });
    const received: ChatCompletionChunk[] = [];
    for await (const item of stream) {
      received.push(item);
      stream.controller.abort();
    }
    expect(received).toHaveLength(1);
  });

  it("raises a network drop after the stream started as APIConnectionError, without a retry", async () => {
    const fetch = sseFetch([sseText([chunk({ content: "Hel" })]).replace("data: [DONE]\n\n", "")], new TypeError("terminated"));
    const stream = await testClient(fetch).chat.completions.create({ model: "labd", messages: MESSAGES, stream: true });
    const error = await collect(stream).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(APIConnectionError);
    expect(error).toMatchObject({ cause: new TypeError("terminated") });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

describe("chat.completions.stream", () => {
  it("yields events and builds the final completion with tool calls, usage and credits", async () => {
    const chunks = [
      chunk({ role: "assistant", content: "Let me check." }),
      chunk({ tool_calls: [{ index: 0, id: "call_1", type: "function", function: { name: "weather", arguments: '{"ci' } }] }),
      chunk({ tool_calls: [{ index: 0, function: { arguments: 'ty":"Pune"}' } }] }),
      chunk({}, "tool_calls"),
      { ...chunk({}), choices: [], usage: COMPLETION.usage, credits: CREDITS },
    ];
    const stream = testClient(sseFetch([sseText(chunks)])).chat.completions.stream({ model: "labd", messages: MESSAGES });
    const events = await collect(stream);
    const final = await stream.finalChatCompletion();
    expect(events.filter((event) => event.type !== "chunk")).toEqual<ChatCompletionStreamEvent[]>([
      { type: "content.delta", delta: "Let me check.", snapshot: "Let me check." },
      { type: "content.done", content: "Let me check." },
      { type: "tool_calls.function.arguments.delta", index: 0, name: "weather", arguments: '{"ci', arguments_delta: '{"ci' },
      { type: "tool_calls.function.arguments.delta", index: 0, name: "weather", arguments: '{"city":"Pune"}', arguments_delta: 'ty":"Pune"}' },
      { type: "tool_calls.function.arguments.done", index: 0, name: "weather", arguments: '{"city":"Pune"}' },
    ]);
    expect(final.choices[0]).toEqual({
      index: 0,
      message: {
        role: "assistant",
        content: "Let me check.",
        tool_calls: [{ id: "call_1", type: "function", function: { name: "weather", arguments: '{"city":"Pune"}' } }],
      },
      finish_reason: "tool_calls",
    });
    expect(final).toMatchObject({ id: "chatcmpl_1", object: "chat.completion", usage: COMPLETION.usage, credits: CREDITS });
  });

  it("iterates the text and sends stream: true with the default model", async () => {
    const fetch = sseFetch([sseText(TEXT_CHUNKS)]);
    const stream = testClient(fetch).chat.completions.stream({ messages: MESSAGES });
    expect(await collect(stream.textStream)).toEqual(["Hel", "lo."]);
    expect(requestOf(fetch).init.body).toBe(JSON.stringify({ messages: MESSAGES, stream: true, model: "labd" }));
  });

  it("returns the final completion without an explicit iteration", async () => {
    const stream = testClient(sseFetch([sseText(TEXT_CHUNKS)])).chat.completions.stream({ model: "labd", messages: MESSAGES });
    const final = await stream.finalChatCompletion();
    expect(final.choices[0]?.message).toEqual({ role: "assistant", content: "Hello." });
  });

  it("throws APIUserAbortError when the caller's signal aborts mid-stream", async () => {
    const fetch = sseFetch([sseText([chunk({ content: "Hel" })]).replace("data: [DONE]\n\n", "")], "stay open");
    const controller = new AbortController();
    const stream = testClient(fetch).chat.completions.stream({ model: "labd", messages: MESSAGES }, { signal: controller.signal });
    const deltas: string[] = [];
    const reading = (async () => {
      for await (const delta of stream.textStream) {
        deltas.push(delta);
        controller.abort();
      }
    })();
    await expect(reading).rejects.toBeInstanceOf(APIUserAbortError);
    expect(deltas).toEqual(["Hel"]);
  });
});
