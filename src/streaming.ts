import type { HttpResponse } from "./core.js";
import { APIConnectionError, LabdError, makeAPIError } from "./errors.js";
import { isRecord, parseJson } from "./json.js";
import { readSSEData } from "./sse.js";

export class Stream<Item> implements AsyncIterable<Item> {
  readonly controller: AbortController;
  readonly #response: Response;
  #consumed = false;

  constructor({ response, controller }: HttpResponse) {
    this.#response = response;
    this.controller = controller;
  }

  async *[Symbol.asyncIterator](): AsyncGenerator<Item> {
    if (this.#consumed) throw new LabdError("This stream was already read. A stream can be read once.");
    this.#consumed = true;
    yield* readItems<Item>(this.#response, this.controller);
  }
}

async function* readItems<Item>(response: Response, controller: AbortController): AsyncGenerator<Item> {
  if (!response.body) throw new LabdError("The streaming response has no body.");
  let done = false;
  try {
    for await (const data of readSSEData(response.body)) {
      if (done) continue;
      if (data === "[DONE]") {
        done = true;
        continue;
      }
      const item = parseJson<Item>(data);
      throwIfErrorEvent(item, response.headers);
      yield item;
    }
    if (!done) throw new APIConnectionError(undefined, "The stream ended before [DONE], so the answer is incomplete.");
  } catch (error) {
    if (controller.signal.aborted) return;
    throw error instanceof LabdError ? error : new APIConnectionError(error);
  } finally {
    if (!done) controller.abort();
  }
}

function throwIfErrorEvent(item: unknown, headers: Headers): void {
  if (isRecord(item) && "error" in item) throw makeAPIError(undefined, item, headers);
}
