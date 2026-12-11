import { describe, expect, it, vi } from "vitest";
import { type ChatCompletionMessageToolCall, type RunnableTool } from "../src/index.js";
import { jsonResponse, mockFetch, requestOf, testClient } from "./helpers.js";

function completion(message: { content: string | null; tool_calls?: ChatCompletionMessageToolCall[] }) {
  return {
    id: "chatcmpl_1",
    object: "chat.completion",
    created: 1765400000,
    model: "labd",
    choices: [{ index: 0, message: { role: "assistant", ...message }, finish_reason: message.tool_calls ? "tool_calls" : "stop" }],
  };
}

function toolCall(id: string, name: string, args: string): ChatCompletionMessageToolCall {
  return { id, type: "function", function: { name, arguments: args } };
}

function weatherTool(handler: RunnableTool["handler"]): RunnableTool {
  return {
    type: "function",
    function: { name: "weather", parameters: { type: "object", properties: { city: { type: "string" } } } },
    handler,
  };
}

const PARAMS = { model: "labd" as const, messages: [{ role: "user" as const, content: "Weather in Pune?" }] };

function sentBody(fetch: ReturnType<typeof mockFetch>, call: number): unknown {
  const { body } = requestOf(fetch, call).init;
  if (typeof body !== "string") throw new Error("The request body is not a string.");
  return JSON.parse(body);
}

describe("chat.completions.runTools", () => {
  it("runs the handler, sends the tool result back and returns the final completion", async () => {
    const call = toolCall("call_1", "weather", '{"city":"Pune"}');
    const final = completion({ content: "It is 31 °C in Pune." });
    const fetch = mockFetch(jsonResponse(completion({ content: null, tool_calls: [call] })), jsonResponse(final));
    const handler = vi.fn(({ city }: { city: string }) => ({ city, celsius: 31 }));

    const result = await testClient(fetch).chat.completions.runTools(PARAMS, { tools: [weatherTool(handler)] });

    expect(result).toEqual(final);
    expect(handler).toHaveBeenCalledWith({ city: "Pune" });
    expect(sentBody(fetch, 1)).toEqual({
      ...PARAMS,
      messages: [
        ...PARAMS.messages,
        { role: "assistant", content: null, tool_calls: [call] },
        { role: "tool", tool_call_id: "call_1", content: '{"city":"Pune","celsius":31}' },
      ],
      tools: [{ type: "function", function: weatherTool(handler).function }],
    });
  });

  it("tells the model about arguments that are not JSON and about unknown tools", async () => {
    const calls = [toolCall("call_1", "weather", "{city"), toolCall("call_2", "stocks", "{}")];
    const fetch = mockFetch(jsonResponse(completion({ content: null, tool_calls: calls })), jsonResponse(completion({ content: "Sorry." })));
    const handler = vi.fn();

    await testClient(fetch).chat.completions.runTools(PARAMS, { tools: [weatherTool(handler)] });

    expect(handler).not.toHaveBeenCalled();
    expect(sentBody(fetch, 1)).toMatchObject({
      messages: [
        PARAMS.messages[0],
        { role: "assistant" },
        { role: "tool", tool_call_id: "call_1", content: 'The arguments for "weather" are not valid JSON. Send them as a JSON object.' },
        { role: "tool", tool_call_id: "call_2", content: 'There is no tool "stocks". The tools are: weather.' },
      ],
    });
  });

  it("returns the last completion after maxRounds without running its tools", async () => {
    const last = completion({ content: null, tool_calls: [toolCall("call_2", "weather", "{}")] });
    const fetch = mockFetch(jsonResponse(completion({ content: null, tool_calls: [toolCall("call_1", "weather", "{}")] })), jsonResponse(last));
    const handler = vi.fn(() => "sunny");

    const result = await testClient(fetch).chat.completions.runTools(PARAMS, { tools: [weatherTool(handler)], maxRounds: 2 });

    expect(result).toEqual(last);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(handler).toHaveBeenCalledTimes(1);
  });
});
