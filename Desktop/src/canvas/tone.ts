import {curveTable} from './curve';
export {curveTable} from './curve';
import {edgeField} from './edge';
import { affectsTone, type Adjustment, type ToneMask } from '@poster/design-schema';

const clamp = (n: number) => Math.min(1, Math.max(0, n));
const byte = (n: number) => Math.max(0, Math.min(255, n));
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const luma = (r: number, g: number, b: number) => r * 0.2126 + g * 0.7152 + b * 0.0722;

type Transform = (r: number, g: number, b: number, l: number, out: Float32Array) => void;
export function tables(a: Adjustment) {
  if (a.kind === 'balance' || a.kind === 'gradient' || a.kind === 'hsl') return;
  const values =
    a.kind === 'curves'
      ? curveTable(a.points)
      : Uint8ClampedArray.from({ length: 256 }, (_, x) =>
          a.kind === 'exposure'
            ? x * 2 ** a.stops
            : a.output[0] +
              (a.output[1] - a.output[0]) *
                clamp((x - a.input[0]) / (a.input[1] - a.input[0])) ** (1 / a.gamma),
        );
  const identity = Uint8ClampedArray.from({ length: 256 }, (_, i) => i);
  return ['red', 'green', 'blue'].map((c) =>
    a.kind === 'exposure' || a.channel === 'rgb' || a.channel === c ? values : identity,
  );
}
function transform(a: Adjustment): Transform {
  const lut = tables(a);
  if (lut)
    return (r, g, b, l, o) => {
      o[0] = lut[0][r];
      o[1] = lut[1][g];
      o[2] = lut[2][b];
    };
  if (a.kind === 'gradient') {
    const dark = rgb(a.dark),
      light = rgb(a.light);
    return (r, g, b, l, o) => {
      for (let i = 0; i < 3; i++) o[i] = dark[i] + ((light[i] - dark[i]) * l) / 255;
    };
  }
  if (a.kind === 'balance') {
    const shifts = [0, 1, 2].map((i) =>
      Float32Array.from({ length: 256 }, (_, v) => {
        const s = clamp(1 - v / 128),
          h = clamp(v / 127 - 128 / 127);
        return s * a.shadows[i] + (1 - s - h) * a.midtones[i] + h * a.highlights[i];
      }),
    );
    return (r, g, b, l, o) => {
      const k = Math.round(l),
        x = shifts[0][k],
        y = shifts[1][k],
        z = shifts[2][k],
        d = a.preserveLight ? luma(x, y, z) : 0;
      o[0] = r + x - d;
      o[1] = g + y - d;
      o[2] = b + z - d;
    };
  }
  if (a.kind !== 'hsl') throw Error('未知调整');
  return (r, g, b, lum, o) => {
    const hi = Math.max(r, g, b),
      lo = Math.min(r, g, b),
      d = hi - lo;
    const h =
      (6 +
        a.hue / 60 +
        (d === 0 ? 0 : hi === r ? (g - b) / d : hi === g ? 2 + (b - r) / d : 4 + (r - g) / d)) %
      6;
    const light = (hi + lo) / 510;
    const s = d ? clamp((d / (255 - Math.abs(hi + lo - 255))) * (1 + a.saturation / 100)) : 0;
    const l = light + (a.lightness / 100) * (a.lightness > 0 ? 1 - light : light);
    for (let i = 0; i < 3; i++) {
      const k = (h + 6 - 2 * i) % 6;
      o[i] = 255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 1, 5 - k, 1)));
    }
  };
}
function smooth(n: number) {
  const v = clamp(n);
  return v * v * (3 - 2 * v);
}
export function maskWeight(m: ToneMask, edge?:ReturnType<typeof edgeField>) {
  const color = m.color && rgb(m.color.target),
    f = Math.max(0.001, m.feather ?? 0.25);
  return (x: number, y: number, l: number, r: number, g: number, b: number, paint = 1) => {
    let v = paint;
    if(m.edge)v*=edge?.(x,y,m.edge)??0;
    if (m.region) {
      const { center: c, radius: s } = m.region;
      v *= smooth((1 - Math.sqrt(((x - c[0]) / s[0]) ** 2 + ((y - c[1]) / s[1]) ** 2)) / f);
    }
    if (m.luminance) {
      const [low, high] = m.luminance,
        w = f * (high - low) * 0.5;
      if (low > 0) v *= smooth((l - low) / w);
      if (high < 255) v *= smooth((high - l) / w);
    }
    if (color && m.color) {
      const distance = Math.sqrt((r - color[0]) ** 2 + (g - color[1]) ** 2 + (b - color[2]) ** 2) / 442;
      v *= smooth((1 - distance / m.color.tolerance) / f);
    }
    return 1 - (1 - (m.invert ? 1 - v : v)) * (m.density ?? 1);
  };
}
export function drawStrokes(ctx: CanvasRenderingContext2D, m: ToneMask, w: number, h: number) {
  ctx.lineCap = ctx.lineJoin = 'round';
  if (m.strokes?.[0]?.erase) ctx.fillRect(0, 0, w, h);
  for (const s of m.strokes ?? []) {
    ctx.globalCompositeOperation = s.erase ? 'destination-out' : 'source-over';
    ctx.lineWidth = s.size * Math.min(w, h);
    ctx.beginPath();
    for (const [x, y] of s.points) ctx.lineTo(x * w, y * h);
    if (s.points.length === 1) ctx.lineTo(s.points[0][0] * w + 0.01, s.points[0][1] * h);
    ctx.stroke();
  }
}
export function compileAdjustment(a: Adjustment,edge?:ReturnType<typeof edgeField>) {
  const map = transform(a),
    out = new Float32Array(3),
    mask = a.mask && maskWeight(a.mask,edge);
  return (pixels: Uint8ClampedArray, w: number, h: number, top: number, paint?: Uint8ClampedArray) => {
    for (let i = 0; i < pixels.length; i += 4) {
      if (!pixels[i + 3]) continue;
      const r = pixels[i],
        g = pixels[i + 1],
        b = pixels[i + 2],
        l = luma(r, g, b);
      const mix =
        (a.opacity ?? 1) *
        (mask
          ? mask(
              (((i / 4) % w) + 0.5) / w,
              (top + Math.floor(i / 4 / w) + 0.5) / h,
              l,
              r,
              g,
              b,
              paint ? paint[i + 3] / 255 : 1,
            )
          : 1);
      if (!mix) continue;
      map(r, g, b, l, out);
      pixels[i] = r + (byte(out[0]) - r) * mix;
      pixels[i + 1] = g + (byte(out[1]) - g) * mix;
      pixels[i + 2] = b + (byte(out[2]) - b) * mix;
    }
  };
}
export function grade(
  ctx: CanvasRenderingContext2D,
  list: Adjustment[],
  x = 0,
  y = 0,
  w = ctx.canvas.width,
  h = ctx.canvas.height,
) {
  const steps = list.filter(affectsTone);
  if (!steps.length) return;
  const paint = document.createElement('canvas');
  const edge=steps.some(a=>a.mask?.edge)?edgeField(ctx.canvas,x,y,w,h):undefined;
  const maps = steps.map((a) => ({ a, run: compileAdjustment(a,edge) }));
  // Collapse channel-independent steps into one table. Keep the same canvas
  // backing as masked edits: a WebGL round trip changes downsampling in Chromium.
  let table: Uint8ClampedArray | undefined;
  if (steps.every((a) => !a.mask && ['levels', 'curves', 'exposure'].includes(a.kind))) {
    const ramp = Uint8ClampedArray.from({ length: 1024 }, (_, i) => (i % 4 === 3 ? 255 : i >> 2));
    for (const { run } of maps) run(ramp, 256, 1, 0);
    if (ramp.every((v, i) => i % 4 === 3 || v === (i >> 2))) return;
    table = ramp;
  }
  // Bound temporary buffers even for full-resolution exports.
  for (let top = 0; top < h; top += 192) {
    const rows = Math.min(192, h - top),
      strip = ctx.getImageData(x, y + top, w, rows);
    if (table) {
      const data = strip.data;
      for (let i = 0; i < data.length; i += 4) {
        if (!data[i + 3]) continue;
        data[i] = table[data[i] * 4];
        data[i + 1] = table[data[i + 1] * 4 + 1];
        data[i + 2] = table[data[i + 2] * 4 + 2];
      }
      ctx.putImageData(strip, x, y + top);
      continue;
    }
    for (const { a, run } of maps) {
      let alpha: Uint8ClampedArray | undefined;
      if (a.mask?.strokes?.length) {
        paint.width = w;
        paint.height = rows;
        const brush = paint.getContext('2d', { willReadFrequently: true })!;
        brush.translate(0, -top);
        drawStrokes(brush, a.mask, w, h);
        alpha = brush.getImageData(0, 0, w, rows).data;
      }
      run(strip.data, w, h, top, alpha);
    }
    ctx.putImageData(strip, x, y + top);
  }
  paint.width = 0;
}
