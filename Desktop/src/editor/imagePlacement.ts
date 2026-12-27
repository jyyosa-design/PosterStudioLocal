import { containedImage, elementDefaults, type DesignDocument } from '@poster/design-schema';

type Picture = { name: string; url: string; id?: string; width: number; height: number };

export function placedImage(d: DesignDocument, a: Picture) {
  const { width: w, height: h } = d.canvas;
  const { x, y, width, height } = containedImage(d.canvas, a);
  const badge = d.elements.length > 0 && h > w && (width >= height * 1.8 || height <= h * 0.16);
  return elementDefaults('image', {
    name: a.name,
    src: a.url,
    assetId: a.id,
    intrinsicWidth: a.width,
    intrinsicHeight: a.height,
    x,
    y: badge ? Math.round(h * 0.06) : y,
    width,
    height,
    fit: 'contain',
    role: 'product',
  });
}

// For manual canvas dimensions, only extend a previously full-bleed image.
// Keep every other layer's exact position. “适配当前设计” scales the whole layout.
export function resizePage(d: DesignDocument, axis: 'width' | 'height', pixels: number) {
  const e = d.elements.find((layer) => layer.visible);
  const size = Math.round(pixels);
  if (
    e?.type === 'image' &&
    e.fit === 'cover' &&
    e.editable &&
    !e.locked &&
    !e.rotation &&
    !e.x &&
    !e.y &&
    e.width === d.canvas.width &&
    e.height === d.canvas.height
  )
    e[axis] = size;
  d.canvas[axis] = size;
}
