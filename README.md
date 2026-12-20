# labd-sdk-typescript

The labd SDK for TypeScript and JavaScript. It calls labd's OpenAI-compatible API at
`https://agent.thedevlabs.io/v1` with a labd API key, and every call is charged to the key owner's monthly
allowance.

It is published to npm as `@thedevlabs-io/labd-sdk`. It has no runtime dependencies and
uses `fetch`, so it runs in Node 18 or later, browsers, Cloudflare Workers, Deno and Bun. The package has ESM
and CommonJS builds with type declarations. The documentation is at <https://docs.thedevlabs.io>.

The names follow the OpenAI Node SDK: `client.chat.completions.create`, the same error classes and the same
retry rules. The one model is `labd`. labd staff choose the model behind it.

## Install

```sh
npm install @thedevlabs-io/labd-sdk
```

## Quick start

Sign in to labd and create an API key at <https://learn.thedevlabs.io/developer>. Keep it in the `LABD_API_KEY`
environment variable. Never put the key in code.

```ts
import { Labd } from "@thedevlabs-io/labd-sdk";

const client = new Labd();

const completion = await client.chat.completions.create({
  messages: [{ role: "user", content: "Explain a JavaScript closure in two sentences." }],
});

console.log(completion.choices[0]?.message.content);
console.log(completion.usage, completion.credits);
```

`new Labd()` reads `LABD_API_KEY` and `LABD_BASE_URL`. You can also pass the options:

| Option | Default | Meaning |
| --- | --- | --- |
| `apiKey` | `LABD_API_KEY` | The labd API key. The client throws `LabdError` when there is none. |
| `baseURL` | `LABD_BASE_URL`, else `https://agent.thedevlabs.io/v1` | The API address, for example a staging server. |
| `timeout` | 600000 (10 minutes) | Milliseconds to wait for the response headers of one attempt. |
| `maxRetries` | 2 | Retries after the first attempt. |
| `fetch` | the global `fetch` | Another `fetch`, for example for a proxy or for tests. |

Each method also takes request options as its last argument: `signal`, `timeout` and `maxRetries`.

`model` is optional. Without it, the client sends `labd`, the only model.

The request takes the OpenAI Chat Completions fields that labd supports: `messages` with the roles `system`,
`developer`, `user`, `assistant` and `tool`, `tools`, `tool_choice`, `parallel_tool_calls`, `max_tokens`,
`max_completion_tokens` (the server caps both at 16,000), `stop` and `response_format`. labd adds `effort`
(`low`, `medium` or `high`) to the request and `credits` (the allowance left after the call) to the
response. `credits` is missing when the server could not read the balance after it charged the call. The
answer still comes. The request also takes `temperature`, `top_p`, `presence_penalty`, `frequency_penalty`,
`seed` and `user`, so code written for the OpenAI SDK compiles unchanged, but labd ignores them: its models
choose their own sampling. `system` and `developer` messages go after labd's own system prompt and do not replace it.

A refusal is not an error. The completion ends with `finish_reason: "content_filter"`.

## Streaming

With `stream: true`, `create` returns an async iterable of `chat.completion.chunk` objects:

```ts
const stream = await client.chat.completions.create({
  messages: [{ role: "user", content: "Write a haiku about tests." }],
  stream: true,
  stream_options: { include_usage: true },
});

for await (const chunk of stream) {
  process.stdout.write(chunk.choices[0]?.delta.content ?? "");
}
```

`stream.controller.abort()` or a `break` out of the loop stops the stream and closes the connection. After
an abort, the loop ends without an error.

When the answer fails after the stream started, the server sends one error event and no `[DONE]`. The loop
then throws the error class of the event's type, for example `InternalServerError` for `api_error`, with
`code` and no `status`. When the connection drops, or closes with no `[DONE]` and no error event, the loop
throws `APIConnectionError`, so a cut answer does not look complete.

The `stream` helper adds events and the final completion:

```ts
const stream = client.chat.completions.stream({ messages });

for await (const text of stream.textStream) {
  process.stdout.write(text);
}

const completion = await stream.finalChatCompletion();
```

