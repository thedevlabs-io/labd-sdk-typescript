const EVENT_SEPARATOR = /\r?\n\r?\n/;

export async function* readSSEData(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const events = buffer.split(EVENT_SEPARATOR);
      buffer = events.pop() ?? "";
      yield* eventsData(events);
    }
    yield* eventsData([buffer + decoder.decode()]);
  } finally {
    reader.releaseLock();
  }
}

function* eventsData(events: string[]): Generator<string> {
  for (const event of events) {
    const data = event
      .split(/\r?\n/)
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(line.startsWith("data: ") ? 6 : 5));
    if (data.length > 0) yield data.join("\n");
  }
}
