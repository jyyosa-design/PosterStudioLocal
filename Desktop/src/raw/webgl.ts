// WebGL 2 version of lumen.ts and previewGpu.ts. Use integer targets so the
// 16-bit boundary and transparent pixels survive without float extensions.
const vertex = `#version 300 es
void main() {
  vec2 p = vec2(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1.);
  gl_Position = vec4(p, 0., 1.);
}`;
const common = `#version 300 es
precision highp float;
precision highp int;
uniform highp usampler2D src;
out uvec4 result;
float luma(vec3 x) { return dot(x, vec3(.2126, .7152, .0722)); }
vec3 round16(vec3 x) { return floor(clamp(x, 0., 1.) * 65535. + .5); }
vec4 pixel(ivec2 pos) { return vec4(texelFetch(src, pos, 0)) / 65535.; }
`;
const grade = common + `
uniform highp sampler2D lut;
float p(int i) { return texelFetch(lut, ivec2(i % 256, i / 256), 0).x; }
vec3 triple(int i) { return vec3(p(i), p(i+1), p(i+2)); }
float lookup(int start, float t, int limit) {
  int k = min(int(t), limit-1);
  return mix(p(start+k), p(start+k+1), t-float(k));
}
vec3 mixer(vec3 x) {
  float v = max(x.r, max(x.g, x.b));
  float d = v - min(x.r, min(x.g, x.b));
  float k = 60. / (d + 1.1920929e-7);
  float h = v == x.r ? (x.g-x.b)*k : v == x.g ? (x.b-x.r)*k+120. : (x.r-x.g)*k+240.;
  if (h < 0.) h += 360.;
  float s = clamp(d/(v+1.1920929e-7)*(1.+lookup(393,h,360)), 0., 1.);
  float value = clamp(v*exp2(lookup(754,h,360)), 0., 1.);
  float hue = h+lookup(32,h,360);
  vec3 t = fract((vec3(5.,3.,1.)+hue/60.)/6.)*6.;
  return value-value*s*clamp(min(t,4.-t),0.,1.);
}
void main() {
  vec4 base = pixel(ivec2(gl_FragCoord.xy));
  vec3 exposed = base.rgb*triple(0);
  float q = pow(clamp(luma(exposed),0.,1.),.45);
  float inv2 = (1.-q)*(1.-q), q3 = q*q*q;
  vec3 linear = exposed*exp2((p(3)*inv2+p(4)*q3)/65.+(p(5)*inv2*inv2*inv2+p(6)*q3*q3)/85.);
  vec3 srgb = mix(pow(linear,vec3(1./2.4))*1.055-.055,linear*12.92,lessThanEqual(linear,vec3(.0031308)));
  vec3 x = clamp((srgb-.5)*p(7)+.5,0.,1.);
  float lum = luma(x);
  float spread = max(x.r,max(x.g,x.b))-min(x.r,min(x.g,x.b));
  x = clamp(lum+(x-lum)*(p(8)+p(9)*(1.-spread)),0.,1.);
  if (p(12)>0.) x = mixer(x);
  for (int c=0; c<3; c++) {
    if (p(23)>0.) x[c] = lookup(1115,x[c]*4096.,4096);
    if (p(24+c)>0.) x[c] = lookup(5212+c*4097,x[c]*4096.,4096);
  }
  if (p(10)>0.) x = vec3(luma(x));
  if (p(22)>0.) {
    float l = luma(x), t = clamp(l+p(11),0.,1.), f = .2+.8*sin(l*3.14159265);
    x = clamp(x+f*((1.-t)*(1.-t)*triple(13)+2.*t*(1.-t)*triple(16)+t*t*triple(19)),0.,1.);
  }
  result = uvec4(round16(x), floor(base.a*65535.+.5));
}`;
const finish = common + `
uniform vec4 q[68];
uniform ivec2 size;
vec3 detail(ivec2 pos, vec3 base, vec4 p) {
  float l = luma(base), total = 0., edge = 0.;
  vec3 delta = vec3(0.);
  for (int y=-1; y<=1; y++) for (int x=-1; x<=1; x++) {
    ivec2 at = pos + ivec2(x,y);
    if ((x==0 && y==0) || any(lessThan(at,ivec2(0))) || any(greaterThanEqual(at,size))) continue;
    vec4 other = pixel(at);
    if (other.a==0.) continue;
    float d = abs(luma(other.rgb)-l)*65535.;
    edge = max(edge,d);
    float ratio = d/3300., f = 1./(1.+ratio*ratio);
    total += f;
    delta += (other.rgb-base)*f;
  }
  if (total==0.) return base;
  vec3 diff = delta/total;
  float mean = luma(diff), sharp = mean*p.z*smoothstep(0.,1700.,edge-p.w);
  float lum = mean*p.x-clamp(sharp,-1000./65535.,1000./65535.);
  return round16(base+lum+p.y*(diff-mean))/65535.;
}
void main() {
  ivec2 pos = ivec2(gl_FragCoord.xy);
  vec4 base = pixel(pos);
  vec3 rgb = base.rgb;
  if (base.a != 0. && any(notEqual(q[3].xyz,vec3(0.)))) rgb = detail(pos,rgb,q[3]);
  vec2 uv = (gl_FragCoord.xy+vec2(q[0].w,q[2].z))/q[0].yz;
  vec2 xy = q[1].xy+uv.x*q[1].zw+uv.y*q[2].xy;
  float overlay = 0.;
  for (int n=0; n<int(q[2].w); n++) {
    int j = 4+n*4;
    vec4 g = q[j], ctrl = q[j+1];
    vec2 offset = xy-g.xy;
    float t = ctrl.x==0. ? clamp(1.-dot(offset,g.zw),0.,1.) :
      smoothstep(0.,1.,(1.-length(offset*g.zw))*ctrl.x);
    if (ctrl.y!=0.) t = 1.-t;
    if (ctrl.w!=0.) overlay = t*.54;
    t *= ctrl.z;
    if (t==0.) continue;
    vec4 tone = q[j+2], color = q[j+3];
    float l = luma(rgb);
    float light = exp2(.45*(tone.x+tone.y*(1.-l)*(1.-l)+tone.z*l*l));
    float gray = (l*light-.5)*tone.w+.5;
    vec3 balanced = gray+(rgb-l)*(light*tone.w*color.x);
    vec3 white = vec3(1.+color.y+color.z,1.-color.z,1.-color.y+color.z);
    rgb = round16(mix(rgb,balanced*white,t))/65535.;
  }
  if (overlay>0.) rgb = floor(mix(rgb*65535.,vec3(65535.,0.,12500.),overlay))/65535.;
  result = uvec4(floor(vec4(rgb,base.a)*255.+.5));
}`;