Iterate the helper itself to get every event, with the names of the OpenAI SDK: `chunk`, `content.delta`
(with the text so far), `content.done`, `tool_calls.function.arguments.delta` and
`tool_calls.function.arguments.done`. `finalChatCompletion()` joins the content and the tool calls, and
keeps the `usage` and `credits` of the last chunk. It reads the whole stream when you did not iterate it.
Call it after the loop ends. A stream can be read once. `stream.abort()` or the `signal` request option
stops it, and the iteration then throws `APIUserAbortError`.

## Tools

`runTools` runs the tool-call loop. Give each tool a `handler`. It gets the parsed JSON arguments and returns
a string or a value that the SDK sends as JSON. A handler that returns nothing sends `null`.

```ts
import type { RunnableTool } from "@thedevlabs-io/labd-sdk";

const weather: RunnableTool = {
  type: "function",
  function: {
    name: "weather",
    description: "The current temperature in a city.",
    parameters: { type: "object", properties: { city: { type: "string" } }, required: ["city"] },
  },
  handler: async ({ city }: { city: string }) => ({ city, celsius: await readTemperature(city) }),
};

const completion = await client.chat.completions.runTools(
  { messages: [{ role: "user", content: "Is it hot in Pune?" }] },
  { tools: [weather], maxRounds: 5 },
);
```

The SDK does not check the arguments against the schema. Each round is one chat completion call. The loop
returns the first completion that calls no tool. After `maxRounds` (default 10) calls, it returns the last
completion even when that completion still calls tools (`finish_reason: "tool_calls"`). It does not run
those tools, because their results could not reach the model. Arguments that are not JSON and unknown tool
names go back to the model as tool results, so that it can try again. An error that a handler throws stops
the run.

To run tools yourself, pass `tools` and `tool_choice` to `create` and send the `tool` messages back.

## Images and files

```ts
import { imagePart, imagePartFromBytes, filePartFromBytes } from "@thedevlabs-io/labd-sdk";
import { imagePartFromPath, filePartFromPath } from "@thedevlabs-io/labd-sdk/node";

const completion = await client.chat.completions.create({
  messages: [
    {
      role: "user",
      content: [
        { type: "text", text: "What is in this picture, and what does the PDF say about it?" },
        imagePart("https://example.com/cat.png"),
        await filePartFromPath("./report.pdf"),
      ],
    },
  ],
});
```

Parts go only in `user` messages. The other roles take text, and the types do not accept a part there.

- `imagePart(url)` takes an `https:` URL, or a `data:` URL of a JPEG, PNG, GIF or WebP image.
- `imagePartFromBytes(bytes, mimeType)` and `filePartFromBytes(bytes, { filename, mimeType })` take a
  `Uint8Array` (a Node `Buffer` is one) or an `ArrayBuffer`.
- `imagePartFromPath` reads an image and takes its type from the extension: `.png`, `.jpg`, `.jpeg`, `.gif`
  or `.webp`. `filePartFromPath` sends a `.pdf` file as a PDF and any other file as plain text. Both need
  `node:fs`, so they are in the `@thedevlabs-io/labd-sdk/node` entry. That entry works in Node, Deno and Bun.

The file helpers send `file_data` as a `data:` URL. labd reads a PDF, or any file that decodes as UTF-8
text, such as text, Markdown, CSV or JSON. Other files, and images or PDFs that the current model cannot read, get a
`BadRequestError`. The whole request body is at most 4 MiB (a larger one gets a 413), so send a large image
as an `https:` URL.

## Usage and models

```ts
const credits = await client.usage.retrieve();
console.log(`${credits.percentLeft}% of the allowance is left. It resets at ${credits.resetsAt}.`);

const activity = await client.usage.activity({ offset: 330 });

const models = await client.models.list();
```

`usage.retrieve()` returns the same credits as `credits` in a completion. `usage.activity()` returns the
turns and tokens per day and surface. `offset` is your time zone in minutes east of UTC (330 for India), and
the server groups the days in that time zone. Without it, the days are in UTC.

## Errors and retries

Every error is a `LabdError`. A failed request throws an `APIError` subclass with `status`, `requestId`
(from the `x-request-id` response header), `body`, `headers`, `code`, `type` and `param`:

