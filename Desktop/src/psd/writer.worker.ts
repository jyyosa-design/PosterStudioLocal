/// <reference lib="webworker" />
import { initializeCanvas, writePsdUint8Array, type Psd } from 'ag-psd';
import { PSD_LIMITS, exactPsdBuffer } from './limits';
initializeCanvas(
  (w, h) => new OffscreenCanvas(w, h) as unknown as HTMLCanvasElement,
  (w, h) => new ImageData(w, h),
);
self.onmessage = (event: MessageEvent<{ op: 'write'; psd: Psd }>) => {
  try {
    const bytes = writePsdUint8Array(event.data.psd, {
      generateThumbnail: false,
      trimImageData: true,
      noBackground: true,
    });
    if (bytes.length > PSD_LIMITS.exportBytes)
      throw Error('分层 PSD 超过 100 MB，请减小画布或减少大型图片图层');
    const buffer = exactPsdBuffer(bytes);
    self.postMessage({ ok: true, buffer }, [buffer]);
  } catch (error) {
    self.postMessage({ ok: false, error: error instanceof Error ? error.message : 'PSD 转换失败' });
  }
};
