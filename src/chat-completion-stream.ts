import { APIUserAbortError, LabdError } from "./errors.js";
import type { Stream } from "./streaming.js";
import type {
  ChatCompletion,
  ChatCompletionChunk,
  ChatCompletionChunkToolCall,
  ChatCompletionMessageToolCall,
  CompletionUsage,
  Credits,
  FinishReason,
} from "./types.js";

export type ChatCompletionStreamEvent =
  | { type: "chunk"; chunk: ChatCompletionChunk }
  | { type: "content.delta"; delta: string; snapshot: string }
  | { type: "content.done"; content: string }
  | {
      type: "tool_calls.function.arguments.delta";
      index: number;
      name: string;
      arguments: string;
      arguments_delta: string;
    }
  | { type: "tool_calls.function.arguments.done"; index: number; name: string; arguments: string };

export type OpenChunkStream = (signal: AbortSignal) => Promise<Stream<ChatCompletionChunk>>;

export class ChatCompletionStream implements AsyncIterable<ChatCompletionStreamEvent> {
  readonly controller = new AbortController();
  readonly #open: OpenChunkStream;
  readonly #snapshot = new CompletionSnapshot();
  #started = false;
  #finished = false;

  constructor(open: OpenChunkStream, signal?: AbortSignal) {
    this.#open = open;
    if (signal?.aborted) this.controller.abort();
    signal?.addEventListener("abort", () => this.controller.abort(), { once: true });
  }

  async *[Symbol.asyncIterator](): AsyncGenerator<ChatCompletionStreamEvent> {
    if (this.#started) throw new LabdError("This stream was already read. A stream can be read once.");
    this.#started = true;
    const chunks = await this.#open(this.controller.signal);
    for await (const chunk of chunks) yield* this.#snapshot.add(chunk);
    if (this.controller.signal.aborted) throw new APIUserAbortError();
    this.#finished = true;
  }

  get textStream(): AsyncGenerator<string> {
    return this.#textStream();
  }

  async finalChatCompletion(): Promise<ChatCompletion> {
    if (!this.#started) {
      const events = this[Symbol.asyncIterator]();
      while (!(await events.next()).done) {
        // Read every event. The snapshot collects them into the final completion.
      }
    }
    if (!this.#finished) throw new LabdError("The stream did not finish, so it has no final completion.");
    return this.#snapshot.completion();
  }

  abort(): void {
    this.controller.abort();
  }

  async *#textStream(): AsyncGenerator<string> {
    for await (const event of this) {
      if (event.type === "content.delta") yield event.delta;
    }
  }
}

type OpenToolCall = { index: number; call: ChatCompletionMessageToolCall };

class CompletionSnapshot {
  #chunk: ChatCompletionChunk | undefined;
  #content: string | null = null;
  #contentDone = false;
  readonly #toolCalls: ChatCompletionMessageToolCall[] = [];
  #openToolCall: OpenToolCall | undefined;
  #finishReason: FinishReason | null = null;
  #usage: CompletionUsage | undefined;
  #credits: Credits | undefined;

  add(chunk: ChatCompletionChunk): ChatCompletionStreamEvent[] {
    this.#chunk = chunk;
    this.#usage = chunk.usage ?? this.#usage;
    this.#credits = chunk.credits ?? this.#credits;
    const choice = chunk.choices[0];
    if (!choice) return [{ type: "chunk", chunk }];
    return [
      { type: "chunk", chunk },
      ...this.#addContent(choice.delta.content),
      ...(choice.delta.tool_calls ?? []).flatMap((delta) => this.#addToolCall(delta)),
      ...this.#finish(choice.finish_reason),
    ];
  }

  completion(): ChatCompletion {
    if (!this.#chunk || !this.#finishReason) throw new LabdError("The stream ended without a finish reason.");
    const { id, created, model } = this.#chunk;
    const message = { role: "assistant" as const, content: this.#content };
    return {
      id,
      object: "chat.completion",
      created,
      model,
      choices: [
        {
          index: 0,
          message: this.#toolCalls.length > 0 ? { ...message, tool_calls: this.#toolCalls } : message,
          finish_reason: this.#finishReason,
        },
      ],
      usage: this.#usage,
      credits: this.#credits,
    };
  }

  #addContent(content: string | null | undefined): ChatCompletionStreamEvent[] {
    if (!content) return [];
    this.#content = (this.#content ?? "") + content;
    return [{ type: "content.delta", delta: content, snapshot: this.#content }];
  }

  #addToolCall(delta: ChatCompletionChunkToolCall): ChatCompletionStreamEvent[] {
    const { index } = delta;
    const previous = this.#openToolCall;
    const events = previous?.index === index ? [] : [...this.#endContent(), ...(previous ? [toolCallDone(previous)] : [])];
    const call = (this.#toolCalls[index] ??= { id: "", type: "function", function: { name: "", arguments: "" } });
    this.#openToolCall = { index, call };
    if (delta.id) call.id = delta.id;
    if (delta.function?.name) call.function.name = delta.function.name;
    const argumentsDelta = delta.function?.arguments ?? "";
    call.function.arguments += argumentsDelta;
    const { name, arguments: args } = call.function;
    return [...events, { type: "tool_calls.function.arguments.delta", index, name, arguments: args, arguments_delta: argumentsDelta }];
  }

  #finish(finishReason: FinishReason | null): ChatCompletionStreamEvent[] {
    if (!finishReason) return [];
    this.#finishReason = finishReason;
    const events = this.#endContent();
    if (this.#openToolCall) events.push(toolCallDone(this.#openToolCall));
    this.#openToolCall = undefined;
    return events;
  }

  // The OpenAI SDK ends the content once, when the first tool call starts or when the choice finishes.
  #endContent(): ChatCompletionStreamEvent[] {
    if (this.#content === null || this.#contentDone) return [];
    this.#contentDone = true;
    return [{ type: "content.done", content: this.#content }];
  }
}

function toolCallDone({ index, call }: OpenToolCall): ChatCompletionStreamEvent {
  return { type: "tool_calls.function.arguments.done", index, name: call.function.name, arguments: call.function.arguments };
}
