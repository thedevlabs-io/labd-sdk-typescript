import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { filePartFromBytes, imagePart, imagePartFromBytes, LabdError, type ChatCompletionMessageParam } from "../src/index.js";
import { filePartFromPath, imagePartFromPath } from "../src/node.js";

const NOTE_PATH = fileURLToPath(new URL("fixtures/note.txt", import.meta.url));

describe("content parts", () => {
  it("builds an image part from a URL", () => {
    expect(imagePart(new URL("https://example.com/cat.png"))).toEqual({
      type: "image_url",
      image_url: { url: "https://example.com/cat.png" },
    });
  });

  it("fits image and file parts into user messages only, as labd takes them", () => {
    const image = imagePart("https://example.com/cat.png");
    const messages: ChatCompletionMessageParam[] = [
      { role: "user", content: [image] },
      // @ts-expect-error: labd takes image and file parts only in user messages.
      { role: "system", content: [image] },
    ];
    expect(messages).toHaveLength(2);
  });

  it("builds an image part from bytes larger than one base64 chunk", () => {
    const bytes = Uint8Array.from({ length: 40_000 }, (_, index) => index % 256);
    const expected = `data:image/png;base64,${Buffer.from(bytes).toString("base64")}`;
    expect(imagePartFromBytes(bytes, "image/png").image_url.url).toBe(expected);
  });

  it("builds a file part from bytes", () => {
    const bytes = new TextEncoder().encode("Hello labd.\n");
    expect(filePartFromBytes(bytes.buffer, { filename: "note.txt", mimeType: "text/plain" })).toEqual({
      type: "file",
      file: { filename: "note.txt", file_data: "data:text/plain;base64,SGVsbG8gbGFiZC4K" },
    });
  });

  it("builds a file part from a path", async () => {
    expect(await filePartFromPath(NOTE_PATH)).toEqual({
      type: "file",
      file: { filename: "note.txt", file_data: "data:text/plain;base64,SGVsbG8gbGFiZC4K" },
    });
  });

  it("sends any file path that is not a PDF as plain text, such as a CSV file", async () => {
    const part = await filePartFromPath(fileURLToPath(new URL("fixtures/weather.csv", import.meta.url)));
    expect(part.file).toEqual({ filename: "weather.csv", file_data: `data:text/plain;base64,${btoa("city,celsius\nPune,31\n")}` });
  });

  it("refuses an image path with an extension it cannot map to a type", async () => {
    await expect(imagePartFromPath(NOTE_PATH)).rejects.toThrow(
      new LabdError('Unknown type for "note.txt". Use .png, .jpg, .jpeg, .gif, .webp, or call imagePartFromBytes with a mimeType.'),
    );
  });
});
