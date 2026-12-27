import type { Portrait } from '@poster/design-schema';
import { retouch } from './skin';
import { liquify } from './liquify';
export function renderPortrait(
  image: HTMLImageElement,
  p: Portrait,
  canvas = document.createElement('canvas'),
  scale = 1,
  mask = false,
  freeze = false,
) {
  const { naturalWidth: w, naturalHeight: h } = image;
  scale = Math.min(scale, 8192 / Math.max(w, h), Math.sqrt(32000000 / (w * h)));
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(h * scale));
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  retouch(ctx, p, mask);
  if (p.strokes?.length) liquify(ctx, p.strokes, freeze);
  return canvas;
}
