import { z } from 'zod';

const unit = z.number().min(0).max(1);
const byte = z.number().min(0).max(255);
const rgb = z.string().regex(/^#[a-f\d]{6}$/i);
const range = z.tuple([byte, byte]).refine(([a, b]) => a < b, '黑场必须小于白场');
const xy = z.tuple([unit, unit]);
const stroke = z
  .object({
    points: z.array(xy).min(1).max(512),
    size: unit.positive(),
    erase: z.boolean(),
  })
  .strict();

export const toneMaskSchema = z
  .object({
    invert: z.boolean().optional(),
    density: unit.optional(),
    feather: unit.optional(),
    edge: z.number().min(.005).max(.12).optional(),
    region: z
      .object({ center: xy, radius: z.tuple([unit.positive(), unit.positive()]) })
      .strict()
      .optional(),
    luminance: range.optional(),
    color: z.object({ target: rgb, tolerance: unit.positive() }).strict().optional(),
    strokes: z.array(stroke).max(80).optional(),
  })
  .strict();
export type ToneMask = z.infer<typeof toneMaskSchema>;
const channel = z.enum(['rgb', 'red', 'green', 'blue']);
const base = {
  id: z.string().regex(/^[\w-]{1,80}$/),
  name: z.string().trim().min(1).max(60),
  enabled: z.boolean().optional(),
  opacity: unit.optional(),
  mask: toneMaskSchema.optional(),
};
export const curvePointsSchema = z
  .array(z.tuple([byte, byte]))
  .min(2)
  .max(16)
  .refine(
    (p) => p[0][0] === 0 && p.at(-1)![0] === 255 && p.every(([x], i) => !i || x > p[i - 1][0]),
    '曲线输入须从 0 递增至 255',
  );
const shift = z.number().min(-100).max(100);
const balance = z.tuple([shift, shift, shift]);
export const adjustmentSchema = z.discriminatedUnion('kind', [
  z.object({ ...base, kind: z.literal('curves'), channel, points: curvePointsSchema }).strict(),
  z
    .object({
      ...base,
      kind: z.literal('levels'),
      channel,
      input: range,
      gamma: z.number().min(0.1).max(10),
      output: range,
    })
    .strict(),
  z
    .object({
      ...base,
      kind: z.literal('balance'),
      shadows: balance,
      midtones: balance,
      highlights: balance,
      preserveLight: z.boolean(),
    })
    .strict(),
  z.object({ ...base, kind: z.literal('exposure'), stops: z.number().min(-5).max(5) }).strict(),
  z.object({ ...base, kind: z.literal('gradient'), dark: rgb, light: rgb }).strict(),
  z
    .object({
      ...base,
      kind: z.literal('hsl'),
      hue: z.number().min(-180).max(180),
      saturation: shift,
      lightness: shift,
    })
    .strict(),
]);
export type Adjustment = z.infer<typeof adjustmentSchema>;
export const adjustmentsSchema = z
  .array(adjustmentSchema)
  .max(16)
  .refine((a) => new Set(a.map((v) => v.id)).size === a.length, '调整 ID 重复');
// A newly added neutral step must not change group compositing, resample
// children or cause PSD export to flatten an otherwise editable group.
export function affectsTone(a: Adjustment) {
  if (a.enabled === false || a.opacity === 0) return false;
  switch (a.kind) {
    case 'curves':
      return a.points.some(([x, y]) => x !== y);
    case 'levels':
      return (
        a.gamma !== 1 || a.input[0] !== 0 || a.input[1] !== 255 || a.output[0] !== 0 || a.output[1] !== 255
      );
    case 'balance':
      return [...a.shadows, ...a.midtones, ...a.highlights].some((v) => v !== 0);
    case 'exposure':
      return a.stops !== 0;
    case 'hsl':
      return a.hue !== 0 || a.saturation !== 0 || a.lightness !== 0;
    case 'gradient':
      return true;
  }
}
export function hasAdjustments(e: { adjustments?: Adjustment[] }) {
  return !!e.adjustments?.some(affectsTone);
}
