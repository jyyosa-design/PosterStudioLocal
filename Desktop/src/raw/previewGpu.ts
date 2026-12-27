import type { RawParams } from '@poster/design-schema';
import { sourcePoint } from './local';

// Each mask occupies four vec4s. Keep original source coordinates, mask order
// and the overlay index even when some masks are disabled.
export function previewParameters(
  a: RawParams,
  shape: { width: number; height: number },
  width: number,
  left: number,
  aspect: number,
  overlay?: number,
  histogram = false,
) {
  const [ox, oy] = sourcePoint(0, 0, a);
  const [ux, uy] = sourcePoint(1, 0, a);
  const [vx, vy] = sourcePoint(0, 1, a);
  const values = [
    width,
    shape.width,
    shape.height,
    left,
    ox,
    oy,
    ux - ox,
    uy - oy,
    vx - ox,
    vy - oy,
    0,
    0,
    a.denoise / 110,
    a.colorNoise / 110,
    a.sharpness / 75,
    a.edgeMasking * 52,
  ];
  for (const [index, m] of a.masks.entries()) {
    if (!m.enabled) continue;
    const g = m.geometry;
    if (g.kind === 'linear') {
      const dx = (g.to[0] - g.from[0]) * aspect;
      const dy = g.to[1] - g.from[1];
      const inv = 1 / (dx * dx + dy * dy || 1);
      values.push(...g.from, aspect * dx * inv, dy * inv);
    } else if (g.kind === 'radial') {
      values.push(...g.center, 1 / g.rx, 1 / g.ry);
    } else {
      // Mixing in other mask types must never reorder the adjustments.
      return;
    }
    values.push(
      g.kind === 'linear' ? 0 : 1 / Math.max(0.0001, m.feather / 100),
      +m.invert,
      m.density / 100,
      +(overlay === index),
      m.exposure,
      m.shadows / 80,
      m.highlights / 80,
      1 + m.contrast / 125,
      1 + m.saturation / 100,
      m.temperature * 0.0018,
      m.tint * 0.001,
      0,
    );
    values[11]++;
  }
  if (histogram) values.push(0, 0, 0, 0);
  const q = new Float32Array(values);
  return (row: number, skip = 0, pixels = 0) => {
    if (histogram) {
      q[q.length - 4] = skip;
      q[q.length - 3] = skip + pixels;
    }
    q[10] = row;
    return q;
  };
}

// Mirrors detail() and localAdjust(). Compute in f32 and round at each
// existing 16-bit boundary. The caller discards the one-row strip overlap.
export const previewShader = (histogram: boolean) => `
${histogram ? '@group(0) @binding(3) var<storage, read_write> bins: array<atomic<u32>>;' : ''}
@group(0) @binding(0) var<storage, read> src: array<vec2u>;
@group(0) @binding(1) var<storage, read_write> dst: array<u32>;
@group(0) @binding(2) var<storage, read> q: array<vec4f>;

fn loadPixel(i: u32) -> vec4f {
  let ba = unpack2x16unorm(src[i].y);
  return vec4f(unpack2x16unorm(src[i].x), ba);
}
fn luma(v: vec3f) -> f32 { return dot(v, vec3f(.2126, .7152, .0722)); }
fn quantize(c: vec3f) -> vec3f { return floor(saturate(c) * 65535. + .5) / 65535.; }

fn detail(i: u32, width: u32, base: vec3f, p: vec4f) -> vec3f {
  let l = luma(base);
  let x = i % width;
  var delta = vec3f(0.);
  var total = 0.;
  var edge = 0.;
  for (var dy = -1; dy <= 1; dy++) {
    let row = i32(i) + dy * i32(width);
    if (row < 0 || row >= i32(arrayLength(&src))) { continue; }
    for (var dx = -1; dx <= 1; dx++) {
      if ((dx == 0 && dy == 0) || i32(x)+dx < 0 || i32(x)+dx >= i32(width)) { continue; }
      let other = loadPixel(u32(row + dx));
      if (other.a == 0.) { continue; }
      let d = abs(luma(other.rgb) - l) * 65535.;
      edge = max(edge, d);
      let ratio = d / 3300.;
      let f = 1. / (1. + ratio * ratio);
      total += f;
      delta += (other.rgb - base) * f;
    }
  }
  if (total == 0.) { return base; }
  let diff = delta / total;
  let mean = luma(diff);
  let sharp = mean * p.z * smoothstep(0., 1700., edge - p.w);
  let lum = mean * p.x - clamp(sharp, -1000./65535., 1000./65535.);
  return quantize(base + vec3f(lum) + p.y * (diff - vec3f(mean)));
}

@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= arrayLength(&src)) { return; }
  let width = u32(q[0].x);
  let base = loadPixel(i);
  var rgb = base.rgb;
  if (base.a != 0. && any(q[3].xyz != vec3f(0.))) {
    rgb = detail(i, width, rgb, q[3]);
  }
  let uv = (vec2f(f32(i % width), f32(i / width)) + vec2f(q[0].w, q[2].z) + .5) / q[0].yz;
  let xy = q[1].xy + uv.x * q[1].zw + uv.y * q[2].xy;
  var overlay = 0.;
  for (var n = 0u; n < u32(q[2].w); n++) {
    let j = 4u + n * 4u;
    let geometry = q[j];
    let ctrl = q[j+1u];
    let offset = xy - geometry.xy;
    var t: f32;
    if (ctrl.x == 0.) {
      t = saturate(1. - dot(offset, geometry.zw));
    } else {
      t = smoothstep(0., 1., (1. - length(offset * geometry.zw)) * ctrl.x);
    }
    if (ctrl.y != 0.) { t = 1. - t; }
    if (ctrl.w != 0.) { overlay = t * .54; }
    t *= ctrl.z;
    if (t == 0.) { continue; }
    let tone = q[j+2u];
    let color = q[j+3u];
    let l = luma(rgb);
    let light = exp2(.45 * (tone.x + tone.y * (1.-l) * (1.-l) + tone.z * l * l));
    let gray = (l * light - .5) * tone.w + .5;
    let balanced = vec3f(gray) + (rgb - vec3f(l)) * (light * tone.w * color.x);
    let white = vec3f(1.+color.y+color.z, 1.-color.z, 1.-color.y+color.z);
    rgb = quantize(mix(rgb, balanced * white, t));
  }
  if (overlay > 0.) {
    rgb = floor(mix(rgb * 65535., vec3f(65535., 0., 12500.), overlay)) / 65535.;
  }
  let rgba = pack4x8unorm(vec4f(rgb, base.a));
  dst[i] = rgba;
  ${histogram ? `
  // Count only returned pixels, never the halo used for the detail filter.
  let range = vec2u(q[4u + 4u * u32(q[2].w)].xy);
  if (i >= range.x && i < range.y && (rgba >> 24u) != 0u) {
    let r = rgba & 255u;
    let g = (rgba >> 8u) & 255u;
    let b = (rgba >> 16u) & 255u;
    atomicAdd(&bins[r >> 1u], 1u);
    atomicAdd(&bins[128u + (g >> 1u)], 1u);
    atomicAdd(&bins[256u + (b >> 1u)], 1u);
    if (max(r, max(g, b)) == 255u) { atomicAdd(&bins[384], 1u); }
    if ((r | g | b) == 0u) { atomicAdd(&bins[385], 1u); }
  }` : ''}
}
`;
