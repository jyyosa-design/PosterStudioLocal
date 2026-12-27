import type { Program } from '@poster/design-schema';
import { kernel, tilePixels } from '../../gpu/compute';
import type { Invocation } from './engine';

// Only an RGB expression may be supplied. Storage, entry points, loops, control
// flow and indexing belong to the host. Coordinates refer to the entire board.
export function pixelShader(program: Program) {
  const p = [0, 0, 0],
    bindings: string[] = [];
  const allowed = new Set(
    'rgb uv vec2f vec3f dot mix clamp min max abs sin cos pow sqrt exp exp2 log log2 floor ceil round smoothstep length distance normalize fract select saturate step'.split(
      ' ',
    ),
  );
  for (const c of program.controls) {
    const v =
      c.type === 'slider'
        ? [c.value]
        : c.type === 'switch'
          ? [+c.value]
          : c.type === 'point'
            ? c.value
            : c.type === 'color'
              ? [1, 3, 5].map((i) => parseInt(c.value.slice(i, i + 2), 16) / 255)
              : null;
    if (!v) continue;
    const name = 'p_' + c.key;
    allowed.add(name);
    const args = v.map((n) => 'params[' + (p.push(n) - 1) + ']').join(',');
    bindings.push(
      'let ' + name + ' = ' + (v.length === 1 ? args : 'vec' + v.length + 'f(' + args + ')') + ';',
    );
  }
  const expr = program.wgsl?.trim() ?? '';
  const tokens =
    expr.match(/\s+|\.[rgbxyz]{1,3}|[a-zA-Z_][\w]*|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?|[+*/(),<>-]/g) ?? [];
  if (
    !expr ||
    tokens.join('') !== expr ||
    tokens.length > 512 ||
    expr.includes('//') ||
    expr.includes('/*') ||
    tokens.some((t) => /^[a-zA-Z_]/.test(t) && !allowed.has(t))
  )
    throw Error('请填写单个 WGSL RGB 表达式，仅支持颜色、坐标、数值参数和数学函数。');
  const code = `
 @group(0) @binding(0) var<storage,read> source:array<u32>;
 @group(0) @binding(1) var<storage,read_write> result:array<u32>;
 @group(0) @binding(2) var<storage,read> params:array<f32>;
 @compute @workgroup_size(128)
 fn main(@builtin(global_invocation_id) id:vec3u){
   let i=id.x;
   if(i>=arrayLength(&source)){return;}
   let xy=vec2f(f32(i%u32(params[0])),params[2]+f32(i/u32(params[0])));
   let uv=(xy+vec2f(.5))/vec2f(params[0],params[1]);
   let rgba=unpack4x8unorm(source[i]);
   let rgb=rgba.rgb;
   ${bindings.join('\n')}
   let outColor:vec3f=(${expr});
   result[i]=pack4x8unorm(vec4f(saturate(outColor),rgba.a));
 }`;
  return { code, params: new Float32Array(p) };
}
export async function tryGpu({ program, rgba, width, height }: Invocation) {
  if (!program.wgsl || !rgba) return;
  const { code, params } = pixelShader(program);
  if (!navigator.gpu) return;
  let run: Awaited<ReturnType<typeof kernel>>;
  try {
    run = await kernel(code);
  } catch (err) {
    if (err instanceof Error && /validation|shader|wgsl|compile/i.test(err.name + err.message))
      throw Error('WGSL 编译失败 · ' + err.message);
    return;
  }
  params[0] = width;
  params[1] = height;
  const step = Math.floor(tilePixels / width);
  const output = new Uint8Array(rgba.byteLength);
  for (let y = 0; y < height; y += step) {
    params[2] = y;
    const n = width * Math.min(step, height - y);
    const offset = y * width * 4;
    try {
      await run(new Uint8Array(rgba, offset, n * 4), params, n, undefined, output.subarray(offset, offset + n * 4));
    } catch {
      // Still have the complete unmodified input for the JS fallback.
      return;
    }
  }
  return output.buffer;
}
