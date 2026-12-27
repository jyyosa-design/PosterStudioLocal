import { encodeMask, maskAlpha, type BrushMask } from '@poster/design-schema';

export function maskSurface(width: number, height: number, alpha?: Uint8Array) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  if (!alpha) ctx.fillRect(0, 0, width, height);
  else {
    const data = ctx.createImageData(width, height);
    for (let i = 0; i < alpha.length; i++) data.data[4 * i + 3] = alpha[i];
    ctx.putImageData(data, 0, 0);
  }
  return ctx;
}
export function packSurface(ctx: CanvasRenderingContext2D) {
  const { width, height } = ctx.canvas;
  const data = ctx.getImageData(0, 0, width, height).data;
  const alpha = new Uint8Array(width * height);
  for (let i = 0; i < alpha.length; i++) alpha[i] = data[4 * i + 3];
  return encodeMask(width, height, alpha);
}
export function applyBrushMask(
  ctx: CanvasRenderingContext2D,
  mask: BrushMask,
  x: number,
  y: number,
  w: number,
  h: number,
) {
  const surface = maskSurface(mask.width, mask.height, maskAlpha(mask));
  ctx.globalCompositeOperation = 'destination-in';
  ctx.drawImage(surface.canvas, x, y, w, h);
}
