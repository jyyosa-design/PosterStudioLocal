import type { Portrait, PortraitFace } from '@poster/design-schema';
const clamp = (v: number) => Math.min(1, Math.max(0, v));
const ramp = (x: number, a: number, b: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

// Two independent passes, sliding window; constant cost per pixel at any resolution.
function blur(a: Float32Array, w: number, h: number, r: number) {
  const b = new Float32Array(a.length),
    out = new Float32Array(a.length);
  function pass(src: Float32Array, dst: Float32Array, width: number, height: number, s: number, row: number) {
    for (let j = 0; j < height; j++) {
      const offset = j * row;
      let sum = 0;
      for (let i = -r; i < width; i++) {
        sum += src[offset + Math.min(width - 1, i + r) * s];
        if (i < 0) continue;
        dst[offset + i * s] = sum / (2 * r + 1);
        sum -= src[offset + Math.max(0, i - r) * s];
      }
    }
  }
  pass(a, b, w, h, 1, w);
  pass(b, out, h, w, w, 1);
  return out;
}

function masks(face: PortraitFace, w: number, h: number, x: number, y: number, W: number, H: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  const [left, top, bw, bh] = face.box,
    scale = bw * W;
  type Polygon = [number, number][];
  function region(paths: Polygon[] | undefined, ellipses: number[][], soft: number, expand = 0) {
    ctx.clearRect(0, 0, w, h);
    ctx.lineJoin = 'round';
    ctx.lineWidth = expand * 2 * scale;
    const draw = () => {
      ctx.fill();
      if (expand) ctx.stroke();
    };
    if (paths)
      for (const poly of paths) {
        ctx.beginPath();
        for (const [u, v] of poly) ctx.lineTo(u * W - x, v * H - y);
        ctx.closePath();
        draw();
      }
    else
      for (const [cx, cy, rx, ry] of ellipses) {
        ctx.beginPath();
        ctx.ellipse(
          (left + cx * bw) * W - x,
          (top + cy * bh) * H - y,
          rx * bw * W,
          ry * bh * H,
          0,
          0,
          Math.PI * 2,
        );
        draw();
      }
    const bytes = ctx.getImageData(0, 0, w, h).data;
    const values = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) values[i] = bytes[4 * i + 3] / 255;
    return blur(values, w, h, Math.max(1, Math.round(scale * soft)));
  }
  const r = face.regions;
  const pair = (cy: number, rx: number, ry: number) => [0.29, 0.71].map((cx) => [cx, cy, rx, ry]);
  return {
    oval: region(r && [r.oval], [[0.5, 0.5, 0.47, 0.49]], 0.046),
    makeup: region(
      r && [...r.brows, ...r.eyes, r.lips],
      [...pair(0.385, 0.15, 0.115), [0.5, 0.77, 0.17, 0.06]],
      0.033,
      0.057,
    ),
    eyes: region(r?.eyes, pair(0.43, 0.125, 0.056), 0.012, 0.01),
    irises: region(r?.irises, pair(0.43, 0.05, 0.046), 0.009, 0.008),
    lips: region(r && [r.lips], [[0.5, 0.77, 0.15, 0.048]], 0.014),
  };
}

export function retouch(ctx: CanvasRenderingContext2D, p: Portrait, showMask = false) {
  if (
    !p.face ||
    (!showMask && !p.smooth && !p.even && !p.tone && !p.exposure && !p.eyes && !p.iris && !p.lips)
  )
    return;
  const { width: W, height: H } = ctx.canvas;
  const [l, t, bw, bh] = p.face.box,
    scale = bw * W,
    pad = Math.ceil(0.1 * scale);
  const x = Math.max(0, Math.floor(l * W) - pad),
    y = Math.max(0, Math.floor(t * H) - pad);
  const w = Math.min(W - x, Math.ceil((l + bw) * W) - x + pad),
    h = Math.min(H - y, Math.ceil((t + bh) * H) - y + pad);
  const img = ctx.getImageData(x, y, w, h),
    d = img.data;
  const { oval, makeup, eyes, irises, lips } = masks(p.face, w, h, x, y, W, H);
  const Y = new Float32Array(w * h),
    skin = new Float32Array(w * h);
  let weight = 0,
    R = 0,
    B = 0;
  for (let i = 0; i < Y.length; i++) {
    const j = 4 * i,
      r = d[j],
      g = d[j + 1],
      b = d[j + 2];
    const v = (Y[i] = 0.2126 * r + 0.7152 * g + 0.0722 * b);
    // Strong chroma and very dark strands crossing the face stay out of the skin sample.
    const sat = (Math.max(r, g, b) - Math.min(r, g, b)) / (Math.max(r, g, b) + 1);
    const hair = p.protect === false ? 1 : (1 - ramp(sat, 0.24, 0.46)) * ramp(v, 58, 120);
    const m = (skin[i] = (oval[i] * (1 - makeup[i]) * hair * ramp(v, 20, 72) * d[j + 3]) / 255);
    weight += m;
    R += m * (r - v);
    B += m * (b - v);
  }
  R /= weight || 1;
  B /= weight || 1;
  const low = blur(Y, w, h, Math.max(1, Math.round(scale * 0.008)));
  const mid = blur(low, w, h, Math.max(2, Math.round(scale * 0.027)));
  const base = blur(mid, w, h, Math.max(3, Math.round(scale * 0.058)));
  const gain = 2 ** ((p.exposure ?? 0) / 2.2) - 1;
  for (let i = 0; i < Y.length; i++) {
    const j = i * 4,
      r = d[j],
      b = d[j + 2],
      v = Y[i];
    const texture = v - low[i],
      contrast = low[i] - mid[i];
    const m = skin[i] * (1 - ramp(Math.abs(contrast), 9, 28)) * (1 - ramp(Math.abs(texture), 10, 35));
    if (showMask) {
      d[j] += m * (30 - r) * 0.6;
      d[j + 1] += m * (235 - d[j + 1]) * 0.6;
      d[j + 2] += m * (191 - b) * 0.6;
      continue;
    }
    // Attenuate mid-frequency blemishes, retaining fine grain and broad shading.
    const light =
      m *
      (gain * v * (1 - ramp(v, 195, 252)) -
        (p.smooth ?? 0) * 0.01 * (contrast + 0.25 * texture) +
        (p.even ?? 0) * 0.01 * 16 * Math.tanh((base[i] - mid[i]) / 16));
    const tint = weight ? m * (p.tone ?? 0) * 0.01 : 0;
    const dr = tint * (R - r + v),
      db = tint * (B - b + v);
    const eye = eyes[i] * ((p.eyes ?? 0) * 0.016 * texture + irises[i] * (p.iris ?? 0) * 0.0025 * v);
    const lip = lips[i] * (p.lips ?? 0) * 0.006 * (1 - ramp((r - b) / (r + 1), 0.48, 0.69));
    if (!(m || eye || lip)) continue;
    d[j] += light + dr + eye + lip * (r - v);
    d[j + 1] += light - (0.2126 * dr + 0.0722 * db) / 0.7152 + eye + lip * (d[j + 1] - v);
    d[j + 2] += light + db + eye + lip * (b - v);
  }
  ctx.putImageData(img, x, y);
}
