import { grade } from './tone';
import { hasAdjustments, clippingBase, hasActiveEffects, type DesignElement, type LayerEffects } from '@poster/design-schema';
import { util, type FabricObject } from 'fabric';

type Context = CanvasRenderingContext2D;
type Surface = HTMLCanvasElement;
const rad = (angle: number) => (angle * Math.PI) / 180;

export function needsComposite(e: DesignElement): boolean {
  return (e.type==='group' && hasAdjustments(e)) || !!e.fadeMask?.enabled || hasActiveEffects(e.layerEffects);
}

// Margins belong to the raster surface only. Fabric's transform handles and
// the stored coordinates always refer to the original editable layer.
export function effectPadding(e: DesignElement): number {
  const f = e.layerEffects;
  if (!hasActiveEffects(f) || !f) return 0;
  const edge = f.stroke?.enabled ? f.stroke.size : 0;
  const depth = f.extrude?.enabled ? f.extrude.depth : 0;
  const glow = f.outerGlow?.enabled ? f.outerGlow.blur * 2 : 0;
  const drop = f.dropShadow?.enabled ? f.dropShadow.blur * 2 + f.dropShadow.distance : 0;
  const inner = f.innerShadow?.enabled ? f.innerShadow.blur * 2 + f.innerShadow.distance : 0;
  return Math.ceil(
    Math.max(
      edge + depth + Math.max(glow, drop),
      inner,
      f.bevel?.enabled ? f.bevel.size * 2 : 0,
      f.innerGlow?.enabled ? f.innerGlow.blur * 2 : 0,
    ),
  );
}

const clipBases = new WeakMap<FabricObject, FabricObject>();
export function linkClippingLayers(elements: DesignElement[], objects: FabricObject[]) {
  for (const object of objects) clipBases.delete(object);
  for (let i = 1; i < elements.length; i++) {
    const base = clippingBase(elements, i);
    if (base) clipBases.set(objects[i], objects[elements.indexOf(base)]);
  }
  return objects;
}

function surface(width: number, height: number): Context {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  return c.getContext('2d')!;
}

function gradient(ctx: Context, w: number, h: number, type: 'linear' | 'radial', angle: number) {
  const x = ctx.canvas.width / 2,
    y = ctx.canvas.height / 2;
  if (type === 'radial') return ctx.createRadialGradient(x, y, 0, x, y, Math.max(w, h) / 2);
  const dx = Math.cos(rad(angle)),
    dy = Math.sin(rad(angle));
  const r = (Math.abs(dx) * w + Math.abs(dy) * h) / 2;
  return ctx.createLinearGradient(x - dx * r, y - dy * r, x + dx * r, y + dy * r);
}

// A displaced source keeps only its blurred shadow inside the destination.
// Unlike ctx.filter this also works on canvases without CSS filter support.
function shadow(
  ctx: Context,
  source: Surface,
  color: string,
  opacity: number,
  blur: number,
  distance = 0,
  angle = 0,
) {
  const shift = source.width + 1;
  ctx.save();
  ctx.shadowColor = color;
  ctx.shadowBlur = blur;
  ctx.shadowOffsetX = shift + Math.cos(rad(angle)) * distance;
  ctx.shadowOffsetY = Math.sin(rad(angle)) * distance;
  ctx.globalAlpha = opacity;
  ctx.drawImage(source, -shift, 0);
  ctx.restore();
}

