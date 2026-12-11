import { ChatCompletionStream } from "../chat-completion-stream.js";
import type { Labd, RequestOptions } from "../client.js";
import type { Stream } from "../streaming.js";
import type {
  ChatCompletion,
  ChatCompletionChunk,
  ChatCompletionCreateParams,
  ChatCompletionCreateParamsNonStreaming,
  ChatCompletionCreateParamsStreaming,
  ChatCompletionStreamParams,
} from "../types.js";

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
    if (params.stream) return this.#client.postStream<ChatCompletionChunk>("/chat/completions", params, options);
    return this.#client.post<ChatCompletion>("/chat/completions", params, options);
  }

  stream(params: ChatCompletionStreamParams, options?: RequestOptions): ChatCompletionStream {
    return new ChatCompletionStream(
      (signal) => this.create({ ...params, stream: true }, { ...options, signal }),
      options?.signal,
    );
  }
}
