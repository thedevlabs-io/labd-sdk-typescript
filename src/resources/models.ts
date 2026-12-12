import type { Labd, RequestOptions } from "../client.js";
import type { ModelList } from "../types.js";

export class Models {
  readonly #client: Labd;

  constructor(client: Labd) {
    this.#client = client;
  }

  list(options?: RequestOptions): Promise<ModelList> {
    return this.#client.get<ModelList>("/models", options);
  }
}
