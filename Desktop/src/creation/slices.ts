import { z } from 'zod';
import { elementDefaults, type DesignDocument, type DesignElement } from '@poster/design-schema';
import { sampleLayer } from '../canvas/analysis';
import { standalone } from '../stores/layerTree';
import { blankInk, png } from './maskEdit';

const coord = z.number().int().min(0).max(4096),
  size = coord.min(1);
const rectangle = z.object({ x: coord, y: coord, width: size, height: size }).strict();
export type Frame = z.infer<typeof rectangle>;
export const sliceSchema = z
  .object({
    elementId: z.string().min(1),
    mode: z.enum(['grid', 'alpha', 'boxes']),
    columns: size.max(24).optional(),
    rows: size.max(24).optional(),
    boxes: z.array(rectangle).min(2).max(24).optional(),
    layout: z.enum(['original', 'vertical', 'horizontal', 'sides']).default('original'),
    gap: coord.default(0),
    x: z.number().finite().optional(),
    y: z.number().finite().optional(),
  })
  .strict();
export type Slice = z.infer<typeof sliceSchema>;
export const copySchema = z
  .object({
    elementId: z.string().min(1),
    x: z.number().finite().optional(),
    y: z.number().finite().optional(),
  })
  .strict();

export function sliceSource(doc: DesignDocument, id: string) {
  const i = doc.elements.findIndex((e) => e.id === id),
    e = doc.elements[i];
  if (!e || e.type !== 'image' || e.linkId || doc.elements[i + 1]?.clipToBelow)
    throw Error('请选取独立、未关联的顶层图片');
  standalone(doc.elements, id);
  return e;
}
export function frames(canvas: HTMLCanvasElement, input: Slice): Frame[] {
  const a = sliceSchema.parse(input);
  const { width: w, height: h } = canvas;
  let boxes: Frame[] = [];
  if (a.mode === 'boxes') boxes = a.boxes ?? [];
  if (a.mode === 'grid') {
    const nx = a.columns ?? 1,
      ny = a.rows ?? 1;
    if (nx * ny > 24 || nx > w || ny > h) throw Error('网格最多 24 格，每格至少 1 像素');
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        const x = Math.round((i * w) / nx),
          y = Math.round((j * h) / ny);
        boxes.push({
          x,
          y,
          width: Math.round(((i + 1) * w) / nx) - x,
          height: Math.round(((j + 1) * h) / ny) - y,
        });
      }
  }
  if (a.mode === 'alpha') {
    const data = canvas.getContext('2d')!.getImageData(0, 0, w, h).data;
    // Only fully transparent rows/columns separate pieces. Keep even alpha=1.
    const runs = (flags: Uint8Array) => {
      const parts: number[][] = [];
      for (let i = 0; i < flags.length; ) {
        if (!flags[i]) {
          i++;
          continue;
        }
        const start = i;
        while (flags[i]) i++;
        parts.push([start, i]);
        if (parts.length > 24) throw Error('透明分隔过多，请使用网格或框选');
      }
      return parts;
    };
    const rows = new Uint8Array(h);
    for (let i = 3; i < data.length; i += 4) if (data[i]) rows[Math.floor(i / 4 / w)] = 1;
    for (const [y, bottom] of runs(rows)) {
      const columns = new Uint8Array(w);
      for (let j = y; j < bottom; j++)
        for (let i = 0; i < w; i++) if (data[4 * (j * w + i) + 3]) columns[i] = 1;
      for (const [x, right] of runs(columns)) boxes.push({ x, y, width: right - x, height: bottom - y });
    }
  }
  if (boxes.length < 2 || boxes.length > 24) throw Error('需要 2–24 个切片，请检查透明分隔或改用网格、框选');
  if (
    boxes.some((b) => b.x + b.width > w || b.y + b.height > h) ||
    boxes.reduce((n, b) => n + b.width * b.height, 0) > 32_000_000
  )
    throw Error('切片超出图片或总像素上限');
  return boxes;
}

export function arrange(e: DesignElement, canvas: HTMLCanvasElement, boxes: Frame[], a: Slice) {
  const sx = e.width / canvas.width,
    sy = e.height / canvas.height;
  let cursor = 0;
  return boxes.map((b, i) => {
    const width = b.width * sx,
      height = b.height * sy;
    let dx = b.x * sx,
      dy = b.y * sy;
    if (a.layout === 'vertical') {
      dx = 0;
      dy = cursor;
      cursor += height + a.gap;
    }
    if (a.layout === 'horizontal') {
      dx = cursor;
      dy = 0;
      cursor += width + a.gap;
    }
    if (a.layout === 'sides') {
      const half = Math.ceil(boxes.length / 2);
      if (i === half) cursor = 0;
      dx = i < half ? 0 : e.width - width;
      dy = cursor;
      cursor += height + a.gap;
    }
    return { dx, dy, width, height };
  });
}

export async function splitLayer(
  doc: DesignDocument,
  a: Slice,
  assets: { stage: (blob: Blob, name: string) => Promise<{ assetId: string; url?: string }> },
  preview?: HTMLCanvasElement,
) {
  const e = sliceSource(doc, a.elementId);
  const canvas = preview ?? (await sampleLayer(e, 4096));
  const boxes = frames(canvas, a);
  const positions = arrange(e, canvas, boxes, a);
  const angle = (e.rotation * Math.PI) / 180,
    c = Math.cos(angle),
    s = Math.sin(angle);
  const layers: DesignElement[] = [];
  for (const [i, b] of boxes.entries()) {
    const piece = blankInk(b.width, b.height);
    piece.drawImage(canvas, b.x, b.y, b.width, b.height, 0, 0, b.width, b.height);
    const name = e.name.slice(0, 170) + ' · ' + (i + 1);
    const file = await assets.stage(await png(piece.canvas), name + '.png');
    piece.canvas.width = 0;
    const { dx, dy, width, height } = positions[i];
    layers.push(
      elementDefaults('image', {
        name,
        assetId: file.assetId,
        src: file.url ?? '/api/assets/' + file.assetId + '/file',
        width,
        height,
        intrinsicWidth: b.width,
        intrinsicHeight: b.height,
        fit: 'contain',
        opacity: e.opacity,
        blendMode: e.blendMode,
        x: (a.x ?? e.x) + dx * c - dy * s,
        y: (a.y ?? e.y) + dx * s + dy * c,
        rotation: e.rotation,
      }),
    );
  }
  e.visible = false;
  doc.elements.push(...layers);
  return {
    sourceElementId: e.id,
    sourceWidth: canvas.width,
    sourceHeight: canvas.height,
    boxes: boxes.map((box, i) => ({ ...box, elementId: layers[i].id })),
  };
}
