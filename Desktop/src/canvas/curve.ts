// Shape-preserving cubic interpolation. Local extrema have a horizontal tangent.
export function curveTable(p: [number, number][]) {
  return Uint8ClampedArray.from(sampleCurve(p, 256));
}
export function sampleCurve(p: [number, number][], samples: number) {
  const slopes = p.slice(1).map(([x, y], i) => (y - p[i][1]) / (x - p[i][0]));
  const m = p.map((_, i) => {
    const a = slopes[i - 1] ?? slopes[0],
      b = slopes[i] ?? slopes[i - 1];
    return a * b > 0 ? (2 * a * b) / (a + b) : 0;
  });
  return Float32Array.from({ length: samples }, (_, index) => {
    const x = (index * 255) / (samples - 1);
    const i = p.findIndex(([v]) => v >= x);
    if (!i) return p[0][1];
    const [x0, y0] = p[i - 1],
      [x1, y1] = p[i],
      h = x1 - x0,
      t = (x - x0) / h;
    return y0 + (y1 - y0) * t * t * (3 - 2 * t) + h * t * (1 - t) * ((1 - t) * m[i - 1] - t * m[i]);
  });
}
