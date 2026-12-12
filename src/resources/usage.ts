import type { Labd, RequestOptions } from "../client.js";
import type { Credits, UsageActivity, UsageActivityParams } from "../types.js";

export class Usage {
  readonly #client: Labd;

  constructor(client: Labd) {
    this.#client = client;
  }

  async retrieve(options?: RequestOptions): Promise<Credits> {
    const { credits } = await this.#client.get<{ credits: Credits }>("/me", options);
    return credits;
  }

  activity(params: UsageActivityParams = {}, options?: RequestOptions): Promise<UsageActivity> {
    const query = params.offset === undefined ? "" : `?offset=${params.offset}`;
    return this.#client.get<UsageActivity>(`/usage/activity${query}`, options);
  }
}
