// Port of LUMEN RAW process 1 (lumen/gpu_graphs.py and lumen/metal.py).
// Copyright (c) 2026 LUMEN RAW contributors. MIT, public/licenses/lumen-raw-MIT.txt.
// Poster uses its own shape-preserving curve interpolation and RGBA16 strip I/O.
import type { RawParams } from '@poster/design-schema';
import { sampleCurve } from '../canvas/curve';

const centers = [0, 30, 60, 120, 180, 240, 280, 320, 360];
const clamp = (x: number) => Math.min(1, Math.max(0, x));
const luma = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
function sector(h: number, shift: number) {
  const t = (h / 60 + shift) % 6;
  return clamp(Math.min(t, 4 - t));
}
const curve = 32 + 3 * 361;
export function parameters(a: RawParams) {
  const temp = a.temperature / 100,
    tint = a.tint / 100;
  const curves = [a.rgb, a.red, a.green, a.blue];
  const active = curves.map(points => points.some(([x, y]) => x !== y));
  const last = active.lastIndexOf(true);
  const mixer = a.hsl.some(row => row.some(Boolean));
  // Keep shader offsets stable, omit unused trailing tables from allocation and GPU upload.
  const p = new Float32Array(last >= 0 ? curve + (last + 1) * 4097 : mixer ? curve : 32);
  p.set([
    2 ** (0.4 * temp + 0.15 * tint + a.exposure),
    2 ** (-0.15 * tint + a.exposure),
    2 ** (-0.4 * temp + 0.15 * tint + a.exposure),
    a.shadows,
    a.highlights,
    a.blacks,
    a.whites,
    1 + a.contrast / 125,
    1 + a.saturation / 100,
    a.vibrance / 100,
    +a.monochrome,
    a.balance / 300,
    +mixer,
  ]);
  [a.gradeShadows, a.gradeMidtones, a.gradeHighlights].forEach(([h, s], i) => {
    const color = [5, 3, 1].map((k) => 1 - sector(h, k));
    const l = luma(color[0], color[1], color[2]);
    p.set(
      color.map((v) => ((v - l) * s) / 350),
      13 + 3 * i,
    );
    if (s) p[22] = 1;
  });
  if (mixer) for (let i = 0; i < 8; i++) {
    for (let h = centers[i]; h <= centers[i + 1]; h++) {
      const t = (h - centers[i]) / (centers[i + 1] - centers[i]);
      for (let k = 0; k < 3; k++)
        p[32 + k * 361 + h] = (a.hsl[i][k] * (1 - t) + a.hsl[(i + 1) % 8][k] * t) * (k === 0 ? 0.45 : 0.01);
    }
  }
  curves.forEach((points, i) => {
    if (!active[i]) return;
    p[23 + i] = 1;
    p.set(
      sampleCurve(points, 4097).map((v) => v / 255),
      curve + i * 4097,
    );
  });
  return p;
}
function lookup(p: Float32Array, start: number, t: number, max: number) {
  const k = Math.min(Math.floor(t), max - 1);
  return p[start + k] + (p[start + k + 1] - p[start + k]) * (t - k);
}
function srgb(v: number, contrast: number) {
  return clamp(((v <= 0.0031308 ? v * 12.92 : v ** (1 / 2.4) * 1.055 - 0.055) - 0.5) * contrast + 0.5);
}
function curves(x: number, p: Float32Array, c: number) {
  if (p[23]) x = lookup(p, curve, x * 4096, 4096);
  return p[23 + c] ? lookup(p, curve + 4097 * c, x * 4096, 4096) : x;
}
// Use the exact transfer function at all 65,536 sensor values. Keep double precision
// until final rounding. A recipe owns at most three tables, shared across its strips.
export function cpuTransfer(p: Float32Array, pixels: number) {
  if (pixels < 65536 || p[3] || p[4] || p[5] || p[6]) return;
  const tables = new Map<number, Float64Array>();
  return [p[0], p[1], p[2]].map(scale => {
    let table = tables.get(scale);
    if (!table) {
      table = new Float64Array(65536);
      for (let i = 0; i < table.length; i++) table[i] = srgb((i * scale) / 65535, p[7]);
      tables.set(scale, table);
    }
    return table;
  });
}
export function developCpu(data: Uint16Array, p: Float32Array, transfer = cpuTransfer(p, data.length / 4)) {
  for (let i = 0; i < data.length; i += 4) {
    let r, g, b;
    if (transfer) {
      r = transfer[0][data[i]];
      g = transfer[1][data[i + 1]];
      b = transfer[2][data[i + 2]];
    } else {
      r = (data[i] * p[0]) / 65535;
      g = (data[i + 1] * p[1]) / 65535;
      b = (data[i + 2] * p[2]) / 65535;
      const q = clamp(luma(r, g, b)) ** 0.45,
        inv2 = (1 - q) ** 2,
        q3 = q * q * q;
      const gain = 2 ** ((p[3] * inv2 + p[4] * q3) / 65 + (p[5] * inv2 ** 3 + p[6] * q3 * q3) / 85);
      r = srgb(r * gain, p[7]);
      g = srgb(g * gain, p[7]);
      b = srgb(b * gain, p[7]);
    }
    const l = luma(r, g, b),
      sat = p[8] + p[9] * (1 - Math.max(r, g, b) + Math.min(r, g, b));
    r = clamp(l + (r - l) * sat);
    g = clamp(l + (g - l) * sat);
    b = clamp(l + (b - l) * sat);
    if (p[12]) {
      let v = Math.max(r, g, b);
      const d = v - Math.min(r, g, b),
        k = 60 / (d + 1.1920929e-7);
      let h = v === r ? (g - b) * k : v === g ? (b - r) * k + 120 : (r - g) * k + 240;
      if (h < 0) h += 360;
      const s = clamp((d / (v + 1.1920929e-7)) * (1 + lookup(p, 393, h, 360)));
      v = clamp(v * 2 ** lookup(p, 754, h, 360));
      h = (h + lookup(p, 32, h, 360) + 360) % 360;
      r = v - v * s * sector(h, 5);
      g = v - v * s * sector(h, 3);
      b = v - v * s * sector(h, 1);
    }
    r = curves(r, p, 1);
    g = curves(g, p, 2);
    b = curves(b, p, 3);
    if (p[10]) r = g = b = luma(r, g, b);
    if (p[22]) {
      const lum = luma(r, g, b),
        t = clamp(lum + p[11]),
        f = 0.2 + 0.8 * Math.sin(lum * Math.PI);
      const a = (1 - t) ** 2 * f,
        m = 2 * t * (1 - t) * f,
        z = t * t * f;
      r = clamp(r + a * p[13] + m * p[16] + z * p[19]);
      g = clamp(g + a * p[14] + m * p[17] + z * p[20]);
      b = clamp(b + a * p[15] + m * p[18] + z * p[21]);
    }
    data[i] = Math.round(r * 65535);
    data[i + 1] = Math.round(g * 65535);
    data[i + 2] = Math.round(b * 65535);
  }
  return data;
}

