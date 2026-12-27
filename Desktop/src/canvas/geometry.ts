export interface Frame {
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
}
export interface Bounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}
export function rotatedBounds(frame: Frame): Bounds {
  const { x, y, width, height, rotation } = frame;
  const r = (rotation * Math.PI) / 180,
    c = Math.cos(r),
    s = Math.sin(r);
  const xs: number[] = [],
    ys: number[] = [];
  for (const [px, py] of [
    [0, 0],
    [width, 0],
    [0, height],
    [width, height],
  ] as const) {
    xs.push(x + px * c - py * s);
    ys.push(y + px * s + py * c);
  }
  const left = Math.min(...xs),
    top = Math.min(...ys),
    right = Math.max(...xs),
    bottom = Math.max(...ys);
  return { left, top, right, bottom, width: right - left, height: bottom - top };
}

/** Find a free space for a new preset without moving any existing layer.
 * Background artwork is intentionally allowed underneath the new content. */
export function placePreset<T extends Frame>(
  item: T,
  design: {
    canvas: { width: number; height: number };
    elements: Array<Frame & { visible: boolean; type: string }>;
  },
): T {
  const { width, height } = design.canvas;
  const gap = Math.min(32, Math.min(width, height) * 0.035);
  const obstacles = design.elements
    .filter((e) => e.visible && (e.type === 'text' || e.type === 'group'))
    .map(rotatedBounds);
  const fits = (x: number, y: number) =>
    x >= 0 &&
    y >= 0 &&
    x + item.width <= width &&
    y + item.height <= height &&
    obstacles.every(
      (b) => x + item.width <= b.left || x >= b.right || y + item.height <= b.top || y >= b.bottom,
    );
  if (fits(item.x, item.y)) return item;
  const candidates = obstacles.flatMap((b) => [
    { x: item.x, y: b.top - item.height - gap },
    { x: item.x, y: b.bottom + gap },
    { x: b.left - item.width - gap, y: item.y },
    { x: b.right + gap, y: item.y },
  ]);
  const distance = (p: { x: number; y: number }) => Math.hypot(item.x - p.x, item.y - p.y);
  const next = candidates.sort((a, b) => distance(a) - distance(b)).find((p) => fits(p.x, p.y));
  return next ? { ...item, ...next } : item;
}
