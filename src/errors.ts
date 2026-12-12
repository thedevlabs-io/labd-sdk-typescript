import { isRecord } from "./json.js";

export class LabdError extends Error {}

export type APIErrorInit = {
  message: string;
  status?: number | undefined;
  body?: unknown;
  headers?: Headers | undefined;
  cause?: unknown;
};

export class APIError extends LabdError {
  readonly status: number | undefined;
  readonly requestId: string | undefined;
  readonly body: unknown;
  readonly headers: Headers | undefined;
  readonly code: string | undefined;
  readonly type: string | undefined;
  readonly param: string | undefined;

  constructor(init: APIErrorInit) {
    super(init.message, { cause: init.cause });
    const detail = errorDetail(init.body);
    this.status = init.status;
    this.requestId = init.headers?.get("x-request-id") ?? undefined;
    this.body = init.body;
    this.headers = init.headers;
    this.code = stringField(detail, "code");
    this.type = stringField(detail, "type");
    this.param = stringField(detail, "param");
  }
}

export class BadRequestError extends APIError {}
export class AuthenticationError extends APIError {}
export class PermissionDeniedError extends APIError {}
export class NotFoundError extends APIError {}
export class RateLimitError extends APIError {}
export class InternalServerError extends APIError {}

export class APIConnectionError extends APIError {
  constructor(cause?: unknown, message = "Connection error.") {
    super({ message, cause });
  }
}

export class APITimeoutError extends APIConnectionError {
  constructor() {
    super(undefined, "Request timed out.");
  }
}

export class APIUserAbortError extends APIError {
  constructor() {
    super({ message: "Request was aborted." });
  }
}

const ERROR_CLASSES: Partial<Record<number, typeof APIError>> = {
  400: BadRequestError,
  401: AuthenticationError,
  403: PermissionDeniedError,
  404: NotFoundError,
  429: RateLimitError,
};

// An error event inside a stream has no HTTP status, so its OpenAI error type picks the class.
const ERROR_CLASSES_BY_TYPE: Partial<Record<string, typeof APIError>> = {
  invalid_request_error: BadRequestError,
  authentication_error: AuthenticationError,
  permission_error: PermissionDeniedError,
  not_found_error: NotFoundError,
  rate_limit_error: RateLimitError,
  api_error: InternalServerError,
};

export function makeAPIError(status: number | undefined, body: unknown, headers: Headers): APIError {
  const ErrorClass = status === undefined ? errorClassByType(body) : errorClassByStatus(status);
  return new ErrorClass({ message: errorMessage(status, body), status, body, headers });
}

function errorClassByStatus(status: number): typeof APIError {
  if (status >= 500) return InternalServerError;
  return ERROR_CLASSES[status] ?? APIError;
}

function errorClassByType(body: unknown): typeof APIError {
  const type = stringField(errorDetail(body), "type");
  return (type === undefined ? undefined : ERROR_CLASSES_BY_TYPE[type]) ?? APIError;
}

export async function errorFromResponse(response: Response): Promise<APIError> {
  return makeAPIError(response.status, parseErrorBody(await response.text()), response.headers);
}

function parseErrorBody(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text === "" ? undefined : text;
  }
}

function errorMessage(status: number | undefined, body: unknown): string {
  const message = stringField(errorDetail(body), "message") ?? (typeof body === "string" ? body : undefined);
  const text = message ?? "The server sent no error message.";
  return status === undefined ? text : `${status} ${text}`;
}

function errorDetail(body: unknown): Record<string, unknown> {
  if (!isRecord(body)) return {};
  return isRecord(body.error) ? body.error : body;
}

function stringField(detail: Record<string, unknown>, key: string): string | undefined {
  const value = detail[key];
  return typeof value === "string" ? value : undefined;
}
