import { z } from 'zod';
import { curvePointsSchema } from './adjustments.js';

const strength = z.number().finite().min(-100).max(100);
const grade = z.tuple([z.number().min(0).max(360), z.number().min(0).max(100)]);
const mixer = z.tuple([strength, strength, strength]);
const identity = (): [number, number][] => [
  [0, 0],
  [255, 255],
];
const unit = z.number().min(0).max(1);
const point = z.tuple([unit, unit]);
const percent = z.number().min(0).max(100);
const radius = z.number().min(0.001).max(1);
const brush = {
  size: radius.default(0.025),
  strokes: z
    .array(
      z
        .object({ radius, erase: z.boolean().default(false), points: z.array(point).min(1).max(512) })
        .strict(),
    )
    .max(64)
    .default([]),
};
const geometry = z
  .discriminatedUnion('kind', [
    z.object({ kind: z.literal('linear'), from: point, to: point }).strict(),
    z.object({ kind: z.literal('radial'), center: point, rx: radius, ry: radius }).strict(),
    z.object({ kind: z.literal('brush'), ...brush }).strict(),
    z.object({ kind: z.literal('luma'), low: unit, high: unit }).strict(),
    z
      .object({ kind: z.literal('color'), color: z.string().regex(/^#[0-9a-f]{6}$/i), tolerance: unit })
      .strict(),
    z.object({ kind: z.literal('subject'), ...brush }).strict(),
    z.object({ kind: z.literal('sky'), ...brush }).strict(),
  ])
  .refine((g) =>
    g.kind === 'linear'
      ? Math.hypot(g.from[0] - g.to[0], g.from[1] - g.to[1]) >= 0.001
      : g.kind === 'luma'
        ? g.low <= g.high
        : true,
  );
export const rawMaskSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1)
      .max(48)
      .regex(/^[^\x00-\x1f]+$/),
    enabled: z.boolean().default(true),
    invert: z.boolean().default(false),
    density: percent.default(100),
    feather: percent.default(60),
    geometry,
    exposure: z.number().min(-4).max(4).default(0),
    temperature: strength.default(0),
    tint: strength.default(0),
    shadows: strength.default(0),
    highlights: strength.default(0),
    contrast: strength.default(0),
    saturation: strength.default(0),
  })
  .strict();
export type RawMask = z.infer<typeof rawMaskSchema>;
export const rawParamsSchema = z
  .object({
    temperature: strength.default(0),
    tint: strength.default(0),
    exposure: z.number().min(-5).max(5).default(0),
    contrast: strength.default(0),
    highlights: strength.default(0),
    shadows: strength.default(0),
    whites: strength.default(0),
    blacks: strength.default(0),
    vibrance: strength.default(0),
    saturation: strength.default(0),
    monochrome: z.boolean().default(false),
    rgb: curvePointsSchema.default(identity),
    red: curvePointsSchema.default(identity),
    green: curvePointsSchema.default(identity),
    blue: curvePointsSchema.default(identity),
    hsl: z
      .array(mixer)
      .length(8)
      .default(() => Array.from({ length: 8 }, (): [number, number, number] => [0, 0, 0])),
    gradeShadows: grade.default([225, 0]),
    gradeMidtones: grade.default([35, 0]),
    gradeHighlights: grade.default([45, 0]),
    balance: strength.default(0),
    denoise: percent.default(0),
    colorNoise: percent.default(0),
    sharpness: percent.default(0),
    edgeMasking: percent.default(0),
    aiDenoise: percent.default(0),
    masks: z
      .array(rawMaskSchema)
      .max(16)
      .refine(
        (ms) =>
          ms.reduce(
            (n, m) =>
              n +
              ('strokes' in m.geometry ? m.geometry.strokes.reduce((sum, s) => sum + s.points.length, 0) : 0),
            0,
          ) <= 4096,
        '画笔点数超过 4096',
      )
      .default([]),
    // Normalized crop on the oriented original, before quarter turns.
    crop: z
      .tuple([unit, unit, unit, unit])
      .refine(([x, y, w, h]) => w >= 0.01 && h >= 0.01 && x + w <= 1.000001 && y + h <= 1.000001)
      .default([0, 0, 1, 1]),
    turns: z.number().int().min(0).max(3).default(0),
  })
  .strict();
export const rawSourceSchema = z
  .object({
    version: z.literal(1),
    sourceId: z.string().uuid(),
    params: rawParamsSchema,
  })
  .strict();
export type RawParams = z.infer<typeof rawParamsSchema>;
export type RawSource = z.infer<typeof rawSourceSchema>;
