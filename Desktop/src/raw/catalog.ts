import { maxFile, linkedFile, emptyLibrary, type Library } from './folders';
import { rawParamsSchema, type RawParams } from '@poster/design-schema';
import { z } from 'zod';
export type Photo = {
  id: string;
  name: string;
  folderFormat?: 1;
  folder: string;
  params: RawParams;
  stars: number;
  added: number;
  taken?: number;
  label?: number;
  missing?: boolean;
  link?: { root: string; path: string; size: number; modified: number };
  previous?: RawParams;
  thumbnail?: ArrayBuffer;
  thumbVersion?: number;
  versions?: { name: string; params: RawParams }[];
};
export { maxFile, photoPattern } from './folders';
const header = z
  .object({
    version: z.literal(1),
    name: z
      .string()
      .min(1)
      .max(255)
      .regex(/^[^/\\]+$/),
    params: rawParamsSchema,
    stars: z.number().int().min(0).max(5),
  })
  .strict();
export function archive(photo: Photo, file: File) {
  const { params, stars, name } = photo;
  const metadata = new TextEncoder().encode(JSON.stringify({ version: 1, name, params, stars }));
  const length = new DataView(new ArrayBuffer(4));
  length.setUint32(0, metadata.length);
  return new Blob(['PSRAW1', length.buffer, metadata, file], { type: 'application/octet-stream' });
}
export async function unpack(file: File) {
  if (file.size > maxFile + 262154 || (await file.slice(0, 6).text()) !== 'PSRAW1')
    throw Error('不是有效的原片归档');
  const n = new DataView(await file.slice(6, 10).arrayBuffer()).getUint32(0);
  if (n > 262144 || file.size <= n + 10) throw Error('归档数据不完整');
  const meta = header.parse(JSON.parse(await file.slice(10, n + 10).text()));
  return { ...meta, file: new File([file.slice(10 + n)], meta.name) };
}
// Match a re-import on a second computer without exposing a local path.
export async function sourceId(file: File | ArrayBuffer) {
  const bytes = new Uint8Array(
    await crypto.subtle.digest('SHA-256', file instanceof ArrayBuffer ? file : await file.arrayBuffer()),
  );
  const hex = Array.from(bytes.slice(0, 16), (b) => b.toString(16).padStart(2, '0')).join('');
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    '4' + hex.slice(13, 16),
    'a' + hex.slice(17, 20),
    hex.slice(20),
  ].join('-');
}
// WebKit can expose IndexedDB while rejecting Blob and File values. Use bounded
// binary records, stored atomically with metadata, without a local path.
const chunkSize = 4 * 1024 * 1024;
const range = (id: string) => IDBKeyRange.bound([id, 0], [id, Infinity]);
type Chunk = { name: string; bytes: ArrayBuffer };
export function catalog(scope: string) {
  let db: Promise<IDBDatabase> | undefined;
  function open() {
    return (db ??= new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('poster:raw:1:' + scope, 1);
      req.onupgradeneeded = () => {
        req.result.createObjectStore('catalog');
        req.result.createObjectStore('originals');
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    }));
  }
  async function transaction<T>(
    write: boolean,
    act: (meta: IDBObjectStore, files: IDBObjectStore) => IDBRequest<T>,
  ) {
    const connection = await open();
    return new Promise<T>((resolve, reject) => {
      const tx = connection.transaction(['catalog', 'originals'], write ? 'readwrite' : 'readonly');
      tx.onabort = () => reject(tx.error ?? Error('无法写入应用相册'));
      try {
        const request = act(tx.objectStore('catalog'), tx.objectStore('originals'));
        tx.oncomplete = () => resolve(request.result);
      } catch (e) {
        tx.abort();
        reject(e);
      }
    });
  }
  return {
    async all() {
      const records: Photo[] = await transaction(false, (m) => m.getAll());
      return records
        .map((p) => ({
          ...p,
          folder: !p.folderFormat && p.folder === '单张导入' ? '' : p.folder,
          folderFormat: 1 as const,
          params: rawParamsSchema.parse(p.params),
        }))
        .sort((a, b) => b.added - a.added);
    },
    async library(): Promise<Library> {
      return (await transaction(false, (_, s) => s.get('raw:library'))) ?? emptyLibrary;
    },
    async file(id: string): Promise<File> {
      const row: Photo | undefined = await transaction(false, (m) => m.get(id));
      if (row?.link) {
        const lib: Library = await transaction(false, (_, s) => s.get('raw:library'));
        return linkedFile(
          lib?.bindings.find((b) => b.id === row.link!.root),
          row.link,
        );
      }
      const chunks: Chunk[] = await transaction(false, (_, s) => s.getAll(range(id)));
      if (chunks.length)
        return new File(
          chunks.map((c) => c.bytes),
          chunks[0].name,
        );
      const legacy = await transaction(false, (_, s) => s.get(id));
      if (legacy instanceof File) return legacy;
      throw Error('本机没有该原片，请重新导入。');
    },
    // A late thumbnail must never resurrect a removed photo or undo an edit in another tab.
    async cache(photo: Photo) {
      await transaction(true, (m) => {
        const request = m.get(photo.id);
        request.onsuccess = () => {
          const row: Photo | undefined = request.result;
          if (
            row &&
            JSON.stringify(row.params) === JSON.stringify(photo.params) &&
            row.link?.modified === photo.link?.modified
          )
            m.put({ ...row, thumbnail: photo.thumbnail, thumbVersion: 2 }, photo.id);
        };
        return request;
      });
    },
    save(p: Photo, original?: ArrayBuffer) {
      return transaction(true, (m, s) => {
        if (original) {
          s.delete(p.id);
          s.delete(range(p.id));
          for (let offset = 0; offset < original.byteLength; offset += chunkSize) {
            s.put({ name: p.name, bytes: original.slice(offset, offset + chunkSize) }, [p.id, offset]);
          }
        }
        return m.put(p, p.id);
      });
    },
    async organize(lib: Library, photos: Photo[], removed: string[] = []) {
      await transaction(true, (m, s) => {
        for (const row of photos) m.put(row, row.id);
        for (const id of removed) {
          m.delete(id);
          s.delete(id);
          s.delete(range(id));
        }
        return s.put(lib, 'raw:library');
      });
    },
    async sync(photos: Photo[], expected: Photo[]) {
      if (!photos.length) return;
      // Check the same snapshots the user reviewed inside this write transaction.
      const snapshots = new Map(expected.map((p) => [p.id, p]));
      let stale = false;
      try {
        await transaction(true, (m) => {
          const requests = photos.map((row) => {
            const read = m.get(row.id);
            read.onsuccess = () => {
              if (stale) return;
              const before = snapshots.get(row.id);
              const actual: Photo | undefined = read.result;
              if (
                !before ||
                !actual ||
                JSON.stringify(rawParamsSchema.parse(actual.params)) !== JSON.stringify(before.params) ||
                actual.link?.modified !== before.link?.modified ||
                actual.missing
              ) {
                stale = true;
                m.transaction.abort();
                return;
              }
              m.put({ ...actual, params: row.params, previous: before.params, thumbnail: undefined }, row.id);
            };
            return read;
          });
          return requests[0];
        });
      } catch (e) {
        if (stale) throw Error('照片已变更或离线，本次批量调整没有写入。请刷新后重试。');
        throw e;
      }
    },
    remove(id: string) {
      return transaction(true, (m, s) => {
        s.delete(id);
        s.delete(range(id));
        return m.delete(id);
      });
    },
    close() {
      void db?.then((d) => d.close()).catch(() => {});
    },
  };
}
