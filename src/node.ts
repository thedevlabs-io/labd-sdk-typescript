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

const FILE_TYPES: Record<string, string> = {
  ".pdf": "application/pdf",
  ".txt": "text/plain",
  ".md": "text/plain",
};

export async function imagePartFromPath(path: string): Promise<ChatCompletionContentPartImage> {
  const mimeType = mimeTypeOf(path, IMAGE_TYPES, "imagePartFromBytes");
  return imagePartFromBytes(await readFile(path), mimeType);
}

export async function filePartFromPath(path: string): Promise<ChatCompletionContentPartFile> {
  const mimeType = mimeTypeOf(path, FILE_TYPES, "filePartFromBytes");
  return filePartFromBytes(await readFile(path), { filename: basename(path), mimeType });
}

function mimeTypeOf(path: string, types: Record<string, string>, bytesHelper: string): string {
  const mimeType = types[extname(path).toLowerCase()];
  if (mimeType === undefined) {
    const extensions = Object.keys(types).join(", ");
    throw new LabdError(`Unknown type for "${basename(path)}". Use ${extensions}, or call ${bytesHelper} with a mimeType.`);
  }
  return mimeType;
}
