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
  | {
      type: "tool_calls.function.arguments.delta";
      index: number;
      name: string;
      arguments: string;
      arguments_delta: string;
    };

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

  async *textDeltas(): AsyncGenerator<string> {
    for await (const event of this) {
      if (event.type === "content.delta") yield event.delta;
    }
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
}

class CompletionSnapshot {
  #chunk: ChatCompletionChunk | undefined;
  #content: string | null = null;
  readonly #toolCalls: ChatCompletionMessageToolCall[] = [];
  #finishReason: FinishReason | null = null;
  #usage: CompletionUsage | undefined;
  #credits: Credits | undefined;

  add(chunk: ChatCompletionChunk): ChatCompletionStreamEvent[] {
    this.#chunk = chunk;
    this.#usage = chunk.usage ?? this.#usage;
    this.#credits = chunk.credits ?? this.#credits;
    const events: ChatCompletionStreamEvent[] = [{ type: "chunk", chunk }];
    const choice = chunk.choices[0];
    if (!choice) return events;
    this.#finishReason = choice.finish_reason ?? this.#finishReason;
    const { content, tool_calls: toolCalls = [] } = choice.delta;
    if (content) {
      this.#content = (this.#content ?? "") + content;
      events.push({ type: "content.delta", delta: content, snapshot: this.#content });
    }
    return events.concat(toolCalls.map((delta) => this.#addToolCall(delta)));
  }

  completion(): ChatCompletion {
    if (!this.#chunk || !this.#finishReason) throw new LabdError("The stream ended without a finish reason.");
    const { id, created, model } = this.#chunk;
    const message = { role: "assistant" as const, content: this.#content, refusal: null };
    return {
      id,
      object: "chat.completion",
      created,
      model,
      choices: [
        {
          index: 0,
          message: this.#toolCalls.length > 0 ? { ...message, tool_calls: this.#toolCalls } : message,
          logprobs: null,
          finish_reason: this.#finishReason,
        },
      ],
      usage: this.#usage,
      credits: this.#credits,
    };
  }

  #addToolCall(delta: ChatCompletionChunkToolCall): ChatCompletionStreamEvent {
    const call = (this.#toolCalls[delta.index] ??= { id: "", type: "function", function: { name: "", arguments: "" } });
    if (delta.id) call.id = delta.id;
    if (delta.function?.name) call.function.name = delta.function.name;
    const argumentsDelta = delta.function?.arguments ?? "";
    call.function.arguments += argumentsDelta;
    return {
      type: "tool_calls.function.arguments.delta",
      index: delta.index,
      name: call.function.name,
      arguments: call.function.arguments,
      arguments_delta: argumentsDelta,
    };
  }
}