| Status | Class |
| --- | --- |
| 400 | `BadRequestError` |
| 401 | `AuthenticationError` |
| 403 | `PermissionDeniedError` |
| 404 | `NotFoundError` |
| 429 | `RateLimitError`. `code` is `allowance_exhausted` when the monthly allowance is used up. |
| 500 or more | `InternalServerError` |
| any other | `APIError` |

`APIConnectionError` means the request did not reach the server, and `APITimeoutError` (a subclass) means
the server did not answer within `timeout`. `APIUserAbortError` means your `signal` aborted the request.

```ts
import { RateLimitError } from "@thedevlabs-io/labd-sdk";

try {
  await client.chat.completions.create({ messages });
} catch (error) {
  if (error instanceof RateLimitError && error.code === "allowance_exhausted") {
    console.error("The labd allowance is used up.", error.requestId);
  } else {
    throw error;
  }
}
```

The client retries a request twice by default after a 408, 409, 429 or 5xx status and after a connection
error or a timeout. It waits 0.5 s before the first retry and doubles the wait each time, up to 8 s. A random
jitter makes each wait up to 25% shorter. When the response has a `Retry-After` header of up to 60 seconds,
the client waits that long instead. A longer `Retry-After` uses the backoff. A 429 with the code
`allowance_exhausted` is never retried, because the allowance resets only at the start of the next month. An
`x-should-retry` response header overrides these rules, as in the OpenAI SDK: `false` stops the retry (the
server sends it after it charged the call, so a retry cannot charge it again), and `true` retries any status. A
request is never retried after a successful response arrived, so a stream that breaks midway throws. Set
`maxRetries: 0` to turn retries off.

## Use the OpenAI SDK instead

The API follows the OpenAI format, so the OpenAI SDK, LangChain, the Vercel AI SDK and other OpenAI clients
work when you change the base URL:

```ts
import OpenAI from "openai";

const openai = new OpenAI({ apiKey: process.env.LABD_API_KEY, baseURL: "https://agent.thedevlabs.io/v1" });

const completion = await openai.chat.completions.create({
  model: "labd",
  messages: [{ role: "user", content: "Hello" }],
});
```

Those clients ignore `effort` and `credits`, and they have no `usage` resource. The server accepts and
ignores `temperature`, `top_p`, `presence_penalty`, `frequency_penalty`, `seed` and `user` from them. Any
other unknown field is a 400, as at OpenAI.

## Work on it

```sh
pnpm install
pnpm typecheck
pnpm lint
pnpm test
pnpm build
pnpm check:exports
```

`pnpm install` also installs the Git hooks. In an existing clone, run `pnpm run prepare` once. Pre-commit
lints the staged files and runs the typecheck. Pre-push runs the tests, the build and `check:exports`, which
loads both entries with `import` and with `require`.

The tests mock `fetch` and make no network requests. They use fake API keys only.

## Release

Nothing publishes from CI. A maintainer publishes to npm from their own machine, with the npm account's
2FA.

**Before you start.** Bump `version` in `package.json` in a PR and merge it into `develop`. Check that npm
does not have that version yet.

**Check `develop`.**

```sh
git switch develop && git pull
pnpm install --frozen-lockfile
pnpm typecheck && pnpm lint && pnpm test && pnpm build && pnpm check:exports
npm pack --dry-run   # dist/, LICENSE, README.md and package.json only
```

**Publish.** Set `V` to the version in `package.json`. `npm publish` runs `pnpm build` first (the `prepack`
script) and asks for the 2FA code. A `@thedevlabs-io:registry` line in an `.npmrc` overrides the
`publishConfig.registry` in `package.json`, so the commands set the scope back to npm.

```sh
V=0.1.0
npm whoami   # an account that can publish to the @thedevlabs-io scope
npm publish --access public --@thedevlabs-io:registry=https://registry.npmjs.org/
```

**Tag.** Tag only once npm has the version:

```sh
[ "$(npm view "@thedevlabs-io/labd-sdk@$V" version --@thedevlabs-io:registry=https://registry.npmjs.org/)" = "$V" ] && git tag "v$V" && git push origin "v$V"
```

If this makes no tag, the publish did not go through, or npm has not caught up yet. Wait a minute and run it
again.
