import { open } from 'node:fs/promises';

const MAX_SIGNATURE_BYTES = 16;

const startsWithBytes = (buf: Buffer, bytes: number[]) => {
  if (buf.length < bytes.length) {
    return false;
  }

  return bytes.every((value, index) => buf[index] === value);
};

const isJpeg = (buf: Buffer) => startsWithBytes(buf, [0xff, 0xd8, 0xff]);
const isPng = (buf: Buffer) =>
  startsWithBytes(buf, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const isGif = (buf: Buffer) =>
  startsWithBytes(buf, [0x47, 0x49, 0x46, 0x38, 0x39, 0x61]) ||
  startsWithBytes(buf, [0x47, 0x49, 0x46, 0x38, 0x37, 0x61]);
const isWebp = (buf: Buffer) =>
  startsWithBytes(buf, [0x52, 0x49, 0x46, 0x46]) &&
  buf.length >= 12 &&
  startsWithBytes(buf.subarray(8), [0x57, 0x45, 0x42, 0x50]);

export const isAllowedImageSignature = async (filePath: string) => {
  const handle = await open(filePath, 'r');
  try {
    const signature = Buffer.alloc(MAX_SIGNATURE_BYTES);
    const { bytesRead } = await handle.read(signature, 0, MAX_SIGNATURE_BYTES, 0);
    const bytes = signature.subarray(0, bytesRead);

    return isJpeg(bytes) || isPng(bytes) || isGif(bytes) || isWebp(bytes);
  } finally {
    await handle.close();
  }
};
