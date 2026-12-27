import { z } from 'zod';

// Portable files bind by name, never by path on the recipient's computer.
// Keep independent of the document schema and the transport.
const id = z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/);
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const dimension = z.number().int().min(64).max(8000);
const n = z.number().finite();
const layer = {
  id,
  name: z.string().trim().min(1).max(150).optional(),
  frame: z.tuple([n, n, n.positive(), n.positive()]),
  opacity: n.min(0).max(1).optional(),
  rotation: n.optional(),
};
export const creationManifest = z
  .object({
    format: z.literal('poster.creation/1'),
    name: z.string().trim().min(1).max(80).optional(),
    canvas: z
      .object({
        width: dimension,
        height: dimension,
        unit: z.literal('px').default('px'),
        background: z.union([color, z.literal('transparent')]).default('transparent'),
      })
      .strict(),
    assets: z
      .array(
        z
          .object({
            id,
            file: z
              .string()
              .regex(/^(?:files\/)?[^.\/\\:\x00-\x1f][^\/\\:\x00-\x1f]{0,110}\.(?:png|jpe?g|webp)$/i),
            role: z.enum(['subject', 'image', 'background', 'effect', 'alpha']).optional(),
            sourceLabel: z.string().trim().min(1).max(80).optional(),
            source: id.optional(),
            space: z.enum(['source', 'canvas']).optional(),
            encoding: z.enum(['gray8', 'rgba8']).optional(),
            sha256: z
              .string()
              .regex(/^[0-9a-f]{64}$/)
              .optional(),
          })
          .strict(),
      )
      .max(32),
    layers: z
      .array(
        z.discriminatedUnion('type', [
          z
            .object({
              ...layer,
              type: z.literal('image'),
              source: id,
              maskRef: id.optional(),
              fit: z.enum(['cover', 'contain']).default('contain'),
            })
            .strict(),
          z
            .object({
              ...layer,
              type: z.literal('text'),
              text: z.string().min(1).max(5000),
              fontSize: n.min(1).max(2000),
              fill: color.default('#17191c'),
              fontWeight: n.int().min(100).max(900).optional(),
              letterSpacing: n.optional(),
              textAlign: z.enum(['left', 'center', 'right']).optional(),
            })
            .strict(),
        ]),
      )
      .min(1)
      .max(200),
  })
  .strict()
  .superRefine((doc, ctx) => {
    const fail = (message: string) => ctx.addIssue({ code: 'custom', message });
    if (doc.canvas.width * doc.canvas.height > 24_000_000) fail('画板超过 2400 万像素');
    const assets = new Map(doc.assets.map((item) => [item.id, item]));
    if (assets.size !== doc.assets.length || new Set(doc.layers.map((e) => e.id)).size !== doc.layers.length)
      fail('清单中的素材或图层编号重复');
    if (new Set(doc.assets.map((e) => e.file.split('/').pop()!.toLowerCase())).size !== assets.size)
      fail('文件名必须唯一');
    for (const e of doc.layers) {
      if (e.type !== 'image') continue;
      const src = assets.get(e.source);
      if (!src || src.role === 'alpha' || src.encoding === 'gray8') fail('图层 ' + e.id + ' 缺少图片');
      if (e.maskRef) {
        const mask = assets.get(e.maskRef);
        if (
          !mask ||
          mask.role !== 'alpha' ||
          mask.encoding !== 'gray8' ||
          mask.source !== e.source ||
          mask.space !== 'source'
        )
          fail('图层 ' + e.id + ' 需要与原片绑定的 gray8 蒙版');
      }
    }
  });
