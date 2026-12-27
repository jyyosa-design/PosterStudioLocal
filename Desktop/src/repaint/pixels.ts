import { elementDefaults, type DesignDocument, type DesignElement } from '@poster/design-schema';
import { sampleLayer } from '../canvas/analysis';
import { useEditor } from '../stores/editorStore';
import { pathTo } from '../stores/layerTree';
import { upload } from '../services/api';
export type Tool = 'ellipse' | 'rect' | 'brush' | 'erase' | 'lasso';
export type Stroke = { tool: Tool; points: [number, number][]; size: number };
export type Surface = HTMLCanvasElement;
function canvas(w: number, h = w) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}
function context(c: Surface) {
  return c.getContext('2d', { willReadFrequently: true })!;
}
export async function photo(image: DesignElement) {
  const limit = Math.min(
    4096,
    Math.sqrt(12e6 / (image.width * image.height)) * Math.max(image.width, image.height),
  );
  return sampleLayer({ ...image, shadow: undefined, layerEffects: undefined }, limit);
}
export function paint(c: Surface, strokes: Stroke[]) {
  const ctx = context(c);
  ctx.clearRect(0, 0, c.width, c.height);
  ctx.lineJoin = ctx.lineCap = 'round';
  ctx.fillStyle = ctx.strokeStyle = '#ff5029';
  for (const { tool, points, size } of strokes) {
    ctx.globalCompositeOperation = tool === 'erase' ? 'destination-out' : 'source-over';
    const [x, y] = points[0],
      [u, v] = points.at(-1)!;
    if (tool === 'ellipse') {
      ctx.beginPath();
      ctx.ellipse((x + u) / 2, (y + v) / 2, Math.abs(u - x) / 2, Math.abs(v - y) / 2, 0, 0, Math.PI * 2);
      ctx.fill();
    } else if (tool === 'rect') ctx.fillRect(x, y, u - x, v - y);
    else {
      ctx.beginPath();
      ctx.moveTo(x, y);
      for (const p of points) ctx.lineTo(...p);
      if (tool === 'lasso') ctx.fill();
      else if (points.length === 1) {
        ctx.arc(x, y, size / 2, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.lineWidth = size;
        ctx.stroke();
      }
    }
  }
  ctx.globalCompositeOperation = 'source-over';
}
export function prepare(source: Surface, mask: Surface) {
  const { width: w, height: h } = mask;
  const pixels = context(mask).getImageData(0, 0, w, h).data;
  let left = w,
    top = h,
    right = 0,
    bottom = 0;
  for (let i = 3, j = 0; i < pixels.length; i += 4, j++)
    if (pixels[i] >= 128) {
      const x = j % w,
        y = Math.floor(j / w);
      left = Math.min(left, x);
      right = Math.max(right, x + 1);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y + 1);
    }
  if (right <= left || bottom <= top) throw Error('请先在照片上绘制选区');
  const width = right - left,
    height = bottom - top;
  const side = Math.min(Math.max(w, h), Math.max(96, Math.ceil(Math.max(width, height) * 1.45)));
  const center = (start: number, end: number, limit: number) =>
    Math.floor(
      side > limit ? (limit - side) / 2 : Math.max(0, Math.min(limit - side, (start + end - side) / 2)),
    );
  const x = center(left, right, w),
    y = center(top, bottom, h);
  const n = side <= 1024 ? 1024 : 1536;
  const local = canvas(n),
    binary = canvas(n);
  for (const [dest, src] of [
    [local, source],
    [binary, mask],
  ] as const) {
    const ctx = context(dest);
    ctx.imageSmoothingEnabled = src === source;
    ctx.drawImage(src, (-x * n) / side, (-y * n) / side, (w * n) / side, (h * n) / side);
  }
  const ctx = context(binary),
    img = ctx.getImageData(0, 0, n, n);
  for (let i = 0; i < img.data.length; i += 4) {
    img.data[i] = img.data[i + 1] = img.data[i + 2] = img.data[i + 3] >= 128 ? 255 : 0;
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return {
    local,
    binary,
    x,
    y,
    side,
    left,
    top,
    width,
    height,
    w,
    h,
    alpha: context(mask).getImageData(left, top, width, height),
  };
}
export type Frame = ReturnType<typeof prepare>;

// Two-pass distance to the closest unselected pixel. Feather grows strictly inward, including around holes.
export function composite(
  frame: Frame,
  result: HTMLImageElement,
  source: Surface,
  feather: number,
  blur = 0,
) {
  const { left, top, width, height, x, y, side, alpha } = frame;
  const out = canvas(width, height),
    ctx = context(out);
  if (blur) ctx.filter = 'blur(' + blur + 'px)';
  ctx.drawImage(result, x - left, y - top, side, side);
  const a = ctx.getImageData(0, 0, width, height),
    original = context(source).getImageData(left, top, width, height);
  const stride = width + 2,
    d = new Uint16Array(stride * (height + 2));
  for (let j = 0; j < height; j++)
    for (let i = 0; i < width; i++) {
      const k = (j + 1) * stride + i + 1;
      if (alpha.data[(j * width + i) * 4 + 3] >= 128) d[k] = 1 + Math.min(d[k - 1], d[k - stride]);
    }
  for (let j = height - 1; j >= 0; j--)
    for (let i = width - 1; i >= 0; i--) {
      const k = (j + 1) * stride + i + 1,
        b = (j * width + i) * 4 + 3;
      d[k] = Math.min(d[k], 1 + Math.min(d[k + 1], d[k + stride]));
      const t = Math.min(1, d[k] / (feather + 1));
      a.data[b] *= (original.data[b] / 255) * t * t * (3 - 2 * t);
    }
  ctx.putImageData(a, 0, 0);
  return out;
}
export function eligibility(base: DesignDocument, image: DesignElement) {
  const path = pathTo(base.elements, image.id),
    siblings = path.at(-2)?.children ?? base.elements;
  if (path.at(-1) !== image || path.some((e) => !e.editable || e.locked || !e.visible))
    return '请先显示并解锁图片及所在组';
  if (image.clipToBelow || siblings[siblings.indexOf(image) + 1]?.clipToBelow)
    return '请先解除剪贴关系，以免影响上方图层';
  return '';
}
export async function applyPatch(
  base: DesignDocument,
  image: DesignElement,
  f: Frame,
  patch: Surface,
  signal: AbortSignal,
) {
  const check = () => {
    signal.throwIfAborted();
    if (useEditor.getState().present !== base || eligibility(base, image))
      throw Error('图层已变化，请重新选择');
  };
  check();
  const file = await new Promise<File>((resolve, reject) =>
    patch.toBlob((blob) =>
      blob ? resolve(new File([blob], '局部重绘.png', { type: 'image/png' })) : reject(Error('图片编码失败')),
    ),
  );
  check();
  const asset = await upload(file, 'AI 局部重绘', 'personal');
  check();
  const dx = (f.left * image.width) / f.w,
    dy = (f.top * image.height) / f.h,
    rad = (image.rotation * Math.PI) / 180;
  const layer = elementDefaults('image', {
    name: '局部重绘 · ' + image.name.slice(0, 150),
    x: image.x + dx * Math.cos(rad) - dy * Math.sin(rad),
    y: image.y + dx * Math.sin(rad) + dy * Math.cos(rad),
    width: (image.width * f.width) / f.w,
    height: (image.height * f.height) / f.h,
    rotation: image.rotation,
    src: asset.url,
    assetId: asset.id,
    intrinsicWidth: asset.width,
    intrinsicHeight: asset.height,
    fit: 'cover',
    fill: 'transparent',
    opacity: image.opacity,
    blendMode: image.blendMode,
  });
  const store = useEditor.getState(),
    root = pathTo(base.elements, image.id)[0];
  store.update((doc) => {
    const path = pathTo(doc.elements, image.id),
      siblings = path.at(-2)?.children ?? doc.elements;
    siblings.splice(siblings.indexOf(path.at(-1)!) + 1, 0, layer);
  });
  if (root.id === image.id) store.select([layer.id]);
  else store.select([root.id], layer.id);
}