export const developShader = `
@group(0) @binding(0) var<storage, read> src: array<vec2u>;
@group(0) @binding(1) var<storage, read_write> dst: array<vec2u>;
@group(0) @binding(2) var<storage, read> p: array<f32>;
fn triple(i:u32)->vec3f{return vec3f(p[i],p[i+1u],p[i+2u]);}
fn luma(x:vec3f)->f32{return dot(x,vec3f(.2126,.7152,.0722));}
fn lookup(start:u32,t:f32,limit:u32)->f32{
 let k=min(u32(t),limit-1u);
 return mix(p[start+k],p[start+k+1u],t-f32(k));
}
fn mixer(x:vec3f)->vec3f{
 let v=max(x.r,max(x.g,x.b));
 let d=v-min(x.r,min(x.g,x.b));
 let k=60./(d+1.1920929e-7);
 var h=select(select((x.r-x.g)*k+240.,(x.b-x.r)*k+120.,v==x.g),(x.g-x.b)*k,v==x.r);
 if(h<0.){h+=360.;}
 let s=saturate(d/(v+1.1920929e-7)*(1.+lookup(393u,h,360u)));
 let value=saturate(v*exp2(lookup(754u,h,360u)));
 let hue=h+lookup(32u,h,360u);
 let t=fract((vec3f(5.,3.,1.)+hue/60.)/6.)*6.;
 return vec3f(value)-value*s*saturate(min(t,vec3f(4.)-t));
}
@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) gid:vec3u){
 let i=gid.x;
 if(i>=arrayLength(&src)){return;}
 let ba=unpack2x16unorm(src[i].y);
 let exposed=vec3f(unpack2x16unorm(src[i].x),ba.x)*triple(0u);
 let q=pow(saturate(luma(exposed)),.45);
 let inv2=(1.-q)*(1.-q);let q3=q*q*q;
 let linear=exposed*exp2((p[3]*inv2+p[4]*q3)/65.+(p[5]*inv2*inv2*inv2+p[6]*q3*q3)/85.);
 let srgb=select(pow(linear,vec3f(1./2.4))*1.055-vec3f(.055),linear*12.92,linear<=vec3f(.0031308));
 var x=saturate((srgb-vec3f(.5))*p[7]+vec3f(.5));
 let lum=vec3f(luma(x));
 let spread=max(x.r,max(x.g,x.b))-min(x.r,min(x.g,x.b));
 x=saturate(lum+(x-lum)*(p[8]+p[9]*(1.-spread)));
 if(p[12]>0.){x=mixer(x);}
 for(var c=0u;c<3u;c++){
  if(p[23]>0.){x[c]=lookup(1115u,x[c]*4096.,4096u);}
  if(p[24u+c]>0.){x[c]=lookup(5212u+c*4097u,x[c]*4096.,4096u);}
 }
 if(p[10]>0.){x=vec3f(luma(x));}
 if(p[22]>0.){
  let l=luma(x);let t=saturate(l+p[11]);let f=.2+.8*sin(l*3.14159265);
  x=saturate(x+f*((1.-t)*(1.-t)*triple(13u)+2.*t*(1.-t)*triple(16u)+t*t*triple(19u)));
 }
 dst[i]=vec2u(pack2x16unorm(x.rg),pack2x16unorm(vec2f(x.b,ba.y)));
}
`;
