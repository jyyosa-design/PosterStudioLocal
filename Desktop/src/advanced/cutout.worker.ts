import { InferenceSession, Tensor, env } from 'onnxruntime-web/wasm';
import mjs from 'ort-dist/ort-wasm-simd-threaded.mjs?url';
import wasm from 'ort-dist/ort-wasm-simd-threaded.wasm?url';

const side = 320,
  pixels = side * side;
env.wasm.numThreads = 1;
self.onmessage = async ({data:{pixels:data,resources}}:MessageEvent<{
  pixels:Uint8ClampedArray;resources?:{mjs:string;wasm:string;model:string}
}>) => {
  try {
    env.wasm.wasmPaths = {
      mjs: resources?.mjs??new URL(mjs, self.location.href).href,
      wasm: resources?.wasm??new URL(wasm, self.location.href).href,
    };
    const mean = [0.485, 0.456, 0.406],
      std = [0.229, 0.224, 0.225];
    const rgb = new Float32Array(pixels * 3);
    let max = 1;
    for (let i = 0; i < pixels; i++) max = Math.max(max, data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);
    for (let i = 0; i < pixels; i++)
      for (let c = 0; c < 3; c++) rgb[c * pixels + i] = (data[4 * i + c] / max - mean[c]) / std[c];
    const session = await InferenceSession.create(resources?.model??'/models/subject.onnx', { executionProviders: ['wasm'] });
    self.postMessage({ progress: true });
    const name = session.outputNames[0];
    const result = await session.run(
      { [session.inputNames[0]]: new Tensor('float32', rgb, [1, 3, side, side]) },
      [name],
    );
    const values = result[name].data as Float32Array;
    let lo = 1,
      hi = 0;
    for (const v of values) {
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
    if (!Number.isFinite(hi) || hi - lo < 0.02) {
      self.postMessage({ empty: true });
      return;
    }
    const alpha = new Uint8Array(pixels);
    for (let i = 0; i < pixels; i++) {
      const a = (values[i] - lo) / (hi - lo);
      alpha[i] = Math.round(255 * Math.max(0, Math.min(1, (a - 0.04) / 0.92)));
    }
    self.postMessage({ alpha });
  } catch (err) {
    console.warn('Subject segmentation unavailable', err);
    self.postMessage({ error: true });
  }
};