function compose(face: Context, fx: LayerEffects, scale: number, w: number, h: number): Surface {
  const source = face.canvas,
    { width, height } = source;
  const {
    stroke,
    extrude,
    innerShadow,
    innerGlow,
    outerGlow,
    bevel,
    colorOverlay,
    gradientOverlay,
    dropShadow,
  } = fx;
  // Paint only inside the existing alpha, including transparent image cutouts.
  face.save();
  face.globalCompositeOperation = 'source-atop';
  if (gradientOverlay?.enabled) {
    const g = gradient(face, w, h, gradientOverlay.type, gradientOverlay.angle);
    for (const stop of gradientOverlay.stops) g.addColorStop(stop.offset, stop.color);
    face.fillStyle = g;
    face.globalAlpha = gradientOverlay.opacity;
    face.fillRect(0, 0, width, height);
  }
  if (colorOverlay?.enabled) {
    face.fillStyle = colorOverlay.color;
    face.globalAlpha = colorOverlay.opacity;
    face.fillRect(0, 0, width, height);
  }
  if (innerShadow?.enabled || innerGlow?.enabled || bevel?.enabled) {
    const inverse = surface(width, height);
    inverse.fillRect(0, 0, width, height);
    inverse.globalCompositeOperation = 'destination-out';
    inverse.drawImage(source, 0, 0);
    if (innerGlow?.enabled)
      shadow(face, inverse.canvas, innerGlow.color, innerGlow.opacity, innerGlow.blur * scale);
    if (innerShadow?.enabled)
      shadow(
        face,
        inverse.canvas,
        innerShadow.color,
        innerShadow.opacity,
        innerShadow.blur * scale,
        innerShadow.distance * scale,
        innerShadow.angle,
      );
    if (bevel?.enabled && bevel.size) {
      const size = bevel.size * scale;
      shadow(face, inverse.canvas, bevel.shade, bevel.strength, size, size, bevel.angle);
      shadow(face, inverse.canvas, bevel.highlight, bevel.strength, size, size, bevel.angle + 180);
    }
    inverse.canvas.width = 0;
  }
  face.restore();
  if (!stroke?.enabled && !extrude?.enabled && !outerGlow?.enabled && !dropShadow?.enabled) return source;
  const result = surface(width, height);
  if (dropShadow?.enabled)
    shadow(
      result,
      source,
      dropShadow.color,
      dropShadow.opacity,
      dropShadow.blur * scale,
      dropShadow.distance * scale,
      dropShadow.angle,
    );
  if (outerGlow?.enabled) {
    for (let i = 0; i < 3; i++)
      shadow(result, source, outerGlow.color, outerGlow.opacity, outerGlow.blur * scale);
  }
  if (extrude?.enabled || stroke?.enabled) {
    const shape = surface(width, height);
    const paint = (color: string, opacity: number) => {
      shape.save();
      shape.globalCompositeOperation = 'source-in';
      shape.fillStyle = color;
      shape.fillRect(0, 0, width, height);
      shape.restore();
      result.save();
      result.globalAlpha = opacity;
      result.drawImage(shape.canvas, 0, 0);
      result.restore();
      shape.clearRect(0, 0, width, height);
    };
    if (extrude?.enabled && extrude.depth) {
      const d = extrude.depth * scale,
        n = Math.min(128, Math.ceil(d));
      const dx = (Math.cos(rad(extrude.angle)) * d) / n,
        dy = (Math.sin(rad(extrude.angle)) * d) / n;
      for (let i = n; i > 0; i--) shape.drawImage(source, i * dx, i * dy);
      paint(extrude.color, extrude.opacity);
    }
    if (stroke?.enabled && stroke.size) {
      const radius = stroke.size * scale;
      // Concentric samples also cover thin glyphs when the stroke is wide.
      for (let r = radius; r >= 0.5; r /= 2) {
        const n = Math.min(96, Math.max(12, Math.ceil(2 * Math.PI * r)));
        for (let i = 0; i < n; i++) {
          const a = (i * 2 * Math.PI) / n;
          shape.drawImage(source, Math.cos(a) * r, Math.sin(a) * r);
        }
      }
      paint(stroke.color, stroke.opacity);
    }
    shape.canvas.width = 0;
  }
  result.drawImage(source, 0, 0);
  source.width = 0;
  return result.canvas;
}

/** Reuse Fabric's own text, geometry, and clip path drawing. Keep the actual
 * object (including Textbox editing) alive and cache only its final appearance. */
