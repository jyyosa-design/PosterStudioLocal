import { env, Tensor, InferenceSession } from 'onnxruntime-web/webgpu';
import { rawModel } from './model';
import type { SourcePixels } from './sampling';
import { sampler } from './sampling';
import { developCpu, parameters } from './lumen';
import type { RawParams } from '@poster/design-schema';
export type Resources = { mjs: string; wasm: string; subject: string };
async function session(res: Resources, cpu: boolean, model: string | ArrayBuffer) {
  env.wasm.numThreads = 1;
  env.wasm.wasmPaths = { mjs: res.mjs, wasm: res.wasm };
  const options = { executionProviders: cpu || !navigator.gpu ? ['wasm'] : ['webgpu', 'wasm'] };
  return typeof model === 'string'
    ? InferenceSession.create(model, options)
    : InferenceSession.create(new Uint8Array(model), options);
}
export async function segment(source: SourcePixels, res: Resources, sky: boolean, neutral: RawParams) {
  const w = 320,
    n = w * w;
  const data = sampler(source, {
    sw: source.width,
    sh: source.height,
    left: 0,
    top: 0,
    columns: w,
    rows: w,
    turns: 0,
    rotated: false,
    width: w,
    height: w,
  })(0, w);
  developCpu(data, parameters(neutral));
  const alpha = new Uint8Array(n);
  if (sky) {
    // Top-connected bright/blue areas only. The UI labels this as an estimate.
    const queue: number[] = [];
    const visit = (k: number) => {
      if (k < 0 || k >= n * 0.78 || alpha[k]) return;
      const r = data[k * 4] / 65535,
        g = data[k * 4 + 1] / 65535,
        b = data[k * 4 + 2] / 65535;
      const weight = Math.min(
        1,
        (g + 0.4 * (b - r) - 0.31) * 5,
        (0.18 + r - g) * 9,
        (0.16 + b - r) * 10,
        (0.78 - k / n) * 8,
      );
      if (weight <= 0.04) return;
      alpha[k] = Math.round(255 * weight);
      queue.push(k);
    };
    for (let x = 0; x < w; x++) visit(x);
    for (let i = 0; i < queue.length; i++) {
      const k = queue[i];
      if (k % w) visit(k - 1);
      if (k % w < w - 1) visit(k + 1);
      visit(k + w);
      visit(k - w);
    }
  } else {
    const net = await session(res, true, res.subject);
    try {
      const input = new Float32Array(n * 3),
        mean = [0.485, 0.456, 0.406],
        std = [0.229, 0.224, 0.225];
      let max = 1;
      for (let k = 0; k < data.length; k++) if (k % 4 !== 3) max = Math.max(max, data[k]);
      for (let i = 0; i < n; i++)
        for (let c = 0; c < 3; c++) input[i + c * n] = (data[4 * i + c] / max - mean[c]) / std[c];
      const key = net.outputNames[0],
        out = await net.run({ [net.inputNames[0]]: new Tensor('float32', input, [1, 3, w, w]) }, [key]);
      const arr = out[key].data as Float32Array;
      let lo = 1,
        hi = 0;
      for (const v of arr) {
        lo = Math.min(lo, v);
        hi = Math.max(hi, v);
      }
      if (hi - lo > 0.02)
        for (let k = 0; k < n; k++)
          alpha[k] = Math.round(255 * Math.min(1, Math.max(0, ((arr[k] - lo) / (hi - lo) - 0.04) / 0.92)));
      out[key].dispose();
    } finally {
      await net.release();
    }
  }
  if (!alpha.some((v) => v > 64))
    throw Error('未识别到' + (sky ? '天空' : '主体') + '，请改用渐变或画笔蒙版');
  return alpha;
}
// RawNIND linear model, NCHW in linear Rec.2020. Reflect context, discard
// unreliable borders, feather adjacent tiles. Keep just one row of accumulators.
export async function denoise(src: SourcePixels, res: Resources, cpu: boolean) {
  const model = await rawModel();
  if (!model) throw Error('请在「细节」中载入 RawNIND 模型或将 AI 降噪设为 0');
  const { data, width: w, height: h, channels: c } = src;
  if (!(data instanceof Uint16Array) || c < 3) throw Error('AI 降噪需要彩色 RAW 原片');
  const net = await session(res, cpu, model);
  const side = 512,
    N = side * side,
    step = 400,
    pad = 56,
    overlap = 20;
  const acc = new Float32Array(w * (step + overlap * 2) * 4);
  const output = new Uint16Array(data.length);
  function reflect(x: number, n: number) {
    const u = Math.abs(x) % (2 * n);
    return u >= n ? 2 * n - u - 1 : u;
  }
  const weight = Float32Array.from({ length: side }, (_, i) =>
    Math.min(1, (Math.min(i, side - 1 - i) - pad + overlap + 0.5) / (2 * overlap)),
  );
  try {
    self.postMessage({ progress: 0 });
    for (let y = 0; y < h; y += step) {
      for (let x = 0; x < w; x += step) {
        const input = new Float32Array(N * 3);
        for (let j = 0; j < side; j++)
          for (let i = 0; i < side; i++) {
            const k = (reflect(y + j - pad, h) * w + reflect(x + i - pad, w)) * c,
              z = j * side + i;
            const r = data[k] / 65535,
              g = data[k + 1] / 65535,
              b = data[k + 2] / 65535;
            input[z] = 0.627404 * r + 0.329283 * g + 0.043313 * b;
            input[z + N] = 0.069097 * r + 0.91954 * g + 0.011362 * b;
            input[z + 2 * N] = 0.016391 * r + 0.088013 * g + 0.895595 * b;
          }
        const tensor = new Tensor('float32', input, [1, 3, side, side]);
        const out = (await net.run({ [net.inputNames[0]]: tensor }))[net.outputNames[0]],
          a = out.data as Float32Array;
        let num = 0,
          den = 0;
        for (let i = 0; i < a.length; i++) {
          num += input[i];
          den += a[i];
        }
        // The linear model's output can have negative gain.
        const scale = num ? num / den : 0;
        if (!Number.isFinite(scale) || a.length !== N * 3) throw Error('降噪模型输出无效');
        for (let j = pad - overlap; j < side - pad + overlap; j++)
          for (let i = pad - overlap; i < side - pad + overlap; i++) {
            const u = i + x - pad,
              v = j + y - pad;
            if (u < 0 || u >= w || v < 0 || v >= h) continue;
            const k = ((j - pad + overlap) * w + u) * 4,
              z = j * side + i;
            const R = a[z] * scale,
              G = a[z + N] * scale,
              B = a[z + 2 * N] * scale,
              f = weight[i] * weight[j];
            acc[k] += (1.660491 * R - 0.587641 * G - 0.07285 * B) * f;
            acc[k + 1] += (-0.12455 * R + 1.1329 * G - 0.00835 * B) * f;
            acc[k + 2] += (-0.018151 * R - 0.100579 * G + 1.11873 * B) * f;
            acc[k + 3] += f;
          }
        tensor.dispose();
        out.dispose();
      }
      const end = y + step >= h ? h : y + step - overlap;
      for (let j = Math.max(0, y - overlap); j < end; j++)
        for (let i = 0; i < w; i++) {
          const k = ((j - y + overlap) * w + i) * 4,
            o = (j * w + i) * c;
          for (let b = 0; b < 3; b++)
            output[o + b] = Math.round(65535 * Math.min(1, Math.max(0, acc[k + b] / acc[k + 3])));
          if (c === 4) output[o + 3] = data[o + 3];
        }
      self.postMessage({ progress: Math.round((end / h) * 100) });
      acc.copyWithin(0, step * w * 4);
      acc.fill(0, 2 * overlap * w * 4);
    }
    return output;
  } finally {
    await net.release();
  }
}
