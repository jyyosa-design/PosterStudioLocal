import { z } from 'zod';

// Row-major, 8-bit source alpha. A high bit marks a repeat, otherwise a literal.
// Count = low seven bits + 1. Bounded decoding avoids accepting oversized bitmaps.
export const MASK_SIDE = 1280;
export const MASK_PIXELS = 1_048_576;
export interface BrushMask {
  width: number;
  height: number;
  runs: string;
  // Local v2 masks keep native source alpha in a lossless PNG. An empty
  // run stream deliberately fails v1 validation on unsupported clients.
  assetId?: string;
  disabled?: boolean;
}
function unpack(mask: BrushMask, output?: Uint8Array) {
  const size = mask.width * mask.height;
  if (size > MASK_PIXELS || mask.runs.length > size * 3 + 8 || mask.runs.length % 4) return false;
  let s: string;
  try {
    s = atob(mask.runs);
  } catch {
    return false;
  }
  let pos = 0;
  for (let i = 0; i < s.length;) {
    const header = s.charCodeAt(i++),
      count = (header & 127) + 1,
      end = pos + count;
    if (end > size) return false;
    if (header & 128) {
      if (i >= s.length) return false;
      if (output) output.fill(s.charCodeAt(i), pos, end);
      i++;
    } else {
      if (i + count > s.length) return false;
      if (output) for (let j = 0; j < count; j++) output[pos + j] = s.charCodeAt(i + j);
      i += count;
    }
    pos = end;
  }
  return pos === size;
}
const inlineMask = z
  .object({
    width: z.number().int().min(1).max(MASK_SIDE),
    height: z.number().int().min(1).max(MASK_SIDE),
    runs: z.string().min(4).max(1_500_000),
    disabled: z.boolean().optional(),
  })
  .refine((m) => unpack(m), '画笔蒙版尺寸或像素数据无效');

const fileMask = z.object({
  width:z.number().int().positive().max(24000),height:z.number().int().positive().max(24000),
  assetId:z.string().regex(/^local-[0-9a-f-]{36}$/),runs:z.literal(''),disabled:z.boolean().optional(),
}).strict().refine(m=>m.width*m.height<=64_000_000,'原尺寸蒙版过大');
export const brushMaskSchema = z.union([inlineMask,fileMask]);

export function maskAlpha(mask: BrushMask) {
  if (!(mask.width > 0 && mask.height > 0 && mask.width * mask.height <= MASK_PIXELS))
    throw Error('蒙版过大');
  const pixels = new Uint8Array(mask.width * mask.height);
  if (!unpack(mask, pixels)) throw Error('无法读取画笔蒙版');
  return pixels;
}
export function encodeMask(width: number, height: number, pixels: Uint8Array): BrushMask {
  if (pixels.length !== width * height || pixels.length > MASK_PIXELS) throw Error('蒙版尺寸不符');
  const bytes = new Uint8Array(pixels.length * 2);
  let at = 0;
  for (let i = 0; i < pixels.length;) {
    const start = i,
      end = Math.min(pixels.length, start + 128);
    while (i < end && pixels[i] === pixels[start]) i++;
    if (i - start >= 3) {
      bytes[at++] = 128 + i - start - 1;
      bytes[at++] = pixels[start];
    } else {
      while (i < end && !(pixels[i] === pixels[i + 1] && pixels[i] === pixels[i + 2])) i++;
      bytes[at++] = i - start - 1;
      bytes.set(pixels.subarray(start, i), at);
      at += i - start;
    }
  }
  let text = '';
  for (let i = 0; i < at; i += 16384)
    text += String.fromCharCode(...bytes.subarray(i, Math.min(i + 16384, at)));
  return brushMaskSchema.parse({ width, height, runs: btoa(text) });
}
