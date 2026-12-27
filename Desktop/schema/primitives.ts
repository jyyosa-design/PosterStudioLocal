import {z} from 'zod';

export type BlendMode = z.infer<typeof blendModeSchema>;
export interface GradientStop { offset: number; color: string; }
export interface ShapeGradientFill { type: 'linear' | 'radial'; angle?: number; stops: GradientStop[]; }
export interface ImageEffects { temperature?:number; highlights?:number; shadows?:number; hue?: number; grayscale?: number; sepia?: number; blur?: number; brightness?: number; contrast?: number; saturation?: number; tintColor?: string; tintOpacity?: number; }
export interface DesignPoint { x: number; y: number; }

export const colorSchema = z.string().regex(/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$|^transparent$/);
const num = z.number().finite();

export const blendModeSchema = z.enum(['normal', 'multiply', 'screen', 'overlay', 'soft-light', 'lighten', 'darken',
 'color-burn', 'color-dodge', 'hard-light', 'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity']);

export const gradientFillSchema = z.object({
  type: z.enum(['linear', 'radial']),
  angle: num
    .min(-360)
    .max(360)
    .describe('Canvas clockwise degrees: 0 = left-to-right, 90 = top-to-bottom (default), 180 = right-to-left, -90/270 = bottom-to-top')
    .optional(),
  stops: z.array(z.object({ offset: num.min(0).max(1), color: colorSchema })).min(2).max(8),
});

export const imageEffectsSchema = z.object({
  temperature: num.min(-1).max(1).optional(),
  highlights: num.min(-1).max(1).optional(),
  shadows: num.min(-1).max(1).optional(),
  hue: num.min(-180).max(180).optional(),
  grayscale: num.min(0).max(1).optional(),
  sepia: num.min(0).max(1).optional(),
  blur: num.min(0).max(100).optional(),
  brightness: num.min(-1).max(1).optional(),
  contrast: num.min(-1).max(1).optional(),
  saturation: num.min(-1).max(1).optional(),
  tintColor: colorSchema.optional(),
  tintOpacity: num.min(0).max(1).optional(),
});

export const pointsSchema = z.array(z.object({ x: num.min(0).max(1), y: num.min(0).max(1) })).min(3).max(32).superRefine((points, c) => {
  const area = Math.abs(points.reduce((sum, p, i) => {
    const q = points[(i + 1) % points.length];
    return sum + p.x * q.y - q.x * p.y;
  }, 0)) / 2;
  if (area < 0.000001) c.addIssue({ code: 'custom', message: '多边形不能退化为直线或点' });
});
