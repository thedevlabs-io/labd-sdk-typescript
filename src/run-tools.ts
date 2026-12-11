import { LabdError } from "./errors.js";
import type {
  ChatCompletion,
  ChatCompletionCreateParamsNonStreaming,
  ChatCompletionMessageToolCall,
  ChatCompletionTool,
  ChatCompletionToolMessageParam,
} from "./types.js";

export type RunnableTool = ChatCompletionTool & {
  // Method syntax lets a handler declare its own argument type. The SDK does not check the arguments against it.
  handler(args: unknown): unknown;
};

export type RunToolsOptions = { tools: RunnableTool[]; maxRounds?: number };

export type RunToolsParams = Omit<ChatCompletionCreateParamsNonStreaming, "tools">;

type CreateCompletion = (params: ChatCompletionCreateParamsNonStreaming) => Promise<ChatCompletion>;

const DEFAULT_MAX_ROUNDS = 10;

export async function runTools(create: CreateCompletion, params: RunToolsParams, options: RunToolsOptions): Promise<ChatCompletion> {
  const { tools, maxRounds = DEFAULT_MAX_ROUNDS } = options;
  const messages = [...params.messages];
  const definitions = tools.map((tool) => ({ type: tool.type, function: tool.function }));
  for (let round = 1; round <= maxRounds; round++) {
    const completion = await create({ ...params, messages, tools: definitions });
    const message = completion.choices[0]?.message;
    if (!message?.tool_calls?.length) return completion;
    messages.push({ role: "assistant", content: message.content, tool_calls: message.tool_calls });
    for (const call of message.tool_calls) messages.push(await callTool(tools, call));
  }
  throw new LabdError(`The model still called tools after ${maxRounds} rounds. Raise maxRounds or check the tool results.`);
}

async function callTool(tools: RunnableTool[], call: ChatCompletionMessageToolCall): Promise<ChatCompletionToolMessageParam> {
  const { name } = call.function;
  const tool = tools.find((candidate) => candidate.function.name === name);
  const names = tools.map((candidate) => candidate.function.name).join(", ");
  const content = tool ? await runHandler(tool, call.function.arguments) : `There is no tool "${name}". The tools are: ${names}.`;
  return { role: "tool", tool_call_id: call.id, content };
}

async function runHandler(tool: RunnableTool, rawArguments: string): Promise<string> {
  let args: unknown;
  try {
    args = JSON.parse(rawArguments);
  } catch {
    return `The arguments for "${tool.function.name}" are not valid JSON. Send them as a JSON object.`;
  }
  const result = await tool.handler(args);
  if (typeof result === "string") return result;
  return result === undefined ? "" : JSON.stringify(result);
}
