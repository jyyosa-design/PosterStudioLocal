import rawUrl from '../raw/raw.worker.ts?worker&url';
import rawBinary from 'raw-dist/wlibraw.wasm?url';
export let rawResources = { worker: new URL(rawUrl, location.href).href, wasm: new URL(rawBinary, location.href).href };
import acceleration from 'ort-dist/ort-wasm-simd-threaded.jsep.mjs?url';
import accelerationBinary from 'ort-dist/ort-wasm-simd-threaded.jsep.wasm?url';
export let rawAI = {
  mjs: new URL(acceleration, location.href).href,
  wasm: new URL(accelerationBinary, location.href).href,
  subject: new URL('/models/subject.onnx',location.href).href,
};
import loader from 'mp-dist/vision_wasm_internal.js?url';
import wasm from 'mp-dist/vision_wasm_internal.wasm?url';
export let faceResources = {wasmLoaderPath:loader,wasmBinaryPath:wasm,model:'/models/landmarks.task'};
export function createProgramWorker() {
  return new Worker(new URL('../editor/program/program.worker.ts', import.meta.url), { type: 'module' });
}
import cutoutUrl from '../advanced/cutout.worker.ts?worker&url';
import runtime from 'ort-dist/ort-wasm-simd-threaded.mjs?url';
import binary from 'ort-dist/ort-wasm-simd-threaded.wasm?url';

type CutoutResources = { worker: string; mjs: string; wasm: string; model: string };
export let cutoutResources: CutoutResources | undefined;
// App resources are already local. Keep each module's URL so worker imports
// and Wasm streaming do not require preloading the entire runtime into memory.
cutoutResources = {
  worker: cutoutUrl,
  mjs: new URL(runtime, location.href).href,
  wasm: new URL(binary, location.href).href,
  model: new URL(rawAI.subject, location.href).href
};
