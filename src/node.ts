import { readFile } from "node:fs/promises";
import { basename, extname } from "node:path";
import { LabdError } from "./errors.js";
import { filePartFromBytes, imagePartFromBytes } from "./parts.js";
import type { ChatCompletionContentPartFile, ChatCompletionContentPartImage } from "./types.js";

const IMAGE_TYPES: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
};

export async function imagePartFromPath(path: string): Promise<ChatCompletionContentPartImage> {
  const mimeType = IMAGE_TYPES[extname(path).toLowerCase()];
  if (mimeType === undefined) {
    const extensions = Object.keys(IMAGE_TYPES).join(", ");
    throw new LabdError(`Unknown type for "${basename(path)}". Use ${extensions}, or call imagePartFromBytes with a mimeType.`);
  }
  return imagePartFromBytes(await readFile(path), mimeType);
}

export async function filePartFromPath(path: string): Promise<ChatCompletionContentPartFile> {
  // labd reads a PDF or any UTF-8 text file. It refuses other files with a 400.
  const mimeType = extname(path).toLowerCase() === ".pdf" ? "application/pdf" : "text/plain";
  return filePartFromBytes(await readFile(path), { filename: basename(path), mimeType });
}

