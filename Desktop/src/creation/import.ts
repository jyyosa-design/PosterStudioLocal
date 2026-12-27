import {
  blankDesign,
  creationManifest,
  elementDefaults,
  parseDesign,
  type DesignDocument,
} from '@poster/design-schema';
import { CreationAssets } from './assets';
import { sourceMask } from './masks';

export async function readArtwork(files: File[], assets: CreationAssets, base?: DesignDocument) {
  if (!files.length || files.length > 33) throw Error('请选择单张作品，或一个 JSON 清单及其图片');
  const manifest = files.find((f) => /\.json$/i.test(f.name));
  const doc = base ? structuredClone(base) : undefined;
  if (!manifest) {
    if (files.length !== 1) throw Error('同时导入多张图片时，请附上分层作品清单');
    const file = files[0];
    const { assetId, width: w, height: h } = await assets.stage(file, file.name, undefined, '本地成图');
    const scale = Math.min(1, 8000 / w, 8000 / h, Math.sqrt(24_000_000 / (w * h)));
    const design = doc ?? blankDesign(Math.max(64, Math.floor(w * scale)), Math.max(64, Math.floor(h * scale)));
    if (!doc) design.canvas.background = 'transparent';
    const { width, height } = design.canvas;
    design.elements.push(
      elementDefaults('image', {
        name: file.name.slice(0, 150),
        x: 0,
        y: 0,
        width,
        height,
        assetId,
        src: '/api/assets/' + assetId + '/file',
        intrinsicWidth: w,
        intrinsicHeight: h,
        fit: 'contain',
      }),
    );
    return {
      design: parseDesign(design),
      name: file.name.replace(/\.[^.]+$/, '').slice(0, 80) || '导入作品',
      description: '原图 ' + w + ' × ' + h + ' px · 单张合成图，保留原始文件',
    };
  }
  if (manifest.size > 512000) throw Error('作品清单超过 512 KB');
  const parsed = creationManifest.safeParse(JSON.parse(await manifest.text()));
  if (!parsed.success)
    throw Error('清单错误 · ' + parsed.error.issues[0].path.join('.') + ' ' + parsed.error.issues[0].message);
  const spec = parsed.data,
    { width, height, background } = spec.canvas;
  if (doc && (doc.canvas.width !== width || doc.canvas.height !== height))
    throw Error('画板尺寸不同，请在「我的设计」单独导入');
  const design = doc ?? blankDesign(width, height);
  if (!doc) design.canvas.background = background;
  else if (background !== 'transparent')
    throw Error('叠加到现有画板需要透明背景，请在「我的设计」导入带背景的作品');
  const mapping = new Map<string, Awaited<ReturnType<CreationAssets['stage']>>>();
  if (files.length !== spec.assets.length + 1) throw Error('请仅选清单及其引用的全部文件');
  for (const a of spec.assets) {
    const matches = files.filter((f) => f.name === a.file.split('/').pop());
    if (matches.length !== 1) throw Error('缺少或重复的文件 · ' + a.file);
    mapping.set(a.id, await assets.stage(matches[0], matches[0].name, a.sha256, a.sourceLabel));
  }
  const masks = new Map<string, Awaited<ReturnType<typeof sourceMask>>>();
  for (const item of spec.layers) {
    const {
      frame: [x, y, width, height],
      name,
      id,
      opacity = 1,
      rotation = 0,
    } = item;
    const box = { x, y, width, height, opacity, rotation, name: name ?? id };
    if (item.type === 'text') {
      const { text, fontSize, fill, fontWeight = 400, letterSpacing = 0, textAlign = 'left' } = item;
      design.elements.push(
        elementDefaults('text', { ...box, text, fontSize, fontWeight, fill, letterSpacing, textAlign }),
      );
    } else {
      const source = mapping.get(item.source)!;
      const image = elementDefaults('image', {
        ...box,
        assetId: source.assetId,
        src: '/api/assets/' + source.assetId + '/file',
        intrinsicWidth: source.width,
        intrinsicHeight: source.height,
        fit: item.fit,
      });
      if (item.maskRef) {
        if (!masks.has(item.maskRef))
          masks.set(item.maskRef, await sourceMask(assets, image, mapping.get(item.maskRef)!.assetId));
        image.brushMask = masks.get(item.maskRef);
      }
      design.elements.push(image);
    }
  }
  return {
    design: parseDesign(design),
    name: spec.name ?? '分层作品',
    description: spec.layers.length + ' 个图层 · ' + masks.size + ' 个原尺寸蒙版',
  };
}
