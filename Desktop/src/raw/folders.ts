import exifr from 'exifr';
import { rawParamsSchema } from '@poster/design-schema';
import type { Photo } from './catalog';

export const photoPattern =
  /\.(arw|srf|sr2|dng|cr2|cr3|crw|nef|nrw|orf|rw2|raf|pef|srw|3fr|iiq|mos|mrw|x3f|rwl|raw|jpe?g|png|webp|posterraw)$/i;
export const maxFile = 200 * 1024 * 1024;

export type Binding = { id: string; folder: string; handle: FileSystemDirectoryHandle };
export type Library = { folders: string[]; bindings: Binding[] };
export const emptyLibrary: Library = { folders: [], bindings: [] };
export const join = (parent: string, name: string) => (parent ? parent + '/' + name : name);
export const parentOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')));
export const leaf = (path: string) => path.split('/').at(-1)!;
export const within = (path: string, base: string) => !base || path === base || path.startsWith(base + '/');
export const colors = ['无标签', '红色', '橙色', '绿色', '蓝色', '紫色'];
export const swatches = ['transparent', '#f3574a', '#e99822', '#2c9968', '#497bda', '#9c6dd5'];
export const neutral = rawParamsSchema.parse({});
export const edited = (p: Photo) => JSON.stringify(p.params) !== JSON.stringify(neutral);
export function foldersOf(lib: Library, photos: Photo[]) {
  const paths = new Set<string>();
  for (let path of [...lib.folders, ...photos.map((p) => p.folder)]) {
    while (path && !paths.has(path)) {
      paths.add(path);
      path = parentOf(path);
    }
  }
  return [...paths].sort((a, b) => a.localeCompare(b, 'zh-CN', { numeric: true }));
}
export function cleanName(name: string) {
  const value = name.trim();
  if (!value || value === '.' || value === '..' || /[\\/\x00-\x1f]/.test(value) || value.length > 156)
    throw Error('请输入有效名称，不能包含斜杠。');
  return value;
}
export function uniqueFolder(paths: string[], base: string) {
  let value = base;
  for (let n = 2; paths.includes(value); n++) value = base + ' (' + n + ')';
  return value;
}
export async function taken(file: File) {
  try {
    const meta = await exifr.parse(await file.slice(0, 256 * 1024).arrayBuffer(), {
      pick: ['DateTimeOriginal', 'CreateDate'],
    });
    const value = meta?.DateTimeOriginal ?? meta?.CreateDate;
    if (value instanceof Date && Number.isFinite(+value)) return +value;
  } catch {}
  return file.lastModified;
}
export const picker =
  typeof window === 'undefined'
    ? undefined
    : (
        window as Window & {
          showDirectoryPicker?: (o: { mode: 'read' }) => Promise<FileSystemDirectoryHandle>;
        }
      ).showDirectoryPicker?.bind(window);
type Reader = FileSystemDirectoryHandle & {
  requestPermission?: (o: { mode: 'read' }) => Promise<PermissionState>;
};
export async function linkedFile(binding: Binding | undefined, link: NonNullable<Photo['link']>) {
  if (!binding) throw Error('关联已失效，请重新关联文件夹。');
  try {
    let dir = binding.handle;
    const parts = link.path.split('/');
    for (const part of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(part);
    const file = await (await dir.getFileHandle(parts.at(-1)!)).getFile();
    if (file.size === link.size && file.lastModified === link.modified) return file;
  } catch {
    throw Error('原片不可用，请挂载原目录并在图库中刷新关联。');
  }
  throw Error('磁盘原片已改变，请在图库中刷新关联。');
}
// Reading directory metadata never copies the source into the browser catalog.
export async function scan(
  binding: Binding,
  photos: Photo[],
  progress: (text: string) => void,
  live: () => boolean,
) {
  const root = binding.handle as Reader;
  if (root.requestPermission && (await root.requestPermission({ mode: 'read' })) !== 'granted')
    throw Error('请允许读取该文件夹。');
  const seen = new Map(photos.filter((p) => p.link?.root === binding.id).map((p) => [p.link!.path, p]));
  const changes: Photo[] = [];
  const folders: string[] = [];
  let count = 0,
    skipped = 0;
  async function visit(dir: FileSystemDirectoryHandle, relative: string) {
    folders.push(foldersOfPath(binding.folder, relative));
    for await (const item of dir.values()) {
      if (!live()) throw Error('已停止扫描');
      if (item.name.startsWith('.')) continue;
      const path = join(relative, item.name);
      if (item.kind === 'directory') {
        await visit(item as FileSystemDirectoryHandle, path);
        continue;
      }
      if (!photoPattern.test(item.name) || /\.posterraw$/i.test(item.name)) continue;
      const file = await (item as FileSystemFileHandle).getFile();
      if (!file.size || file.size > maxFile) {
        skipped++;
        continue;
      }
      count++;
      if (count % 10 === 0) progress('扫描关联文件夹 · ' + count + ' 张');
      const old = seen.get(path);
      seen.delete(path);
      if (old && old.link!.size === file.size && old.link!.modified === file.lastModified) {
        if (old.missing) changes.push({ ...old, missing: false });
        continue;
      }
      const link = { root: binding.id, path, size: file.size, modified: file.lastModified };
      const base = old ?? {
        id: crypto.randomUUID(),
        name: file.name,
        folderFormat: 1 as const,
        folder: foldersOfPath(binding.folder, relative),
        stars: 0,
        added: Date.now(),
        params: neutral,
      };
      changes.push({ ...base, link, missing: false, thumbnail: undefined, taken: await taken(file) });
    }
  }
  await visit(root, '');
  for (const row of seen.values()) if (!row.missing) changes.push({ ...row, missing: true });
  return { folders, changes, count, skipped, missing: seen.size };
}
function foldersOfPath(base: string, path: string) {
  return path ? join(base, path) : base;
}
