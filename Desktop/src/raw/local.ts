import type { RawParams, RawMask } from '@poster/design-schema';
type Point = [number, number];
const clamp = (v: number) => Math.max(0, Math.min(1, v));
const smooth = (v: number) => {
  const t = clamp(v);
  return t * t * (3 - 2 * t);
};
export function sourcePoint(u: number, v: number, a: RawParams): Point {
  const [x, y, w, h] = a.crop;
  const sx = a.turns === 1 ? v : a.turns === 2 ? 1 - u : a.turns === 3 ? 1 - v : u;
  const sy = a.turns === 1 ? 1 - u : a.turns === 2 ? 1 - v : a.turns === 3 ? u : v;
  return [x + sx * w, y + sy * h];
}
export function viewPoint([x, y]: Point, a: RawParams): Point {
  const [l, t, w, h] = a.crop,
    u = (x - l) / w,
    v = (y - t) / h;
  return a.turns === 1 ? [1 - v, u] : a.turns === 2 ? [1 - u, 1 - v] : a.turns === 3 ? [v, 1 - u] : [u, v];
}
type Strip = {
  width: number;
  fullWidth?: number;
  left?: number;
  height: number;
  row: number;
  aspect: number;
  subject?: Uint8Array;
  sky?: Uint8Array;
  overlay?: number;
};
// Rasterise only intersecting stroke bounds, in image pixels. Keep pressure independent of pointer event rate.
function paint(
  g: Extract<RawMask['geometry'], { kind: 'brush' | 'subject' | 'sky' }>,
  feather: number,
  a: RawParams,
  s: Strip,
  n: number,
  invert: boolean,
) {
  const { width: w, fullWidth = w, left = 0, height: h, row } = s,
    alpha = new Float32Array(n);
  if (g.kind !== 'brush') {
    const map = s[g.kind];
    if (!map) throw Error('未获得选区，请停用自动蒙版');
    for (let i = 0; i < n; i++) {
      const [x, y] = sourcePoint((left + (i % w) + 0.5) / fullWidth, (row + Math.floor(i / w) + 0.5) / h, a);
      const t = mapSample(map, x, y);
      alpha[i] = invert ? 1 - t : t;
    }
  }
  const long = Math.max(1, s.aspect),
    rx = long / s.aspect / a.crop[2],
    ry = long / a.crop[3];
  for (const stroke of g.strokes) {
    const rw = (a.turns % 2 ? ry : rx) * fullWidth * stroke.radius,
      rh = (a.turns % 2 ? rx : ry) * h * stroke.radius;
    let [x0, y0] = viewPoint(stroke.points[0], a);
    x0 = x0 * fullWidth - left;
    y0 = y0 * h - row;
    for (const p of stroke.points) {
      const [u, v] = viewPoint(p, a),
        x1 = u * fullWidth - left,
        y1 = v * h - row;
      const dx = (x1 - x0) / rw,
        dy = (y1 - y0) / rh,
        length = dx * dx + dy * dy || 1;
      const right = Math.min(w, Math.ceil(Math.max(x0, x1) + rw)),
        bottom = Math.min(n / w, Math.ceil(Math.max(y0, y1) + rh));
      for (let y = Math.max(0, Math.floor(Math.min(y0, y1) - rh)); y < bottom; y++)
        for (let x = Math.max(0, Math.floor(Math.min(x0, x1) - rw)); x < right; x++) {
          const X = (x + 0.5 - x0) / rw,
            Y = (y + 0.5 - y0) / rh,
            k = clamp((X * dx + Y * dy) / length);
          const d = Math.sqrt((X - k * dx) ** 2 + (Y - k * dy) ** 2),
            i = y * w + x;
          const weight = smooth((1 - d) / feather);
          alpha[i] = stroke.erase ? Math.min(alpha[i], 1 - weight) : Math.max(alpha[i], weight);
        }
      x0 = x1;
      y0 = y1;
    }
  }
  return alpha;
}
function mapSample(map: Uint8Array, x: number, y: number) {
  const u = clamp(x) * 319,
    v = clamp(y) * 319,
    i = Math.min(318, Math.floor(u)),
    j = Math.min(318, Math.floor(v)),
    k = i + 320 * j;
  return (
    ((map[k] * (1 - u + i) + map[k + 1] * (u - i)) * (1 - v + j) +
      (map[k + 320] * (1 - u + i) + map[k + 321] * (u - i)) * (v - j)) /
    255
  );
}
export function localAdjust(pixels: Uint16Array, a: RawParams, s: Strip) {
  const { width: w, fullWidth = w, left = 0, height: h, row, aspect } = s;
  const n = pixels.length / 4;
  const weights = s.overlay !== undefined ? new Float32Array(n) : undefined;
  const [x0, y0] = sourcePoint(0, 0, a),
    [x1, y1] = sourcePoint(1, 0, a),
    [x2, y2] = sourcePoint(0, 1, a);
  const initial = a.masks.some(
    (m) => m.enabled && (m.geometry.kind === 'color' || m.geometry.kind === 'luma'),
  )
    ? pixels.slice()
    : pixels;
  a.masks.forEach((m, index) => {
    if (!m.enabled) return;
    const g = m.geometry,
      feather = Math.max(0.0001, m.feather / 100),
      density = m.density / 100;
    const brush = 'strokes' in g ? paint(g, feather, a, s, n, m.invert) : undefined;
    const color = g.kind === 'color' ? parseInt(g.color.slice(1), 16) : 0;
    const dx = g.kind === 'linear' ? (g.to[0] - g.from[0]) * aspect : 0,
      dy = g.kind === 'linear' ? g.to[1] - g.from[1] : 0;
    const inv = 1 / (dx * dx + dy * dy || 1);
    // Most portrait masks occupy a small part of a strip. Work only inside
    // the conservative bounds of non-inverted ellipses, including overlay mode.
    let startX = 0,
      endX = w,
      top = 0,
      bottom = n / w;
    if (g.kind === 'radial' && !m.invert) {
      const [cx, cy] = viewPoint(g.center, a);
      const rx = g.rx / a.crop[2],
        ry = g.ry / a.crop[3];
      const dx = a.turns % 2 ? ry : rx,
        dy = a.turns % 2 ? rx : ry;
      startX = Math.max(0, Math.floor((cx - dx) * fullWidth) - left);
      endX = Math.min(w, Math.ceil((cx + dx) * fullWidth) - left);
      top = Math.max(0, Math.floor((cy - dy) * h) - row);
      bottom = Math.min(bottom, Math.ceil((cy + dy) * h) - row);
    }
    // Only shadow and highlight adjustments make exposure depend on pixel luminance.
    const fixedLight = m.shadows || m.highlights ? undefined : 2 ** (0.45 * m.exposure);
    const contrast = 1 + m.contrast / 125, saturation = 1 + m.saturation / 100;
    const temp = m.temperature * 0.0018, tint = m.tint * 0.001;
    for (let line = top; line < bottom; line++) {
      const v = (row + line + 0.5) / h;
      for (let column = startX; column < endX; column++) {
        const i = line * w + column;
        const u = (left + column + 0.5) / fullWidth,
          x = x0 + (x1 - x0) * u + (x2 - x0) * v,
          y = y0 + (y1 - y0) * u + (y2 - y0) * v;
        const k = i * 4;
        let t = 0;
        switch (g.kind) {
          case 'brush':
          case 'subject':
          case 'sky':
            t = brush![i];
            break;
          case 'linear':
            t = clamp(1 - ((x - g.from[0]) * aspect * dx + (y - g.from[1]) * dy) * inv);
            break;
          case 'radial':
            t = smooth(
              (1 - Math.sqrt(((x - g.center[0]) / g.rx) ** 2 + ((y - g.center[1]) / g.ry) ** 2)) / feather,
            );
            break;
          case 'luma': {
            const l = (0.2126 * initial[k] + 0.7152 * initial[k + 1] + 0.0722 * initial[k + 2]) / 65535;
            t = smooth(1 - (4 * Math.max(g.low - l, l - g.high)) / feather);
            break;
          }
          case 'color': {
            const d =
              Math.sqrt(
                ((color >> 16) - initial[k] / 257) ** 2 +
                  (((color >> 8) & 255) - initial[k + 1] / 257) ** 2 +
                  ((color & 255) - initial[k + 2] / 257) ** 2,
              ) / 441.673;
            t = smooth((g.tolerance + 0.001 - d) / (feather * (g.tolerance + 0.001)));
            break;
          }
        }
        if (m.invert && g.kind !== 'subject' && g.kind !== 'sky') t = 1 - t;
        if (weights && s.overlay === index) weights[i] = t;
        t *= density;
        if (!t) continue;
        const r = pixels[k] / 65535,
          b = pixels[k + 2] / 65535,
          green = pixels[k + 1] / 65535,
          l = 0.2126 * r + 0.7152 * green + 0.0722 * b;
        const light = fixedLight ?? 2 ** (0.45 * (m.exposure + (m.shadows * (1 - l) ** 2 + m.highlights * l * l) / 80));
        const gray = (l * light - 0.5) * contrast + 0.5,
          scale = light * contrast * saturation;
        pixels[k] = Math.round(65535 * clamp(r + t * ((gray + (r - l) * scale) * (1 + temp + tint) - r)));
        pixels[k + 1] = Math.round(
          65535 * clamp(green + t * ((gray + (green - l) * scale) * (1 - tint) - green)),
        );
        pixels[k + 2] = Math.round(65535 * clamp(b + t * ((gray + (b - l) * scale) * (1 - temp + tint) - b)));
      }
    }
  });
  if (weights)
    for (let i = 0; i < n; i++) {
      const k = i * 4,
        t = weights[i] * 0.54;
      pixels[k] = pixels[k] * (1 - t) + 65535 * t;
      pixels[k + 1] *= 1 - t;
      pixels[k + 2] = pixels[k + 2] * (1 - t) + 12500 * t;
    }
}
// One row of overlap on each strip. Luminance-weighted neighbours avoid sharpening across high-contrast edges.
export function detail(input: Uint16Array, w: number, a: RawParams) {
  const out = input.slice(),
    stride = w * 4;
  for (let k = 0; k < input.length; k += 4) {
    if (!input[k + 3]) continue;
    const r = input[k],
      g = input[k + 1],
      b = input[k + 2],
      l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    let dr = 0,
      dg = 0,
      db = 0,
      total = 0,
      edge = 0;
    const col = k % stride;
    for (let y = k - stride; y <= k + stride; y += stride) {
      if (y < 0 || y >= input.length) continue;
      for (let j = y - (col ? 4 : 0); j <= y + (col < stride - 4 ? 4 : 0); j += 4) {
        if (j === k || !input[j + 3]) continue;
        const d = Math.abs(0.2126 * input[j] + 0.7152 * input[j + 1] + 0.0722 * input[j + 2] - l);
        edge = Math.max(edge, d);
        const f = 1 / (1 + (d / 3300) ** 2);
        total += f;
        dr += (input[j] - r) * f;
        dg += (input[j + 1] - g) * f;
        db += (input[j + 2] - b) * f;
      }
    }
    if (!total) continue;
    const mean = (0.2126 * dr + 0.7152 * dg + 0.0722 * db) / total;
    const sharp = ((mean * a.sharpness) / 75) * smooth((edge - a.edgeMasking * 52) / 1700);
    const lum = (mean * a.denoise) / 110 - Math.max(-1000, Math.min(1000, sharp)),
      color = a.colorNoise / 110;
    out[k] = Math.round(65535 * clamp((r + lum + color * (dr / total - mean)) / 65535));
    out[k + 1] = Math.round(65535 * clamp((g + lum + color * (dg / total - mean)) / 65535));
    out[k + 2] = Math.round(65535 * clamp((b + lum + color * (db / total - mean)) / 65535));
  }
  return out;
}
