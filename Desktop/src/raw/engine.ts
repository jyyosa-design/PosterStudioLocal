import type { RawParams } from '@poster/design-schema';
import { predecoder } from './predecode';
import { rawAI, rawResources } from '../services/offline';
export type Format = 'thumbnail' | 'preview' | 'design' | 'jpeg' | 'png' | 'png16';
export type PreviewRegion = { x: number; y: number; width: number; height: number };
export type RenderInput = {
  sourceId: string;
  file: File;
  params: RawParams;
  format: Format;
  cpu?: boolean;
  webgl?: boolean;
  full?: boolean;
  draft?: boolean;
  region?: PreviewRegion;
  overlay?: number;
  compare?: RawParams;
  metadataOnly?: boolean;
};
type RenderStats = {
  width: number;
  height: number;
  originalWidth: number;
  originalHeight: number;
  info: string;
  sensorTurns?: number;
  halfSize?: boolean;
  acceleratedDetail?: boolean;
  gpuHistogram?: boolean;
  clipping?: { shadowPercent: number; highlightPercent: number };
  subjectBox?: RawParams['crop'];
  backend: 'WebGPU' | 'WebGL 2' | 'CPU' | 'Native';
  fallback?: string;
  histogram?: number[][];
  thumbnail?: ArrayBuffer;
};
export type RenderResult = RenderStats & { blob: Blob; before?: Blob };
export type DisplayResult = RenderResult | (RenderStats & { frame: ImageData; before?: ImageData });
// A future native adapter gets the same versioned recipe and file, never a filesystem path.
// The caller owns lifecycle, transport and user permission. Browser is always the default.
export interface RawEngine {
  readonly version: 1;
  render(input: RenderInput, progress?: (value: number) => void): Promise<RenderResult>;
  renderPreview?(input: RenderInput, progress?: (value: number) => void): Promise<DisplayResult>;
  supersedePreview?(): void;
  close(): void;
}
export type EngineFactory = () => RawEngine;
export const browserEngine: EngineFactory = () => {
  const worker = new Worker(rawResources.worker, { type: 'module' });
  const warm = predecoder(worker, rawResources);
  let active: ((err: Error) => void) | undefined;
  let closed = false;
  let waiting = false;
  let idle: ReturnType<typeof setTimeout> | undefined;
  function releaseScratch() {
    worker.postMessage({ idle: true });
  }
  function close() {
    closed = true;
    clearTimeout(idle);
    warm.cancel();
    worker.terminate();
    active?.(Error('已取消处理'));
  }
  function run(input: RenderInput, progress?: (value: number) => void, direct = false) {
    return new Promise<DisplayResult>((resolve, reject) => {
      if (active || closed) return reject(Error('引擎忙或已关闭'));
      clearTimeout(idle);
      warm.cancelTimer();
      function done() {
        clearTimeout(timer);
        waiting = false;
        active = undefined;
        // Only send between jobs. The worker receives this before any later render.
        if (!closed) idle = setTimeout(releaseScratch, 120_000);
      }
      const timer = setTimeout(
        () => {
          active?.(Error('处理超时，请检查原片大小或切换 CPU'));
          close();
        },
        input.params.aiDenoise ? 600000 : 120000,
      );
      const fail = (e: Error) => {
        done();
        reject(e);
      };
      active = fail;
      worker.onerror = () => {
        fail(Error('无法加载 RAW 组件，请刷新或重新选择照片'));
        close();
      };
      worker.onmessage = ({ data }) => {
        if (typeof data.progress === 'number') {
          progress?.(data.progress);
          return;
        }
        done();
        if (data.error) reject(Error(data.error));
        else {
          if (direct && data.halfSize && !input.draft && !input.full)
            warm.schedule(input, data.originalWidth * data.originalHeight);
          resolve(data);
        }
      };
      const submit = () => {
        if (closed || active !== fail) return;
        waiting = false;
        try {
          worker.postMessage({ ...input, direct, resources: rawAI, wasm: rawResources.wasm });
        } catch (err) {
          fail(err as Error);
        }
      };
      // If zoom arrives during predecode, reuse that decode. A newer pan/fit
      // can supersede the waiting request without tying up the preview worker.
      const pending = direct && (input.full || input.params.aiDenoise) && warm.pending();
      if (pending) {
        waiting = true;
        void pending.then(submit);
      } else submit();
    });
  }
  return {
    version: 1,
    close,
    supersedePreview() {
      if (waiting) active?.(Error('预览参数已更新'));
      else if (active && !closed) worker.postMessage({ supersede: true });
    },
    async render(input, progress) {
      const result = await run(input, progress);
      if (!('blob' in result)) throw Error('导出结果不可用');
      return result;
    },
    renderPreview: (input, progress) => run(input, progress, true),
  };
};
