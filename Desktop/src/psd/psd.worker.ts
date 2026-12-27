/// <reference lib="webworker" />
import { initializeCanvas, readPsd, type Psd } from 'ag-psd';
import { inspectPsdHeader, PSD_LIMITS } from './limits';
initializeCanvas(
  (w, h) => new OffscreenCanvas(w, h) as unknown as HTMLCanvasElement,
  (w, h) => new ImageData(w, h),
);
// Transfer layer buffers instead of cloning a second decoded copy onto the UI thread.
function takePixels(psd: Psd) {
  const buffers = new Set<ArrayBuffer>();
  const layers = [...(psd.children ?? [])];
  while (layers.length) {
    const layer = layers.pop()!;
    if (layer.children) layers.push(...layer.children);
    for (const target of [layer, layer.mask, layer.realMask]) {
      if (!target?.imageData) continue;
      const { width, height, data } = target.imageData;
      target.imageData = { width, height, data };
      if (data.buffer instanceof ArrayBuffer) buffers.add(data.buffer);
    }
  }
  return [...buffers];
}
self.onmessage = (event: MessageEvent<{ op: 'read'; buffer: ArrayBuffer }>) => {
  try {
    if (event.data.op === 'read') {
      inspectPsdHeader(event.data.buffer);
      const psd = readPsd(event.data.buffer, {
        useImageData: true,
        skipThumbnail: true,
        skipCompositeImageData: true,
        skipLinkedFilesData: true,
        totalMemoryLimit: PSD_LIMITS.decodedBytes,
      });
      self.postMessage({ ok: true, psd }, takePixels(psd));
    }
  } catch (error) {
    self.postMessage({ ok: false, error: error instanceof Error ? error.message : 'PSD 转换失败' });
  }
};
