import { type BrushMask, type DesignElement } from '@poster/design-schema';
import { segment } from '../advanced/segment';
import { imageFor } from '../canvas/PosterCanvas';
import { maskSurface } from '../canvas/brushMask';
import { CreationAssets } from './assets';

const path = (id: string) => '/api/assets/' + id + '/file';
export async function store(ctx: CanvasRenderingContext2D, assets: CreationAssets): Promise<BrushMask> {
  const { width, height } = ctx.canvas;
  const png = await new Promise<Blob | null>((resolve) => ctx.canvas.toBlob(resolve, 'image/png'));
  ctx.canvas.width = ctx.canvas.height = 0;
  if (!png) throw Error('无法保存原尺寸蒙版，请检查应用图像尺寸限制');
  const { assetId } = await assets.stage(png, '原尺寸蒙版.png');
  return { width, height, assetId, runs: '' };
}
export async function sourceMask(assets: CreationAssets, layer: DesignElement, assetId?: string) {
  if (layer.type !== 'image' || !layer.src) throw Error('蒙版只能用于图片');
  const source = await imageFor(layer.src);
  const width = source.naturalWidth,
    height = source.naturalHeight;
  if (width * height > 64_000_000) throw Error('原片尺寸超限');
  if (!assetId) {
    const matte = await segment(source, assets.signal);
    const ctx = maskSurface(width, height);
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(matte, 0, 0, width, height);
    return store(ctx, assets);
  }
  const item = assets.get(assetId);
  if (item.file.type !== 'image/png' || item.width !== width || item.height !== height)
    throw Error('需要与原片方向、尺寸完全一致的灰度 PNG 蒙版，目标 ' + width + ' × ' + height);
  const matte = await imageFor(path(assetId));
  const ctx = maskSurface(width, height);
  ctx.clearRect(0, 0, width, height);
  ctx.drawImage(matte, 0, 0);
  // Bounded scratch allocation even for large camera originals.
  for (let y = 0; y < height; y += 128) {
    const row = ctx.getImageData(0, y, width, Math.min(128, height - y)),
      p = row.data;
    for (let i = 0; i < p.length; i += 4) {
      if (p[i] !== p[i + 1] || p[i] !== p[i + 2] || p[i + 3] !== 255)
        throw Error('请用不透明的灰度 PNG，黑色隐藏，白色保留');
      p[i + 3] = p[i];
      p[i] = p[i + 1] = p[i + 2] = 0;
    }
    ctx.putImageData(row, 0, y);
  }
  return store(ctx, assets);
}

// Keep high-frequency edges outside the modified pixels. Edits at the brush
// proxy resolution change the full-resolution alpha by a signed delta.
export async function refineMask(
  assets: CreationAssets,
  mask: BrushMask,
  edit: CanvasRenderingContext2D,
  initial: ImageData,
) {
  const { width, height } = mask;
  const ctx = maskSurface(width, height);
  const { width: w, height: h } = edit.canvas;
  const p = edit.getImageData(0, 0, w, h).data;
  const changes = edit.createImageData(w, h);
  let changed = false;
  for (let i = 0; i < p.length; i += 4) {
    const delta = p[i + 3] - initial.data[i + 3];
    changes.data[i] = Math.max(delta, 0);
    changes.data[i + 1] = Math.max(-delta, 0);
    changes.data[i + 3] = 255;
    if (delta) changed = true;
  }
  if (!changed) return { ...mask, disabled: false };
  const proxy = maskSurface(w, h);
  proxy.putImageData(changes, 0, 0);
  const old = await imageFor(path(mask.assetId!));
  for (let y = 0; y < height; y += 128) {
    const rows = Math.min(128, height - y);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, y, width, rows);
    ctx.clip();
    ctx.drawImage(proxy.canvas, 0, 0, width, height);
    const delta = ctx.getImageData(0, y, width, rows).data;
    ctx.clearRect(0, y, width, rows);
    ctx.drawImage(old, 0, 0);
    const original = ctx.getImageData(0, y, width, rows);
    for (let i = 0; i < delta.length; i += 4) original.data[i + 3] += delta[i] - delta[i + 1];
    ctx.putImageData(original, 0, y);
    ctx.restore();
  }
  return store(ctx, assets);
}
