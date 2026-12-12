import { ChatCompletionStream } from "../chat-completion-stream.js";
import type { Labd, RequestOptions } from "../client.js";
import { runTools, type RunToolsOptions, type RunToolsParams } from "../run-tools.js";
import type { Stream } from "../streaming.js";
import type {
  ChatCompletion,
  ChatCompletionChunk,
  ChatCompletionCreateParams,
  ChatCompletionCreateParamsNonStreaming,
  ChatCompletionCreateParamsStreaming,
  ChatCompletionStreamParams,
  ChatModel,
} from "../types.js";

const DEFAULT_MODEL: ChatModel = "labd";

export class Chat {
  readonly completions: Completions;

  constructor(client: Labd) {
    this.completions = new Completions(client);
  }
}

export class Completions {
  readonly #client: Labd;

  constructor(client: Labd) {
    this.#client = client;
  }

  create(params: ChatCompletionCreateParamsNonStreaming, options?: RequestOptions): Promise<ChatCompletion>;
  create(params: ChatCompletionCreateParamsStreaming, options?: RequestOptions): Promise<Stream<ChatCompletionChunk>>;
  create(params: ChatCompletionCreateParams, options?: RequestOptions): Promise<ChatCompletion | Stream<ChatCompletionChunk>>;
  create(params: ChatCompletionCreateParams, options?: RequestOptions): Promise<ChatCompletion | Stream<ChatCompletionChunk>> {
    const body = { ...params, model: params.model ?? DEFAULT_MODEL };
    if (body.stream) return this.#client.postStream<ChatCompletionChunk>("/chat/completions", body, options);
    return this.#client.post<ChatCompletion>("/chat/completions", body, options);
  }

  stream(params: ChatCompletionStreamParams, options?: RequestOptions): ChatCompletionStream {
    return new ChatCompletionStream(
      (signal) => this.create({ ...params, stream: true }, { ...options, signal }),
      options?.signal,
    );
  }

  runTools(params: RunToolsParams, tools: RunToolsOptions, options?: RequestOptions): Promise<ChatCompletion> {
    return runTools((roundParams) => this.create(roundParams, options), params, tools);
  }
}
