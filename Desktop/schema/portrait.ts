import { z } from 'zod';

// Coordinates always refer to the unflipped, uncropped source. No new image asset.
const unit = z.number().finite().min(0).max(1);
const amount = z.number().finite().min(0).max(100);
const polygon = z
  .array(z.tuple([unit, unit]))
  .min(3)
  .max(48);
const face = z
  .object({
    box: z.tuple([unit, unit, unit.min(0.001), unit.min(0.001)]),
    regions: z
      .object({
        oval: polygon,
        eyes: z.tuple([polygon, polygon]),
        brows: z.tuple([polygon, polygon]),
        irises: z.tuple([polygon, polygon]),
        lips: polygon,
      })
      .strict()
      .optional(),
  })
  .strict()
  .refine(({ box: [x, y, w, h] }) => x + w <= 1.000001 && y + h <= 1.000001, '人脸区域超出图片');
const stroke = z
  .object({
    tool: z.enum(['warp', 'left', 'cw', 'ccw', 'bloat', 'pucker', 'smooth', 'restore', 'freeze', 'thaw']),
    radius: unit.min(0.001).max(0.2),
    strength: unit,
    density: unit,
    points: z
      .array(z.tuple([unit, unit, unit]))
      .min(1)
      .max(2048),
  })
  .strict();
export type Stroke = z.infer<typeof stroke>;
export type PortraitFace = z.infer<typeof face>;
const strokes = z
  .array(stroke)
  .max(256)
  .superRefine((list, ctx) => {
    let points = 0,
      work = 0;
    for (const { points: path, radius } of list) {
      points += path.length;
      for (let i = 0; i < path.length; i++) {
        const a = path[i],
          b = path[i - 1] ?? a;
        work += (1 + Math.hypot(a[0] - b[0], a[1] - b[1]) / (radius * 0.2)) * (radius + 0.002) ** 2;
      }
    }
    if (points > 16000 || work > 12)
      ctx.addIssue({ code: 'custom', message: '液化笔触已达上限，请减少笔触或缩小画笔' });
  });
export const portraitSchema = z
  .object({
    face: face.optional(),
    protect: z.boolean().optional(),
    smooth: amount.optional(),
    even: amount.optional(),
    tone: amount.optional(),
    exposure: z.number().min(-1).max(1).optional(),
    eyes: amount.optional(),
    iris: amount.optional(),
    lips: amount.optional(),
    strokes: strokes.optional(),
  })
  .strict();
export type Portrait = z.infer<typeof portraitSchema>;
export const portraitLabels = {
  smooth: '保留纹理磨皮',
  even: '局部光影均衡',
  tone: '均匀肤色',
  exposure: '面部曝光',
  eyes: '眼部细节',
  iris: '虹膜提亮',
  lips: '唇色',
} as const;
export const cosPortrait = {
  smooth: 15,
  even: 20,
  tone: 15,
  exposure: 0.15,
  eyes: 12,
  iris: 10,
  lips: 5,
} as const;
