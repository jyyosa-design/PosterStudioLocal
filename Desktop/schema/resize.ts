import type { DesignDocument, DesignElement } from './index.js';
import { effectKeys } from './layer-effects.js';

type Size = { width: number; height: number };

// Size against the source each time. Scaling an already fitted box loses
// size on a portrait → landscape → portrait round trip.
export function containedImage(canvas: Size, source: Size) {
  const scale = Math.min(1, canvas.width / source.width, canvas.height / source.height);
  const width = Math.min(canvas.width, source.width * scale);
  const height = Math.min(canvas.height, source.height * scale);
  return { x: (canvas.width - width) / 2, y: (canvas.height - height) / 2, width, height };
}

function unmodifiedPlacement(e: DesignElement, canvas: Size) {
  if (
    e.type !== 'image' ||
    e.fit !== 'contain' ||
    !e.intrinsicWidth ||
    !e.intrinsicHeight ||
    e.rotation ||
    e.clip ||
    e.radius ||
    e.clipToBelow
  )
    return;
  const source = { width: e.intrinsicWidth, height: e.intrinsicHeight };
  const placed = containedImage(canvas, source);
  if (
    Math.abs(e.width - placed.width) < 1e-6 &&
    Math.abs(e.height - placed.height) < 1e-6 &&
    Math.abs(e.x - placed.x) < 1e-6 &&
    Math.abs(e.y - placed.y) < 1e-6
  )
    return source;
}

function scalable(e: DesignElement): boolean {
  return e.visible && !e.locked && e.editable && (!e.children || e.children.every((c) => !c.locked && c.editable));
}

function scaleAppearance(e: DesignElement, scale: number) {
  if (e.fontSize !== undefined) e.fontSize = Math.min(2000, Math.max(1, e.fontSize * scale));
  if (e.strokeWidth !== undefined) e.strokeWidth = Math.min(100, e.strokeWidth * scale);
  if (e.radius !== undefined) e.radius = Math.min(8000, e.radius * scale);
  if (e.shadow) {
    e.shadow.blur = Math.min(200, e.shadow.blur * scale);
    e.shadow.offsetX = Math.max(-500, Math.min(500, e.shadow.offsetX * scale));
    e.shadow.offsetY = Math.max(-500, Math.min(500, e.shadow.offsetY * scale));
  }
  if (e.imageEffects?.blur) e.imageEffects.blur = Math.min(100, e.imageEffects.blur * scale);
  scaleLayerEffects(e.layerEffects, scale);
}

export function scaleLayerEffects(effects: DesignElement['layerEffects'], scale: number) {
  if (!effects) return;
  for (const key of effectKeys) {
    const fx = effects[key];
    if (!fx) continue;
    if ('distance' in fx) fx.distance = Math.min(250, fx.distance * scale);
    if ('size' in fx) fx.size = Math.min(120, fx.size * scale);
    if ('depth' in fx) fx.depth = Math.min(120, fx.depth * scale);
    if ('blur' in fx) fx.blur = Math.min(120, fx.blur * scale);
  }
}

// A grouped backdrop can extend beyond the old canvas. Scale the whole
// group around the old canvas centre, retaining its internal registration.
function coversCanvas(e: DesignElement, width: number, height: number) {
  if (e.type !== 'group' || e.rotation || e.clip || e.flipX || e.flipY) return false;
  const base = e.children?.find((child) => child.visible);
  if (!base || base.rotation || base.clip || base.type !== 'image' || base.fit !== 'cover') return false;
  const sx = e.width / (e.intrinsicWidth ?? e.width);
  const sy = e.height / (e.intrinsicHeight ?? e.height);
  const x = e.x + base.x * sx,
    y = e.y + base.y * sy;
  return (
    x <= 0.01 && y <= 0.01 && x + base.width * sx >= width - 0.01 && y + base.height * sy >= height - 0.01
  );
}

// The caller owns the validated draft. A group's original coordinate system
// is retained so children and their effects are scaled exactly once.
export function fitArtwork(d: DesignDocument, width: number, height: number) {
  const old = d.canvas,
    contain = Math.min(width / old.width, height / old.height),
    bottom = d.elements.find((e) => e.visible);
  const changed: string[] = [],
    skipped: string[] = [];
  for (const e of d.elements) {
    if (!scalable(e)) {
      skipped.push(e.name || e.id);
      continue;
    }
    // Do not reinterpret a composed layout, a picture frame or a moved image.
    const source = d.elements.length === 1 && unmodifiedPlacement(e, old);
    if (source) {
      const box = containedImage({ width, height }, source);
      scaleAppearance(e, box.width / e.width);
      Object.assign(e, box);
      changed.push(e.id);
      continue;
    }
    const scale =
      bottom === e && coversCanvas(e, old.width, old.height)
        ? Math.max(width / old.width, height / old.height)
        : contain;
    const fullBleed =
      ((e.type === 'image' && e.fit === 'cover') || (e.type === 'rect' && !e.points)) &&
      !e.rotation &&
      !e.x &&
      !e.y &&
      e.width === old.width &&
      e.height === old.height;
    if (e.type === 'group') {
      e.intrinsicWidth ??= e.width;
      e.intrinsicHeight ??= e.height;
    }
    e.x = fullBleed ? 0 : (width - old.width * scale) / 2 + e.x * scale;
    e.y = fullBleed ? 0 : (height - old.height * scale) / 2 + e.y * scale;
    e.width = fullBleed ? width : e.width * scale;
    e.height = fullBleed ? height : e.height * scale;
    scaleAppearance(e, scale);
    changed.push(e.id);
  }
  return { changed, skipped };
}
