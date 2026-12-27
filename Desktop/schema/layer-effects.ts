import { z } from 'zod';
import { colorSchema, gradientFillSchema } from './primitives.js';

const unit = z.number().finite().min(0).max(1);
const angle = z.number().finite().min(-360).max(360);
const distance = z.number().finite().min(0).max(250);
const radius = z.number().finite().min(0).max(120);
const toggle = { enabled: z.boolean().default(true) };
const paint = { ...toggle, color: colorSchema.default('#ffffff'), opacity: unit.default(1) };
const shadow = z
  .object({
    ...paint,
    color: colorSchema.default('#000000'),
    opacity: unit.default(0.55),
    blur: radius.default(16),
    distance: distance.default(10),
    angle: angle.default(90),
  })
  .strict();
const glow = z.object({ ...paint, blur: radius.default(18), opacity: unit.default(0.85) }).strict();
const channels = {
  stroke: z.object({ ...paint, size: radius.default(3) }).strict(),
  bevel: z
    .object({
      ...toggle,
      size: radius.default(4),
      angle: angle.default(-60),
      highlight: colorSchema.default('#ffffff'),
      shade: colorSchema.default('#361809'),
      strength: unit.default(0.8),
    })
    .strict(),
  extrude: z
    .object({
      ...paint,
      color: colorSchema.default('#732c15'),
      depth: radius.default(8),
      angle: angle.default(80),
    })
    .strict(),
  innerShadow: shadow,
  innerGlow: glow,
  colorOverlay: z.object({ ...paint, color: colorSchema.default('#ff633e') }).strict(),
  gradientOverlay: gradientFillSchema
    .extend({
      ...toggle,
      opacity: unit.default(1),
      angle: angle.default(90),
      type: z.enum(['linear', 'radial']).default('linear'),
      stops: gradientFillSchema.shape.stops.default([
        { offset: 0, color: '#fff1b0' },
        { offset: 1, color: '#f28218' },
      ]),
    })
    .strict(),
  outerGlow: glow,
  dropShadow: shadow,
};
export type EffectKey = keyof typeof channels;
export const effectKeys = Object.keys(channels) as EffectKey[];
export const effectLabels: Record<EffectKey, string> = {
  stroke: '描边',
  bevel: '斜面和浮雕',
  extrude: '立体厚度',
  innerShadow: '内阴影',
  innerGlow: '内发光',
  colorOverlay: '颜色叠加',
  gradientOverlay: '渐变叠加',
  outerGlow: '外发光',
  dropShadow: '投影',
};
// Keep document channels complete. Operation inputs are sparse, so changing one
// parameter never resets other parameters to their defaults.
export const layerEffectsSchema = z
  .object({
    ...toggle,
    stroke: channels.stroke.optional(),
    bevel: channels.bevel.optional(),
    extrude: channels.extrude.optional(),
    innerShadow: shadow.optional(),
    innerGlow: glow.optional(),
    colorOverlay: channels.colorOverlay.optional(),
    gradientOverlay: channels.gradientOverlay.optional(),
    outerGlow: glow.optional(),
    dropShadow: shadow.optional(),
  })
  .strict();
export const effectsPatchSchema = z
  .object({
    enabled: z.boolean().optional(),
    stroke: channels.stroke.partial().optional(),
    bevel: channels.bevel.partial().optional(),
    extrude: channels.extrude.partial().optional(),
    innerShadow: shadow.partial().optional(),
    innerGlow: glow.partial().optional(),
    colorOverlay: channels.colorOverlay.partial().optional(),
    gradientOverlay: channels.gradientOverlay.partial().optional(),
    outerGlow: glow.partial().optional(),
    dropShadow: shadow.partial().optional(),
  })
  .strict();
export type LayerEffects = z.infer<typeof layerEffectsSchema>;
export type EffectsPatch = z.infer<typeof effectsPatchSchema>;

export function mergeEffects(base: LayerEffects | undefined, patch: EffectsPatch): LayerEffects {
  const merged: Record<string, unknown> = { ...base, enabled: patch.enabled ?? base?.enabled ?? true };
  for (const key of effectKeys) {
    if (patch[key]) merged[key] = { ...base?.[key], ...patch[key] };
  }
  return layerEffectsSchema.parse(merged);
}
export function hasActiveEffects(fx?: LayerEffects) {
  return !!fx?.enabled && effectKeys.some((key) => fx[key]?.enabled);
}
export const fadeMaskSchema = z
  .object({
    ...toggle,
    type: z.enum(['linear', 'radial']).default('linear'),
    angle: angle.default(90),
    start: unit.default(0.25),
    end: unit.default(1),
    invert: z.boolean().default(false),
  })
  .strict()
  .refine((m) => m.start < m.end, '蒙版起点必须小于终点');
export type FadeMask = z.infer<typeof fadeMaskSchema>;

export const effectPresetSchema = z
  .object({
    id: z.string().trim().min(1).max(100),
    name: z.string().trim().min(1).max(40),
    effects: layerEffectsSchema,
  })
  .strict();
export type EffectPreset = z.infer<typeof effectPresetSchema>;
export const MAX_EFFECT_PRESETS = 40;
function preset(id: string, name: string, patch: EffectsPatch): EffectPreset {
  return { id, name, effects: mergeEffects(undefined, patch) };
}
function gradient(...colors: string[]) {
  return { stops: colors.map((color, i) => ({ color, offset: i / (colors.length - 1) })) };
}
export const builtInEffectPresets = [
  preset('luxury_gold_3d', '鎏金立体', {
    gradientOverlay: gradient('#fff5c3', '#edab34', '#fff5af', '#a34b0b', '#ffc250', '#fff2a4'),
    stroke: { color: '#853808', size: 2 },
    bevel: { size: 3, strength: 0.85 },
    extrude: { depth: 7, angle: 82, color: '#7b3509' },
    dropShadow: { color: '#351304', opacity: 0.48, distance: 12, blur: 12 },
  }),
  preset('cool_chrome', '镜面银', {
    gradientOverlay: gradient('#738095', '#f9ffff', '#a9c0d1', '#34415a', '#c3d5f1', '#ffffff'),
    bevel: { size: 3, shade: '#1b2742' },
    stroke: { size: 1, color: '#effaff' },
    dropShadow: { blur: 9, distance: 6 },
  }),
  preset('neon_ice', '极光霓虹', {
    colorOverlay: { color: '#edffff' },
    stroke: { color: '#36f7ff', size: 2 },
    outerGlow: { color: '#00d5ff', blur: 22 },
    dropShadow: { color: '#206aff', blur: 42, distance: 0, opacity: 1 },
  }),
  preset('pop_sticker', '撞色贴纸', {
    stroke: { size: 6 },
    extrude: { color: '#292039', depth: 12, angle: 52 },
    dropShadow: { distance: 14, blur: 8, opacity: 0.32 },
  }),
  preset('candy', '莓果软糖', {
    gradientOverlay: gradient('#fff1e9', '#ff84b4', '#fe3570'),
    innerGlow: { blur: 10, opacity: 0.72 },
    bevel: { size: 6, shade: '#bd0b45' },
    extrude: { depth: 4, color: '#be174b' },
    dropShadow: { color: '#910036', blur: 16, opacity: 0.35 },
  }),
  preset('paper_lift', '柔光悬浮', {
    dropShadow: { color: '#15172d', opacity: 0.34, blur: 30, distance: 16, angle: 75 },
  }),
] as const;
