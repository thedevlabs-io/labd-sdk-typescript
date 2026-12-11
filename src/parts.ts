import type { ChatCompletionContentPartFile, ChatCompletionContentPartImage } from "./types.js";

const BASE64_CHUNK_BYTES = 0x8000;

export function imagePart(url: string | URL): ChatCompletionContentPartImage {
  return { type: "image_url", image_url: { url: url.toString() } };
}

export function imagePartFromBytes(bytes: Uint8Array | ArrayBuffer, mimeType: string): ChatCompletionContentPartImage {
  return imagePart(dataURL(bytes, mimeType));
}

export function filePartFromBytes(
  bytes: Uint8Array | ArrayBuffer,
  file: { filename: string; mimeType: string },
): ChatCompletionContentPartFile {
  return { type: "file", file: { filename: file.filename, file_data: dataURL(bytes, file.mimeType) } };
}

function dataURL(bytes: Uint8Array | ArrayBuffer, mimeType: string): string {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let binary = "";
  for (let start = 0; start < view.length; start += BASE64_CHUNK_BYTES) {
    binary += String.fromCharCode(...view.subarray(start, start + BASE64_CHUNK_BYTES));
  }
  return `data:${mimeType};base64,${btoa(binary)}`;
}
