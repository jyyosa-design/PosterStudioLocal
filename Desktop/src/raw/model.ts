import { unzipSync } from 'fflate';
// Only accept the tested linear-RGB graph. Never run arbitrary graph data from a photo or MCP.
export async function installRawModel(file: File) {
  if (file.size > 80 * 1024 * 1024) throw Error('模型文件过大');
  let bytes = new Uint8Array(await file.arrayBuffer());
  if (file.name.toLowerCase().endsWith('.dtmodel')) {
    let found = false;
    const files = unzipSync(bytes, {
      filter: (f) => {
        if (found || !f.name.endsWith('/model_linear.onnx') || f.originalSize !== 31053823) return false;
        found = true;
        return true;
      },
    });
    bytes = Object.values(files)[0] as Uint8Array<ArrayBuffer>;
  }
  if (
    bytes?.length !== 31053823 ||
    Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (b) =>
      b.toString(16).padStart(2, '0'),
    ).join('') !== 'df957efadcc152c007d5d3b0917bdff9e41c0d4a0efe56584ef30b36393cd181'
  )
    throw Error('请选择 RawNIND 5.8.0 的原始 dtmodel 或其中的 model_linear.onnx');
  await rawModel(bytes.buffer);
}
export async function rawModel(write?: ArrayBuffer | null): Promise<ArrayBuffer | undefined> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('poster:raw:model', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('weights');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result,
        tx = db.transaction('weights', write === undefined ? 'readonly' : 'readwrite'),
        store = tx.objectStore('weights');
      const req =
        write === undefined
          ? store.get('linear')
          : write
            ? store.put(write, 'linear')
            : store.delete('linear');
      tx.onabort = () => reject(tx.error);
      tx.oncomplete = () => resolve(write === undefined ? req.result : undefined);
      db.close();
    };
  });
}
