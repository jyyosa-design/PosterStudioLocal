import { curvePointsSchema } from './adjustments.js';
import { z } from 'zod';

const field = {
  key: z
    .string()
    .regex(/^[a-zA-Z][a-zA-Z0-9_]{0,39}$/)
    .refine((k) => !['constructor', 'prototype'].includes(k)),
  label: z.string().trim().min(1).max(48),
  group: z.string().max(32).optional(),
};
const number = z.number().finite().min(-1e6).max(1e6);
const control = z.discriminatedUnion('type', [
  z
    .object({
      ...field,
      type: z.literal('slider'),
      min: number,
      max: number,
      step: number.positive(),
      value: number,
      unit: z.string().max(8).optional(),
    })
    .strict(),
  z.object({ ...field, type: z.literal('color'), value: z.string().regex(/^#[a-f0-9]{6}$/i) }).strict(),
  z.object({ ...field, type: z.literal('switch'), value: z.boolean() }).strict(),
  z
    .object({
      ...field,
      type: z.literal('select'),
      value: z.string(),
      options: z.array(z.string().min(1).max(48)).min(2).max(24),
    })
    .strict(),
  z.object({ ...field, type: z.literal('text'), value: z.string().max(500) }).strict(),
  z.object({ ...field, type: z.literal('curve'), value: curvePointsSchema }).strict(),
  z
    .object({
      ...field,
      type: z.literal('point'),
      value: z.tuple([number.min(0).max(1), number.min(0).max(1)]),
    })
    .strict(),
]);

// Pure data. Opening, rendering, exporting or validating a document must never run the program.
export const programSchema = z
  .object({
    version: z.literal(1),
    name: z.string().trim().min(1).max(64),
    kind: z.enum(['draw', 'edit', 'pixels']),
    panel: z.enum(['sidebar', 'floating', 'fullscreen']),
    controls: z.array(control).max(32),
    html: z.string().max(48000).optional(),
    wgsl: z.string().trim().min(1).max(3000).optional(),
    code: z.string().trim().min(1).max(24000),
  })
  .strict()
  .superRefine(({ controls, wgsl, kind }, ctx) => {
    if (wgsl && kind !== 'pixels') ctx.addIssue({ code: 'custom', message: 'WGSL 仅适用于像素工具' });
    const keys = new Set<string>();
    for (const c of controls) {
      if (
        keys.has(c.key) ||
        (c.type === 'slider' &&
          (c.min >= c.max || c.value < c.min || c.value > c.max || c.step > c.max - c.min)) ||
        (c.type === 'select' &&
          (!c.options.includes(c.value) || new Set(c.options).size !== c.options.length))
      )
        ctx.addIssue({ code: 'custom', message: '控件名称重复或参数超出范围' });
      keys.add(c.key);
    }
  });
export type Program = z.infer<typeof programSchema>;

// A proposed definition may add controls or narrow their valid domains. Never
// coerce values across types. Validate the merged definition as a whole.
export function updateProgram(previous: Program | undefined, proposed: Program) {
  const notes: string[] = [];
  let preserved = false;
  if (!previous) return {program: proposed, notes, preserved};
  if (previous.kind !== proposed.kind)
    return {program: proposed, notes: ['应用将替换原工具和全部参数'], preserved};
  const old = new Map(previous.controls.map(c => [c.key, c]));
  const controls = proposed.controls.map(field => {
    const prior = old.get(field.key);
    if (!prior) {
      notes.push('新增 · ' + field.label);
      return field;
    }
    old.delete(field.key);
    const same = field.type === prior.type;
    const value = JSON.stringify(prior.value);
    const replacement = JSON.stringify(field.value);
    if (same && value === replacement) return field;
    const merged = { ...field, value: prior.value };
    if (same && programSchema.safeParse({...proposed, controls:[merged]}).success) {
      notes.push('保留 · ' + field.label + ' ' + value + '（提议 ' + replacement + '）');
      preserved = true;
      return merged;
    }
    notes.push((same ? '范围变化' : '类型变化') + ' · ' + field.label + ' ' + value + ' → ' + replacement);
    return field;
  });
  for (const c of old.values()) notes.push('移除 · ' + c.label + ' ' + JSON.stringify(c.value));
  return {program: programSchema.parse({...proposed, controls}), notes, preserved};
}
