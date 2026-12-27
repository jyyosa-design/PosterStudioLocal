import { tryGpu } from './pixelShader';
import { execute, type Invocation } from './engine';
import { z } from 'zod';

const coord = z.number().finite().min(-32000).max(32000);
const path = z
  .object({
    points: z.array(coord).min(4).max(16384),
    color: z.string().regex(/^#[a-f0-9]{6}$/i),
    width: z.number().min(0.05).max(200).default(1),
    alpha: z.number().min(0).max(1).default(1),
    fill: z.boolean().default(false),
  })
  .strict();
async function render(job: Invocation) {
  const { program, width, height } = job;
  const accelerated = await tryGpu(job);
  const output = accelerated ?? (await execute(job));
  if (program.kind === 'edit') {
    if (
      !Array.isArray(output) ||
      !output.length ||
      output.length > 32 ||
      JSON.stringify(output).length > 64000
    )
      throw Error('请返回 1 至 32 项图层操作');
    return { operations: output };
  }
  // Run scripts in final coordinates. Only the transient vector raster is smaller.
  const scale = job.preview && program.kind === 'draw' ? Math.min(1, 1024 / Math.max(width, height)) : 1;
  const canvas = new OffscreenCanvas(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)));
  const ctx = canvas.getContext('2d')!;
  ctx.scale(canvas.width / width, canvas.height / height);
  if (output instanceof ArrayBuffer) {
    ctx.putImageData(new ImageData(new Uint8ClampedArray(output), width, height), 0, 0);
  } else {
    if (!Array.isArray(output) || !output.length || output.length > 2500)
      throw Error('请返回 1 至 2500 条路径');
    let count = 0;
    ctx.lineJoin = 'round';
    for (const item of output) {
      const line = path.safeParse(item);
      if (!line.success) throw Error('路径需要 points 数组、十六进制颜色和有效线宽、透明度');
      const { points, color, width: stroke, alpha, fill } = line.data;
      count += points.length;
      if (points.length % 2 || count > 160000) throw Error('坐标应成对出现，最多 8 万点');
      ctx.fillStyle = ctx.strokeStyle = color;
      ctx.lineWidth = stroke;
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.moveTo(points[0], points[1]);
      for (let i = 2; i < points.length; i += 2) ctx.lineTo(points[i], points[i + 1]);
      if (fill) ctx.fill();
      else ctx.stroke();
    }
  }
  let blob = await canvas.convertToBlob({ type: 'image/png' });
  if (blob.size > 19_900_000) blob = await canvas.convertToBlob({ type: 'image/webp', quality: 0.96 });
  if (blob.size > 19_900_000) throw Error('效果层体积超过素材限制，请减少噪点或调整画板。');
  return { blob, backend: accelerated ? 'WebGPU' : 'QuickJS' };
}
self.onmessage = async (event: MessageEvent<Invocation>) => {
  try {
    self.postMessage(await render(event.data));
  } catch (e) {
    self.postMessage({ error: e instanceof Error ? e.message.slice(0, 180) : '运行失败' });
  }
};
