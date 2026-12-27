import type { Psd } from 'ag-psd';
function run<T>(worker: Worker, data: unknown, transfer: Transferable[] = []): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      worker.terminate();
      reject(Error('PSD 转换超时，原项目没有被修改'));
    }, 45_000);
    const close = () => {
      clearTimeout(timer);
      worker.terminate();
    };
    worker.onmessage = (e) => {
      close();
      e.data.ok ? resolve(e.data) : reject(Error(e.data.error));
    };
    worker.onerror = () => {
      close();
      reject(Error('PSD 转换器加载失败，请重试'));
    };
    try {
      worker.postMessage(data, transfer);
    } catch (error) {
      close();
      reject(error);
    }
  });
}
let offlineReader: string | undefined;
export function setReader(url: string) {
  offlineReader = url;
}
function reader() {
  return offlineReader
    ? new Worker(offlineReader, { type: 'module' })
    : new Worker(new URL('./psd.worker.ts', import.meta.url), { type: 'module' });
}
export async function readPsdFile(buffer: ArrayBuffer) {
  return (await run<{ psd: Psd }>(reader(), { op: 'read', buffer }, [buffer])).psd;
}
export async function writePsdFile(psd: Psd, worker: Worker) {
  return new Blob([(await run<{ buffer: ArrayBuffer }>(worker, { op: 'write', psd })).buffer], {
    type: 'image/vnd.adobe.photoshop',
  });
}
