// TypeScript adaptation of PhotoCraft v0.11.1 crates/algo/src/liquify.rs
// (ArtCraft Team and PhotoCraft contributors, MIT, notices/PhotoCraft-MIT.txt).
// Accumulate inverse displacements. Resample the original once, never a previous preview.
import type { Stroke } from '@poster/design-schema';
const limit = (x: number, hi: number) => Math.max(0, Math.min(hi, x));
export function liquify(ctx: CanvasRenderingContext2D, strokes: Stroke[], overlay: boolean) {
  if (!strokes.length) return;
  const { width: W, height: H } = ctx.canvas,
    L = Math.max(W, H),
    cell = Math.max(1, L / 1536);
  // Allocate only the part of the grid touched by the brushes, aligned to the
  // global grid so that adding a stroke never shifts earlier displacements.
  let ox = W / cell,
    oy = H / cell,
    right = 0,
    bottom = 0;
  for (const stroke of strokes) {
    const r = Math.max(1.5, (stroke.radius * L) / cell) + 2;
    for (const [x, y] of stroke.points) {
      const gx = (x * W) / cell,
        gy = (y * H) / cell;
      ox = Math.min(ox, gx - r);
      oy = Math.min(oy, gy - r);
      right = Math.max(right, gx + r);
      bottom = Math.max(bottom, gy + r);
    }
  }
  ox = Math.max(0, Math.floor(ox));
  oy = Math.max(0, Math.floor(oy));
  const w = Math.ceil(Math.min(W / cell, right)) - ox + 1,
    h = Math.ceil(Math.min(H / cell, bottom)) - oy + 1;
  const fx = new Float32Array(w * h),
    fy = new Float32Array(w * h),
    freeze = new Float32Array(w * h);
  const tempX = new Float32Array(w * h),
    tempY = new Float32Array(w * h);
  let xmin = w,
    ymin = h,
    xmax = 0,
    ymax = 0;
  function read(a: Float32Array, x: number, y: number) {
    x = limit(x, w - 1);
    y = limit(y, h - 1);
    const i = Math.min(w - 2, Math.floor(x)),
      j = Math.min(h - 2, Math.floor(y)),
      k = j * w + i,
      u = x - i,
      v = y - j;
    return (a[k] * (1 - u) + a[k + 1] * u) * (1 - v) + (a[k + w] * (1 - u) + a[k + w + 1] * u) * v;
  }
  function dab(
    { tool, radius, density, strength }: Stroke,
    cx: number,
    cy: number,
    dx: number,
    dy: number,
    pressure: number,
  ) {
    cx -= ox;
    cy -= oy;
    const r = Math.max(1.5, (radius * L) / cell);
    const x0 = Math.max(0, Math.floor(cx - r)),
      x1 = Math.min(w - 1, Math.ceil(cx + r)),
      y0 = Math.max(0, Math.floor(cy - r)),
      y1 = Math.min(h - 1, Math.ceil(cy + r));
    xmin = Math.min(xmin, x0);
    xmax = Math.max(xmax, x1);
    ymin = Math.min(ymin, y0);
    ymax = Math.max(ymax, y1);
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const i = y * w + x,
          a = x - cx,
          b = y - cy,
          t = (a * a + b * b) / (r * r);
        tempX[i] = fx[i];
        tempY[i] = fy[i];
        if (t >= 1) continue;
        const fall = (1 - density) * (1 - t) ** 3 + density * (1 - t * t) ** 2;
        const s = fall * strength * pressure,
          k = (1 - freeze[i]) * s;
        if (tool === 'freeze' || tool === 'thaw') {
          freeze[i] = limit(freeze[i] + (tool === 'freeze' ? s : -s), 1);
          continue;
        }
        if (!k) continue;
        if (tool === 'restore') {
          tempX[i] *= 1 - k * 0.45;
          tempY[i] *= 1 - k * 0.45;
          continue;
        }
        if (tool === 'smooth') {
          const smooth = (f: Float32Array) =>
            f[i] +
            k *
              0.5 *
              ((read(f, x - 1, y) + read(f, x + 1, y) + read(f, x, y - 1) + read(f, x, y + 1)) * 0.25 - f[i]);
          tempX[i] = smooth(fx);
          tempY[i] = smooth(fy);
          continue;
        }
        let u = x,
          v = y;
        if (tool === 'warp') {
          u -= dx * k;
          v -= dy * k;
        } else if (tool === 'left') {
          u -= dy * k;
          v += dx * k;
        } else if (tool === 'cw' || tool === 'ccw') {
          const th = (tool === 'cw' ? -1 : 1) * k * 0.09,
            cs = Math.cos(th),
            sn = Math.sin(th);
          u = cx + a * cs - b * sn;
          v = cy + a * sn + b * cs;
        } else {
          const factor = k * 0.045 * (tool === 'pucker' ? 1 : -1);
          u += a * factor;
          v += b * factor;
        }
        tempX[i] = u - x + read(fx, u, v);
        tempY[i] = v - y + read(fy, u, v);
      }
    for (let y = y0; y <= y1; y++) {
      const start = y * w + x0,
        end = y * w + x1 + 1;
      fx.set(tempX.subarray(start, end), start);
      fy.set(tempY.subarray(start, end), start);
    }
  }
  for (const stroke of strokes) {
    let x = (stroke.points[0][0] * W) / cell,
      y = (stroke.points[0][1] * H) / cell;
    for (const [u, v, p] of stroke.points) {
      const x2 = (u * W) / cell,
        y2 = (v * H) / cell,
        steps = Math.max(1, Math.ceil(Math.hypot(x2 - x, y2 - y) / ((0.2 * stroke.radius * L) / cell)));
      const dx = (x2 - x) / steps,
        dy = (y2 - y) / steps;
      for (let i = 1; i <= steps; i++) dab(stroke, x + i * dx, y + i * dy, dx, dy, p);
      x = x2;
      y = y2;
    }
  }
  const left = Math.max(0, Math.floor((xmin + ox - 1) * cell)),
    top = Math.max(0, Math.floor((ymin + oy - 1) * cell));
  const width = Math.min(W, Math.ceil((xmax + ox + 1) * cell)) - left,
    height = Math.min(H, Math.ceil((ymax + oy + 1) * cell)) - top;
  const img = ctx.getImageData(left, top, width, height),
    out = img.data,
    src = out.slice();
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const u = (x + left) / cell - ox,
        v = (y + top) / cell - oy,
        k = (y * width + x) * 4;
      const dx = read(fx, u, v) * cell,
        dy = read(fy, u, v) * cell;
      if (dx || dy) {
        const sx = limit(x + dx, width - 1),
          sy = limit(y + dy, height - 1),
          x0 = Math.floor(sx),
          y0 = Math.floor(sy);
        const a = sx - x0,
          b = sy - y0,
          i = (y0 * width + x0) * 4,
          j = i + (x0 + 1 < width ? 4 : 0),
          step = y0 + 1 < height ? width * 4 : 0;
        const A = (1 - a) * (1 - b) * src[i + 3],
          B = a * (1 - b) * src[j + 3],
          C = (1 - a) * b * src[i + step + 3],
          D = a * b * src[j + step + 3];
        const alpha = A + B + C + D;
        for (let c = 0; c < 3; c++)
          out[k + c] =
            (A * src[i + c] + B * src[j + c] + C * src[i + step + c] + D * src[j + step + c]) / (alpha || 1);
        out[k + 3] = alpha;
      }
      if (overlay) {
        const m = read(freeze, u, v) * 0.55;
        out[k] += (255 - out[k]) * m;
        out[k + 1] *= 1 - m;
        out[k + 2] *= 1 - m;
      }
    }
  ctx.putImageData(img, left, top);
}
