export type ChatModel = "labd";

export type Effort = "low" | "medium" | "high";

export type ChatCompletionContentPartText = { type: "text"; text: string };

export type ChatCompletionContentPartImage = { type: "image_url"; image_url: { url: string } };

export type ChatCompletionContentPartFile = { type: "file"; file: { file_data: string; filename: string } };

export type ChatCompletionContentPart =
  | ChatCompletionContentPartText
  | ChatCompletionContentPartImage
  | ChatCompletionContentPartFile;

export type ChatCompletionMessageToolCall = {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
};

export type ChatCompletionSystemMessageParam = { role: "system"; content: string | ChatCompletionContentPartText[] };

export type ChatCompletionDeveloperMessageParam = { role: "developer"; content: string | ChatCompletionContentPartText[] };

export type ChatCompletionUserMessageParam = { role: "user"; content: string | ChatCompletionContentPart[] };

export type ChatCompletionAssistantMessageParam = {
  role: "assistant";
  content?: string | ChatCompletionContentPartText[] | null;
  tool_calls?: ChatCompletionMessageToolCall[];
};

export type ChatCompletionToolMessageParam = {
  role: "tool";
  content: string | ChatCompletionContentPartText[];
  tool_call_id: string;
};

export type ChatCompletionMessageParam =
  | ChatCompletionSystemMessageParam
  | ChatCompletionDeveloperMessageParam
  | ChatCompletionUserMessageParam
  | ChatCompletionAssistantMessageParam
  | ChatCompletionToolMessageParam;

export type FunctionDefinition = {
  name: string;
  description?: string;
  parameters?: Record<string, unknown>;
  strict?: boolean;
};

export type ChatCompletionTool = { type: "function"; function: FunctionDefinition };

export type ChatCompletionToolChoiceOption = "auto" | "none" | "required" | { type: "function"; function: { name: string } };

export type ResponseFormat =
  | { type: "text" }
  | { type: "json_object" }
  | { type: "json_schema"; json_schema: { name: string; description?: string; schema: Record<string, unknown>; strict?: boolean } };

export type ChatCompletionCreateParamsBase = {
  // The client sends "labd" when the params have no model.
  model?: ChatModel;
  messages: ChatCompletionMessageParam[];
  tools?: ChatCompletionTool[];
  tool_choice?: ChatCompletionToolChoiceOption;
  parallel_tool_calls?: boolean;
  max_tokens?: number;
  max_completion_tokens?: number;
  stop?: string | string[];
  response_format?: ResponseFormat;
  effort?: Effort;
  // labd accepts these OpenAI fields and ignores them, so code written for the OpenAI SDK compiles unchanged.
  temperature?: number;
  top_p?: number;
  presence_penalty?: number;
  frequency_penalty?: number;
  seed?: number;
  user?: string;
};

export type ChatCompletionCreateParamsNonStreaming = ChatCompletionCreateParamsBase & { stream?: false };

export type ChatCompletionStreamOptions = { include_usage?: boolean };

export type ChatCompletionCreateParamsStreaming = ChatCompletionCreateParamsBase & {
  stream: true;
  stream_options?: ChatCompletionStreamOptions;
};

export type ChatCompletionCreateParams = ChatCompletionCreateParamsNonStreaming | ChatCompletionCreateParamsStreaming;

export type ChatCompletionStreamParams = Omit<ChatCompletionCreateParamsStreaming, "stream"> & { stream?: true };

export type FinishReason = "stop" | "length" | "tool_calls" | "content_filter";

export type CompletionUsage = { prompt_tokens: number; completion_tokens: number; total_tokens: number };

export type Credits = {
  percentLeft: number;
  monthPercentLeft: number;
  topUpBars: number[];
  resetsAt: string;
  topUpUrl: string;
};

export type ChatCompletionMessage = {
  role: "assistant";
  content: string | null;
  tool_calls?: ChatCompletionMessageToolCall[];
};

export type ChatCompletion = {
  id: string;
  object: "chat.completion";
  created: number;
  model: string;
  choices: { index: number; message: ChatCompletionMessage; finish_reason: FinishReason }[];
  usage?: CompletionUsage;
  credits?: Credits;
};

export type ChatCompletionChunkToolCall = {
  index: number;
  id?: string;
  type?: "function";
  function?: { name?: string; arguments?: string };
};

export type ChatCompletionChunk = {
  id: string;
  object: "chat.completion.chunk";
  created: number;
  model: string;
  choices: {
    index: number;
    delta: { role?: "assistant"; content?: string | null; tool_calls?: ChatCompletionChunkToolCall[] };
    finish_reason: FinishReason | null;
  }[];
  usage?: CompletionUsage | null;
  credits?: Credits;
};

export type Model = { id: string; object: "model"; created: number; owned_by: string };

export type ModelList = { object: "list"; data: Model[] };

export type UsageActivityParams = {
  // Minutes east of UTC, from -840 to 840. The server groups the activity by days in this time zone.
  offset?: number;
};

export type ActivityBucket = { day: string; surface: string; turns: number; input: number; output: number };

export type UsageActivity = { days: ActivityBucket[]; hours: number[] };
