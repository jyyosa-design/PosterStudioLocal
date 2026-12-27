import { cutoutResources } from '../services/offline';
import { maskSurface } from '../canvas/brushMask';

export async function segment(image: CanvasImageSource, signal: AbortSignal, progress?: () => void) {
  signal.throwIfAborted();
  const input = maskSurface(320, 320);
  input.fillStyle = '#fff';
  input.fillRect(0, 0, 320, 320);
  input.drawImage(image, 0, 0, 320, 320);
  const worker = cutoutResources
    ? new Worker(cutoutResources.worker, { type: 'module' })
    : new Worker(new URL('./cutout.worker.ts', import.meta.url), { type: 'module' });
  const stop = AbortSignal.any([signal, AbortSignal.timeout(60000)]);
  try {
    const alpha = await new Promise<Uint8Array>((resolve, reject) => {
      stop.addEventListener('abort', () => reject(Error('抠图已取消或超时')), { once: true });
      worker.onerror = () => reject(Error('模型加载失败，请检查本地模型或使用画笔手动编辑。'));
      worker.onmessage = ({ data }) => {
        if (data.progress) {
          progress?.();
          return;
        }
        if (data.alpha?.length === 320 * 320) resolve(data.alpha);
        else
          reject(
            Error(data.empty ? '没有识别到明显主体，请用画笔编辑。' : '当前环境无法运行模型，请使用画笔编辑。'),
          );
      };
      worker.postMessage({ pixels: input.getImageData(0, 0, 320, 320).data, resources: cutoutResources });
    });
    return maskSurface(320, 320, alpha).canvas;
  } finally {
    worker.terminate();
  }
}
