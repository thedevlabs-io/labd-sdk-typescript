import { readText, send, type Fetch, type HttpResponse } from "./core.js";
import { LabdError } from "./errors.js";
import { parseJson } from "./json.js";
import { Chat } from "./resources/chat.js";
import { Models } from "./resources/models.js";
import { Usage } from "./resources/usage.js";
import { Stream } from "./streaming.js";

export type ClientOptions = {
  apiKey?: string | undefined;
  baseURL?: string | undefined;
  timeout?: number | undefined;
  maxRetries?: number | undefined;
  fetch?: Fetch | undefined;
};

export type RequestOptions = {
  signal?: AbortSignal | undefined;
  timeout?: number | undefined;
  maxRetries?: number | undefined;
};

const DEFAULT_BASE_URL = "https://agent.thedevlabs.io/v1";
const DEFAULT_TIMEOUT_MS = 10 * 60 * 1000;
const DEFAULT_MAX_RETRIES = 2;

declare const process: { env: Record<string, string | undefined> } | undefined;

export class Labd {
  readonly baseURL: string;
  readonly timeout: number;
  readonly maxRetries: number;
  readonly #apiKey: string;
  readonly #fetch: Fetch;
  readonly chat = new Chat(this);
  readonly models = new Models(this);
  readonly usage = new Usage(this);

  constructor(options: ClientOptions = {}) {
    const apiKey = options.apiKey ?? readEnv("LABD_API_KEY");
    if (apiKey === undefined || apiKey === "") {
      throw new LabdError("Missing labd API key. Pass `apiKey` to `new Labd()` or set the LABD_API_KEY environment variable.");
    }
    this.#apiKey = apiKey;
    this.baseURL = (options.baseURL ?? readEnv("LABD_BASE_URL") ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
    this.timeout = options.timeout ?? DEFAULT_TIMEOUT_MS;
    this.maxRetries = options.maxRetries ?? DEFAULT_MAX_RETRIES;
    this.#fetch = options.fetch ?? ((url, init) => fetch(url, init));
  }

  async get<T>(path: string, options?: RequestOptions): Promise<T> {
    return parseJson<T>(await readText(await this.send("GET", path, undefined, options)));
  }

  async post<T>(path: string, body: unknown, options?: RequestOptions): Promise<T> {
    return parseJson<T>(await readText(await this.send("POST", path, body, options)));
  }

  async postStream<Item>(path: string, body: unknown, options?: RequestOptions): Promise<Stream<Item>> {
    return new Stream<Item>(await this.send("POST", path, body, options));
  }

  protected send(method: "GET" | "POST", path: string, body: unknown, options: RequestOptions = {}): Promise<HttpResponse> {
    const headers: Record<string, string> = { Authorization: `Bearer ${this.#apiKey}` };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    const init: RequestInit = { method, headers, body: body === undefined ? null : JSON.stringify(body) };
    return send(
      { url: this.baseURL + path, init },
      {
        fetch: this.#fetch,
        timeout: options.timeout ?? this.timeout,
        maxRetries: options.maxRetries ?? this.maxRetries,
        signal: options.signal,
      },
    );
  }
}

function readEnv(name: string): string | undefined {
  if (typeof process === "undefined") return undefined;
  const value = process.env[name]?.trim();
  return value === "" ? undefined : value;
}