function createRenderer(gl: WebGL2RenderingContext) {
  function program(fragment: string) {
    const program = gl.createProgram();
    if (!program) throw Error('WebGL 2 程序创建失败');
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const shader = gl.createShader(type);
      if (!shader) throw Error('WebGL 2 着色器创建失败');
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader) || 'GLSL');
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program) || 'GLSL');
    return program;
  }
  function texture() {
    const t = gl.createTexture();
    if (!t) throw Error('WebGL 2 纹理创建失败');
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    return t;
  }
  const first = program(grade), second = program(finish);
  const q = gl.getUniformLocation(second, 'q[0]'), size = gl.getUniformLocation(second, 'size');
  const fbo = gl.createFramebuffer();
  if (!fbo) throw Error('WebGL 2 帧缓冲创建失败');
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.disable(gl.DITHER);
  gl.useProgram(first);
  gl.uniform1i(gl.getUniformLocation(first, 'lut'), 1);
  gl.activeTexture(gl.TEXTURE1);
  const lut = texture();
  // parameters() packs up to 1115 + 4 * 4097 floats.
  const table = new Float32Array(256 * 69);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R32F, 256, 69);
  gl.activeTexture(gl.TEXTURE0);
  const src = texture(), mid = texture(), dst = texture();
  let w = 0, h = 0;
  function draw(target: WebGLTexture) {
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target, 0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
      throw Error('WebGL 2 不支持整数帧缓冲');
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  function run(input: Uint16Array<ArrayBuffer>, params: Float32Array, width: number,
    local?: Float32Array, output?: Uint8ClampedArray<ArrayBuffer>, skip = 0) {
    const height = input.length / (4 * width);
    if (width !== w || height > h) {
      w = width;
      h = height;
      for (const t of [src, mid, dst]) {
        gl.bindTexture(gl.TEXTURE_2D, t);
        gl.texImage2D(gl.TEXTURE_2D, 0, t === dst ? gl.RGBA8UI : gl.RGBA16UI, w, h, 0,
          gl.RGBA_INTEGER, t === dst ? gl.UNSIGNED_BYTE : gl.UNSIGNED_SHORT, null);
      }
    }
    gl.activeTexture(gl.TEXTURE1);
    table.set(params);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 256, Math.ceil(params.length / 256), gl.RED, gl.FLOAT, table);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, src);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, width, height, gl.RGBA_INTEGER, gl.UNSIGNED_SHORT, input);
    gl.viewport(0, 0, width, height);
    gl.useProgram(first);
    draw(mid);
    let result;
    if (local && output) {
      gl.bindTexture(gl.TEXTURE_2D, mid);
      gl.useProgram(second);
      gl.uniform2i(size, width, height);
      gl.uniform4fv(q, local);
      draw(dst);
      const bytes = new Uint8Array(output.buffer, output.byteOffset, output.length);
      gl.readPixels(0, skip, width, bytes.length / (4 * width), gl.RGBA_INTEGER, gl.UNSIGNED_BYTE, bytes);
    } else {
      // UNSIGNED_INT is portable for unsigned integer attachments.
      const raw = new Uint32Array(input.length);
      gl.readPixels(0, 0, width, height, gl.RGBA_INTEGER, gl.UNSIGNED_INT, raw);
      result = new Uint16Array(raw);
    }
    if (gl.isContextLost() || gl.getError() !== gl.NO_ERROR) throw Error('WebGL 2 处理失败');
    return result;
  }
  return { run, dispose() {
    for (const t of [src, mid, dst, lut]) gl.deleteTexture(t);
    gl.deleteFramebuffer(fbo);
    gl.deleteProgram(first);
    gl.deleteProgram(second);
  }};
}
let renderer: ReturnType<typeof createRenderer> | undefined;
let context: WebGL2RenderingContext | null | undefined;
function getContext() {
  if (context === undefined) {
    const canvas = new OffscreenCanvas(1, 1);
    canvas.addEventListener('webglcontextlost', event => {
      event.preventDefault();
      renderer = undefined;
    });
    context = canvas.getContext('webgl2', {
      powerPreference: 'high-performance', antialias: false, depth: false, failIfMajorPerformanceCaveat: true,
    });
  }
  return context;
}
export function amdRenderer() {
  const gl = getContext();
  const ext = gl?.getExtension('WEBGL_debug_renderer_info');
  return !!(gl && ext && /\b(AMD|ATI|Radeon)\b/i.test(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)));
}
export function releaseGl() {
  renderer?.dispose();
  renderer = undefined;
}
export function glRenderer() {
  const gl = getContext();
  if (!gl || gl.isContextLost()) throw Error('当前环境未提供 WebGL 2');
  renderer ??= createRenderer(gl);
  return renderer.run;
}
