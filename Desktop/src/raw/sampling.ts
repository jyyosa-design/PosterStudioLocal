import type { RawParams } from '@poster/design-schema';
import type { Format, PreviewRegion } from './engine';

export type SourcePixels = {
  data: Uint16Array | Uint8ClampedArray;
  channels: number;
  width: number;
  height: number;
};
const linear = Uint16Array.from({ length: 256 }, (_, x) => {
  const n = x / 255;
  return Math.round(65535 * (n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4));
});

export function layout(
  source: Pick<SourcePixels, 'width' | 'height'>,
  params: RawParams,
  format: Format,
  previewEdge = 1920,
) {
  const [x, y, cw, ch] = params.crop;
  const sw = Math.max(1, Math.round(cw * source.width)),
    sh = Math.max(1, Math.round(ch * source.height));
  const left = Math.min(source.width - sw, Math.round(x * source.width)),
    top = Math.min(source.height - sh, Math.round(y * source.height));
  const edge =
    format === 'thumbnail' ? 480 : format === 'preview' ? previewEdge : format === 'design' ? 8000 : Infinity;
  const budget = format === 'design' ? 24_000_000 : Infinity;
  const scale = Math.min(1, edge / Math.max(sw, sh), Math.sqrt(budget / (sw * sh)));
  let columns = Math.max(1, Math.round(sw * scale)),
    rows = Math.max(1, Math.round(sh * scale));
  if (columns * rows > budget) {
    if (columns >= rows) columns = Math.floor(budget / rows);
    else rows = Math.floor(budget / columns);
  }
  const turns = params.turns,
    rotated = !!(turns % 2);
  return {
    sw,
    sh,
    columns,
    rows,
    left,
    top,
    turns,
    rotated,
    width: rotated ? rows : columns,
    height: rotated ? columns : rows,
  };
}
type Layout = ReturnType<typeof layout>;

// The area of an output pixel can span multiple source pixels. Precompute
// their overlaps once per axis. A 1:1 crop has an exact integer mapping.
function axis(count: number, size: number, start: number, stride: number, reverse: boolean) {
  return Array.from({ length: count }, (_, i) => {
    const j = reverse ? count - 1 - i : i;
    const lo = j * size,
      hi = lo + size,
      first = Math.floor(lo / count),
      end = Math.ceil(hi / count);
    const weights = new Float64Array(end - first);
    for (let k = first; k < end; k++) {
      weights[k - first] = (Math.min(hi, (k + 1) * count) - Math.max(lo, k * count)) / size;
    }
    return { offset: (start + first) * stride, weights };
  });
}

export function sampler(source: SourcePixels, shape: Layout, region?: PreviewRegion, draft = false) {
  const { data, channels } = source;
  const { left, top, sw, sh, columns, rows, turns, rotated } = shape;
  const { x: originX, y: originY, width } = region ?? { x: 0, y: 0, width: shape.width };
  const stride = source.width * channels;
  const rgba = data instanceof Uint8ClampedArray;
  const green = channels === 1 ? 0 : 1, blue = channels === 1 ? 0 : 2;
  const flipX = turns === 2 || turns === 3, flipY = turns === 1 || turns === 2;
  // Integer crops and transient samples need only one source address per axis.
  // The centre of the covered texels is the same one used by the area sampler.
  if (draft || (sw === columns && sh === rows)) {
    function positions(n: number, size: number, start: number, step: number, flip: boolean) {
      const offsets = new Int32Array(n);
      for (let i = 0; i < n; i++) {
        const first = Math.floor(i * size / n), end = Math.ceil((i + 1) * size / n);
        offsets[flip ? n - 1 - i : i] = (start + ((first + end) >> 1)) * step;
      }
      return offsets;
    }
    const xs = positions(columns, sw, left, channels, flipX);
    const ys = positions(rows, sh, top, stride, flipY);
    const across = rotated ? ys : xs, down = rotated ? xs : ys;
    return (row: number, count: number) => {
      const out = new Uint16Array(count * width * 4);
      let i = 0;
      for (let y = originY + row; y < originY + row + count; y++) {
        const base = down[y];
        for (let x = originX; x < originX + width; x++) {
          const k = base + across[x];
          out[i++] = rgba ? linear[data[k]] : data[k];
          out[i++] = rgba ? linear[data[k + 1]] : data[k + green];
          out[i++] = rgba ? linear[data[k + 2]] : data[k + blue];
          out[i++] = rgba ? data[k + 3] * 257 : 65535;
        }
      }
      return out;
    };
  }
  const xs = axis(columns, sw, left, channels, flipX);
  const ys = axis(rows, sh, top, stride, flipY);
  return (row: number, count: number) => {
    const out = new Uint16Array(count * width * 4);
    let i = 0;
    for (let y = originY + row; y < originY + row + count; y++) {
      for (let x = originX; x < originX + width; x++) {
        const u = xs[rotated ? y : x], v = ys[rotated ? x : y];
        const start = u.offset + v.offset;
        // Premultiply in linear light to keep transparent borders free of halos.
        let r = 0,
          g = 0,
          b = 0,
          alpha = 0;
        for (let dy = 0; dy < v.weights.length; dy++) {
          for (let dx = 0; dx < u.weights.length; dx++) {
            const k = start + stride * dy + channels * dx;
            const a = v.weights[dy] * u.weights[dx] * (rgba ? data[k + 3] / 255 : 1);
            alpha += a;
            r += a * (rgba ? linear[data[k]] : data[k]);
            g += a * (rgba ? linear[data[k + 1]] : data[k + green]);
            b += a * (rgba ? linear[data[k + 2]] : data[k + blue]);
          }
        }
        const weight = alpha || 1;
        out[i++] = Math.round(r / weight);
        out[i++] = Math.round(g / weight);
        out[i++] = Math.round(b / weight);
        out[i++] = Math.round(65535 * alpha);
      }
    }
    return out;
  };
}