export function attachLayerEffects(object: FabricObject, e: DesignElement, rasterScale: number) {
  if (!e.visible || (!needsComposite(e) && !e.clipToBelow)) return;
  const draw = object.drawObject.bind(object);
  const units = e.type === 'image' ? object.scaleX : 1;
  let cache: Surface | undefined;
  const toneOnly = e.type === 'group' && !e.fadeMask?.enabled && !hasActiveEffects(e.layerEffects) && !e.clipToBelow;
  const pad = toneOnly ? 0 : effectPadding(e) + (e.type === 'text' ? (e.fontSize ?? 48) * 0.32 : 0) + 3;
  // Preserve the group's native Fabric sampling grid for local corrections.
  // A second offscreen render at a different scale changes unmasked pixels.
  if (!toneOnly) object.shouldCache = () => false;
  object.drawObject = (ctx, clipping, context) => {
    if (clipping) return draw(ctx, clipping, context);
    if (toneOnly && ctx === object._cacheContext && e.adjustments) {
      const { a, d, e: cx, f: cy } = ctx.getTransform();
      draw(ctx, false, context);
      const left = Math.max(0, Math.round(cx - object.width * a / 2));
      const top = Math.max(0, Math.round(cy - object.height * d / 2));
      const width = Math.min(ctx.canvas.width - left, Math.round(object.width * a));
      const height = Math.min(ctx.canvas.height - top, Math.round(object.height * d));
      if (width > 0 && height > 0) grade(ctx, e.adjustments, left, top, width, height);
      return;
    }
    const w = (object.width + object.strokeWidth) * units,
      h = (object.height + object.strokeWidth) * units;
    const fullW = w + pad * 2,
      fullH = h + pad * 2;
    // A tone-only group needs one surface. Match the image pixel budget so
    // 2160 x 3840 posters stay at native resolution through the group pass.
    const budget = toneOnly ? 12_000_000 : 8_000_000;
    const scale = Math.min(rasterScale, 8192 / fullW, 8192 / fullH, Math.sqrt(budget / (fullW * fullH)));
    const width = Math.ceil(fullW * scale),
      height = Math.ceil(fullH * scale);
    if (!cache || object.dirty || cache.width !== width || cache.height !== height) {
      const face = surface(width, height);
      const zoom = scale * units;
      face.save();
      face.translate(width / 2, height / 2);
      face.scale(zoom, zoom);
      draw(face, false, {
        width,
        height,
        zoomX: zoom,
        zoomY: zoom,
        cacheTranslationX: width / 2,
        cacheTranslationY: height / 2,
        parentClipPaths: [],
      });
      face.restore();
      if(e.type==='group' && e.adjustments){
        const inset=Math.floor(pad*scale);
        grade(face,e.adjustments,inset,inset,width-2*inset,height-2*inset);
      }
      const mask = e.fadeMask;
      if (mask?.enabled) {
        const g = gradient(face, w * scale, h * scale, mask.type, mask.angle);
        g.addColorStop(mask.start, mask.invert ? 'transparent' : 'black');
        g.addColorStop(mask.end, mask.invert ? 'black' : 'transparent');
        face.save();
        face.globalCompositeOperation = 'destination-in';
        face.fillStyle = g;
        face.fillRect(0, 0, width, height);
        face.restore();
      }
      cache = e.layerEffects?.enabled
        ? compose(face, e.layerEffects, scale, w * scale, h * scale)
        : face.canvas;
    }
    const factor = scale * units;
    const base = clipBases.get(object);
    if (base && (!base.visible || !base.opacity)) return;
    let output = cache;
    if (base) {
      // Draw the lower sibling into this layer's local coordinates. Recompute
      // the relative matrix during a drag, without rasterizing the document.
      const mask = surface(width, height);
      mask.save();
      mask.translate(width / 2, height / 2);
      mask.scale(factor, factor);
      mask.transform(...util.invertTransform(object.calcTransformMatrix()));
      if (base.group?._transformDone) mask.transform(...base.group.calcTransformMatrix());
      base.render(mask);
      mask.restore();
      mask.globalCompositeOperation = 'source-in';
      mask.drawImage(cache, 0, 0);
      output = mask.canvas;
    }
    ctx.drawImage(output, -width / (2 * factor), -height / (2 * factor), width / factor, height / factor);
    if (base) output.width = 0;
  };
}

// The palette uses the same compositor as the full-size artwork.
export function drawEffectSample(canvas: HTMLCanvasElement, effects: LayerEffects) {
  const { width, height } = canvas;
  const face = surface(width, height);
  face.font = '900 54px Arial, sans-serif';
  face.textAlign = 'center';
  face.textBaseline = 'middle';
  face.fillStyle = '#ff6847';
  face.fillText('Aa', width / 2, height / 2);
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, width, height);
  ctx.drawImage(effects.enabled ? compose(face, effects, 0.65, 70, 50) : face.canvas, 0, 0);
}
