// Two-pass chamfer distance in target coordinates. Never read the canvas border
// as a cutout edge; opaque rectangular photos have no silhouette.
export function distanceFrom(data: Uint8ClampedArray, w: number, h: number, inside: boolean) {
  const d = new Float32Array(w * h);
  for (let i = 0; i < d.length; i++) d[i] = (inside ? data[i * 4 + 3] > 170 : data[i * 4 + 3] < 32) ? 0 : 1e6;
  for (const step of [1, -1]) {
    for (let i = step === 1 ? 0 : d.length - 1; i >= 0 && i < d.length; i += step) {
      if (!d[i]) continue;
      const prev = i - w * step,
        left = i % w > 0,
        right = i % w < w - 1;
      if (step === 1 ? left : right) d[i] = Math.min(d[i], d[i - step] + 1);
      if (prev < 0 || prev >= d.length) continue;
      d[i] = Math.min(
        d[i],
        d[prev] + 1,
        left ? d[prev - 1] + Math.SQRT2 : 1e6,
        right ? d[prev + 1] + Math.SQRT2 : 1e6,
      );
    }
  }
  return d;
}
export function edgeField(source: HTMLCanvasElement, x: number, y: number, w: number, h: number) {
  const scale = Math.min(1, 1024 / Math.max(w, h));
  const c = document.createElement('canvas');
  const width = (c.width = Math.max(1, Math.round(w * scale))),
    height = (c.height = Math.max(1, Math.round(h * scale)));
  const ctx = c.getContext('2d')!;
  ctx.drawImage(source, x, y, w, h, 0, 0, width, height);
  const data = ctx.getImageData(0, 0, width, height).data;
  const distance = distanceFrom(data, width, height, false);
  const short = Math.min(width, height);
  return (u: number, v: number, r: number) => {
    const px = Math.min(width - 1, Math.max(0, u * width - 0.5)),
      py = Math.min(height - 1, Math.max(0, v * height - 0.5));
    const a = Math.floor(px),
      b = Math.floor(py),
      f = px - a;
    const at = (row: number) =>
      distance[row * width + a] * (1 - f) + distance[row * width + Math.min(a + 1, width - 1)] * f;
    const dist = at(b) * (1 - (py - b)) + at(Math.min(height - 1, b + 1)) * (py - b);
    const t = Math.max(0, 1 - dist / Math.max(2, r * short));
    return t * t * (3 - 2 * t);
  };
}
