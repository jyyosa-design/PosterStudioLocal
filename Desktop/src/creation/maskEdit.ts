import { z } from 'zod';
import { maskAlpha, type BrushMask, type DesignElement } from '@poster/design-schema';
import { maskSurface } from '../canvas/brushMask';
import { imageFor } from '../canvas/PosterCanvas';

const fraction = z.number().min(0).max(1);
export const strokeSchema = z
  .object({
    mode: z.enum(['erase', 'restore']),
    points: z
      .array(z.tuple([fraction, fraction]))
      .min(1)
      .max(512),
    radius: z.number().positive().max(2048),
    opacity: fraction.default(1),
    flow: fraction.default(1),
    hardness: fraction.default(0.72),
  })
  .strict();
export const maskEditSchema = z
  .object({
    strokes: z.array(strokeSchema).min(1).max(32).optional(),
    invert: z.boolean().optional(),
    density: fraction.optional(),
    feather: z.number().min(0).max(100).optional(),
    disabled: z.boolean().optional(),
    copyFrom: z.string().min(1).max(100).optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, '请提供蒙版编辑内容');
export type MaskEdit = z.infer<typeof maskEditSchema>;
type Ctx = CanvasRenderingContext2D;
export type Point = { x: number; y: number };

// Accumulate flow in a separate surface. Opacity caps the entire stroke,
// even if the pointer doubles back or sends repeated events.
export function dab(ink: Ctx, from: Point, to: Point, radius: number, hardness: number, flow: number) {
  const count = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / Math.max(1, radius * 0.22)));
  ink.globalAlpha = flow;
  for (let i = 1; i <= count; i++) {
    const x = from.x + ((to.x - from.x) * i) / count,
      y = from.y + ((to.y - from.y) * i) / count;
    if (hardness < 1) {
      const g = ink.createRadialGradient(x, y, radius * hardness, x, y, radius);
      g.addColorStop(0, 'black');
      g.addColorStop(1, 'transparent');
      ink.fillStyle = g;
    } else ink.fillStyle = 'black';
    ink.beginPath();
    ink.arc(x, y, radius, 0, 2 * Math.PI);
    ink.fill();
  }
  ink.globalAlpha = 1;
}
export function compositeStroke(mask: Ctx, ink: Ctx, restore: boolean, opacity: number) {
  mask.save();
  mask.globalAlpha = opacity;
  mask.globalCompositeOperation = restore ? 'source-over' : 'destination-out';
  mask.drawImage(ink.canvas, 0, 0);
  mask.restore();
}
export function blankInk(w: number, h: number) {
  const ink = maskSurface(w, h);
  ink.clearRect(0, 0, w, h);
  return ink;
}
export function adjustMask(ctx: Ctx, edit: MaskEdit) {
  const { width: w, height: h } = ctx.canvas;
  if (edit.invert || edit.density !== undefined) {
    for (let y = 0; y < h; y += 128) {
      const image = ctx.getImageData(0, y, w, Math.min(128, h - y)),
        p = image.data;
      for (let i = 3; i < p.length; i += 4)
        p[i] = Math.round(255 - (edit.invert ? p[i] : 255 - p[i]) * (edit.density ?? 1));
      ctx.putImageData(image, 0, y);
    }
  }
  if (edit.feather) {
    // Extend the mask at the four boundaries to keep a solid matte solid.
    const b = Math.ceil(edit.feather * 3),
      pad = blankInk(w + 2 * b, h + 2 * b);
    for (const [x, sw, dx, dw] of [
      [0, 1, 0, b],
      [0, w, b, w],
      [w - 1, 1, b + w, b],
    ])
      for (const [y, sh, dy, dh] of [
        [0, 1, 0, b],
        [0, h, b, h],
        [h - 1, 1, b + h, b],
      ])
        pad.drawImage(ctx.canvas, x, y, sw, sh, dx, dy, dw, dh);
    ctx.save();
    ctx.filter = 'blur(' + edit.feather + 'px)';
    ctx.globalCompositeOperation = 'copy';
    ctx.drawImage(pad.canvas, -b, -b);
    ctx.restore();
    pad.canvas.width = 0;
  }
}
export async function readMatte(m: BrushMask) {
  if (!m.assetId) return maskSurface(m.width, m.height, maskAlpha(m));
  const img = await imageFor('/api/assets/' + m.assetId + '/file');
  if (img.naturalWidth !== m.width || img.naturalHeight !== m.height) throw Error('蒙版尺寸不匹配');
  const ctx = blankInk(m.width, m.height);
  ctx.drawImage(img, 0, 0);
  return ctx;
}
export async function editedMatte(layer: DesignElement, edit: MaskEdit) {
  const m = layer.brushMask;
  const w = m?.width ?? layer.intrinsicWidth,
    h = m?.height ?? layer.intrinsicHeight;
  if (!w || !h || w * h > 64000000) throw Error('蒙版需要已知且不超过 6400 万像素的原图尺寸');
  const ctx = m ? await readMatte(m) : maskSurface(w, h);
  // Report the stored matte, independent of image alpha and display scaling.
  const samples = (edit.strokes ?? []).map(({points: [[u,v]]}) => {
    const x = Math.min(w - 1, Math.floor(u * w)), y = Math.min(h - 1, Math.floor(v * h));
    return { x, y, before: ctx.getImageData(x,y,1,1).data[3] };
  });
  if (edit.strokes) {
    const ink = blankInk(w, h);
    let budget = 0;
    for (const stroke of edit.strokes) {
      ink.clearRect(0, 0, w, h);
      let last: Point | undefined;
      for (const [u, v] of stroke.points) {
        const p = { x: u * w, y: v * h },
          start = last ?? p;
        const length = Math.hypot(start.x - p.x, start.y - p.y);
        budget += (length + stroke.radius) * Math.max(1, stroke.radius);
        if (budget > 90000000) throw Error('笔画过多，请分次精修');
        // A single MCP dab must reach peak flow at the nearest pixel centers,
        // including integer coordinates between four pixels. Keep the outer radius
        // and continuous freehand brushes unchanged.
        const core = stroke.points.length === 1 && stroke.radius >= 2
          ? Math.hypot(p.x - Math.floor(p.x) - 0.5, p.y - Math.floor(p.y) - 0.5) / stroke.radius
          : 0;
        dab(ink, start, p, stroke.radius, Math.max(core,stroke.hardness), stroke.flow);
        last = p;
      }
      compositeStroke(ctx, ink, stroke.mode === 'restore', stroke.opacity);
    }
    ink.canvas.width = 0;
  }
  adjustMask(ctx, edit);
  return {ctx, samples: samples.map(s => ({...s, after: ctx.getImageData(s.x,s.y,1,1).data[3]}))};
}
export function png(canvas: HTMLCanvasElement) {
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(Error('无法生成 PNG，请缩小尺寸'))), 'image/png'),
  );
}
export async function grayMatte(mask: BrushMask) {
  const ctx = await readMatte(mask);
  const { width: w, height: h } = mask;
  for (let y = 0; y < h; y += 128) {
    const image = ctx.getImageData(0, y, w, Math.min(128, h - y)),
      p = image.data;
    for (let i = 0; i < p.length; i += 4) {
      p[i] = p[i + 1] = p[i + 2] = p[i + 3];
      p[i + 3] = 255;
    }
    ctx.putImageData(image, 0, y);
  }
  return png(ctx.canvas);
}
export function checkMatteAccess(e: DesignElement, originalId?: string) {
  if (
    e.fit === 'cover' &&
    e.id !== originalId &&
    (!e.intrinsicHeight ||
      !e.intrinsicWidth ||
      Math.abs(e.width * e.intrinsicHeight - e.height * e.intrinsicWidth) > 0.01)
  )
    throw Error('裁切外的蒙版需要先授权该图层原片');
}
