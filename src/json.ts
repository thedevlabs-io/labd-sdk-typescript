export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// The SDK trusts the server to send the documented shapes. It does not validate them, the same as the OpenAI SDK.
export function parseJson<T>(text: string): T {
  return JSON.parse(text) as T;
}
