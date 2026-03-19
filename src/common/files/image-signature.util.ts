import { readFile, unlink } from 'node:fs/promises';

const hasPrefix = (bytes: Uint8Array, prefix: number[]) =>
  prefix.every((value, index) => bytes[index] === value);

const isJpeg = (bytes: Uint8Array) => hasPrefix(bytes, [0xff, 0xd8, 0xff]);
const isPng = (bytes: Uint8Array) =>
  hasPrefix(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const isGif = (bytes: Uint8Array) =>
  hasPrefix(bytes, [0x47, 0x49, 0x46, 0x38, 0x37, 0x61]) ||
  hasPrefix(bytes, [0x47, 0x49, 0x46, 0x38, 0x39, 0x61]);
const isWebp = (bytes: Uint8Array) =>
  hasPrefix(bytes, [0x52, 0x49, 0x46, 0x46]) &&
  bytes.length >= 12 &&
  bytes[8] === 0x57 &&
  bytes[9] === 0x45 &&
  bytes[10] === 0x42 &&
  bytes[11] === 0x50;

export const isAllowedImageSignature = (bytes: Uint8Array) =>
  isJpeg(bytes) || isPng(bytes) || isGif(bytes) || isWebp(bytes);

export const validateImageFileSignature = async (filePath: string) => {
  const file = await readFile(filePath);
  return isAllowedImageSignature(file);
};

export const removeFileSafe = async (filePath: string) => {
  try {
    await unlink(filePath);
  } catch {
    // ignore remove errors
  }
};
