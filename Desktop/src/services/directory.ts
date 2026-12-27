/// <reference lib="dom.asynciterable" />
import { folderId } from '@poster/design-schema';
import type { RecoveryBackend } from '../recovery/contract';
import type { Asset, Project, ProjectVersion } from '@poster/design-schema';

export type Table = 'projects' | 'history' | 'templates' | 'presets' | 'assets' | 'files' | 'batches';
export interface RecordsStore {
  get<T>(table: Table, id: string): Promise<T | undefined>;
  all<T>(table: Table): Promise<T[]>;
  put(table: Table, id: string, value: unknown): Promise<void>;
  remove(table: Table, id: string): Promise<void>;
}
type Directory = FileSystemDirectoryHandle;
type Binding = { handle: Directory; workspaceId: string };
type ProjectFile = { project: Project; history: ProjectVersion[] };
const validId = /^local-[a-f0-9-]{36}$/;
const extension: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const missing = (e: unknown) => e instanceof DOMException && e.name === 'NotFoundError';
export let directory: DirectoryWorkspace | undefined;
export function folderChanged() {
  if (directory) window.dispatchEvent(new Event('poster-folder-write'));
}

export async function binding(account: string, value?: Binding | null): Promise<Binding | undefined> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open('poster-directory-bindings', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('directories');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  try {
    return await new Promise<Binding | undefined>((resolve, reject) => {
      const tx = db.transaction('directories', value === undefined ? 'readonly' : 'readwrite');
      const store = tx.objectStore('directories');
      const req = value === null ? store.delete(account) : value ? store.put(value, account) : store.get(account);
      tx.oncomplete = () => resolve(value ?? req.result);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}
async function assertBinding(account: string, root: Directory, id: string) {
  const current = await binding(account);
  if (!current || current.workspaceId !== id || !(await current.handle.isSameEntry(root)))
    throw Error('工作区已在其他标签页更换或解绑。请先保留未保存的修改，再重新打开页面。');
}
export async function forgetBinding(account: string, previous: Binding) {
  await navigator.locks.request('poster:bind', async () => {
    const current = await binding(account);
    if (!current) return;
    if (current.workspaceId !== previous.workspaceId)
      throw Error('默认目录已更换，请刷新后再操作。');
    await binding(account, null);
  });
}
export async function readJson<T>(folder: Directory, name: string): Promise<T | undefined> {
  try {
    const file = await (await folder.getFileHandle(name)).getFile();
    if (!file.size) throw Error(name + ' 是空文件，请检查工作区或备份。');
    return JSON.parse(await file.text());
  } catch (e) {
    if (missing(e)) return;
    throw e;
  }
}
// createWritable stages writes. Keep project and its history in one file so
// an interrupted save can never commit a new head without the matching history.
export async function write(folder: Directory, name: string, data: string | Blob) {
  const handle = await folder.getFileHandle(name, { create: true });
  let stream: FileSystemWritableFileStream | undefined;
  try {
    stream = await handle.createWritable();
    await stream.write(data);
    await stream.close();
  } catch (e) {
    await stream?.abort().catch(() => {});
    if (!(await handle.getFile()).size) await folder.removeEntry(name).catch(() => {});
    throw e;
  }
}
async function remove(folder: Directory, name: string) {
  try {
    await folder.removeEntry(name);
  } catch (e) {
    if (!missing(e)) throw e;
  }
}
type Marker = { format: number; account: string; id: string };
export async function connect(handle: Directory, account: string, expected?: string) {
  return navigator.locks.request('poster:bind', async () => {
    if (expected) await assertBinding(account, handle, expected);
    let marker = await readJson<Marker>(handle, 'workspace.json');
    if (!marker) {
      if (expected) throw Error('原工作区标识丢失，请检查文件夹后重新选择。');
      for await (const name of handle.keys()) {
        if (!name.startsWith('.')) throw Error('请选择空文件夹或已有的海报工作区，以免混入其他文件。');
      }
      marker = { format: 1, account, id: crypto.randomUUID() };
      await write(handle, 'workspace.json', JSON.stringify(marker));
    }
    if (marker.format !== 1 || !folderId.safeParse(marker.id).success || (expected && marker.id !== expected))
      throw Error('工作区版本或标识不匹配，请重新选择。');
    if (marker.account !== account) throw Error('此文件夹已绑定其他账号，请选择自己的工作区。');
    const workspace = new DirectoryWorkspace(handle, marker);
    await workspace.init();
    await binding(account, { handle, workspaceId: marker.id });
    directory = workspace;
    return workspace;
  });
}

class DirectoryWorkspace {
  folders = new Map<Table, Directory>();
  constructor(
    readonly root: Directory,
    readonly marker: Marker,
  ) {}
  async init() {
    for (const name of ['projects', 'assets', 'templates', 'presets', 'files', 'batches'] as const)
      this.folders.set(name, await this.root.getDirectoryHandle(name, { create: true }));
    await this.root.getDirectoryHandle('fonts', { create: true });
    await this.root.getDirectoryHandle('recovery', { create: true });
  }
  async discardUnlinkedFile(id: string, type: string) {
    if (!validId.test(id) || !extension[type]) throw Error('素材文件名无效');
    return remove(this.folders.get('files')!, id + '.' + extension[type]);
  }
  recovery(): RecoveryBackend {
    const run = <T>(fn: (folder: Directory) => Promise<T>) =>
      this.transaction(async () => fn(await this.root.getDirectoryHandle('recovery')));
    function fileName(id: string) {
      if (!/^[a-f0-9-]{36}$/.test(id)) throw Error('恢复稿标识不正确');
      return id + '.json';
    }
    return {
      name: '工作区恢复稿',
      readAll: () =>
        run(async (folder) => {
          const result: string[] = [];
          for await (const name of folder.keys()) {
            if (/^[a-f0-9-]{36}\.json$/.test(name))
              result.push(await (await (await folder.getFileHandle(name)).getFile()).text());
          }
          return result;
        }),
      put: (id, raw) => run((folder) => write(folder, fileName(id), raw)),
      remove: (id) => run((folder) => remove(folder, fileName(id))),
    };
  }
  async transaction<T>(fn: (store: RecordsStore) => Promise<T>): Promise<T> {
    return navigator.locks.request('poster:bind', {mode:'shared'}, () =>
      navigator.locks.request('poster:workspace:' + this.marker.id, async () => {
      await assertBinding(this.marker.account, this.root, this.marker.id);
      const marker = await readJson<Marker>(this.root, 'workspace.json');
      if (marker?.id !== this.marker.id || marker.account !== this.marker.account || marker.format !== 1)
        throw Error('工作区已变更，请重新打开。');
      const tx = new DirectoryRecords(this.folders);
      try {
        return await fn(tx);
      } catch (e) {
        if (e instanceof DOMException)
          throw Error('本地文件读写失败，请检查目录权限、素材和可用空间。' + e.name);
        throw e;
      }
    }));
  }
}
class DirectoryRecords implements RecordsStore {
  private pending = new Map<string, ProjectVersion[]>();
  constructor(private folders: Map<Table, Directory>) {}
  private folder(table: Table) {
    return this.folders.get(table === 'history' ? 'projects' : table)!;
  }
  private check(id: string) {
    if (!validId.test(id)) throw Error('本地文件标识无效');
  }
  async get<T>(table: Table, id: string): Promise<T | undefined> {
    this.check(id);
    if (table === 'files') {
      const asset = await this.get<Asset>('assets', id);
      if (!asset) return;
      const file = await (await this.folder(table).getFileHandle(id + '.' + extension[asset.mime])).getFile();
      if (file.size !== asset.size) throw Error('素材文件已损坏或被替换');
      return file as T;
    }
    if (table === 'projects' || table === 'history') {
      const row = await readJson<ProjectFile>(this.folder(table), id + '.json');
      if (!row) return;
      if (row.project?.id !== id || !Array.isArray(row.history)) throw Error('项目文件损坏，请检查备份。');
      return (table === 'history' ? row.history : row.project) as T;
    }
    const entry = await readJson<T & { id: string }>(this.folder(table), id + '.json');
    if (entry && entry.id !== id) throw Error('工作区文件与索引不一致');
    return entry;
  }
  async all<T>(table: Table) {
    const rows: T[] = [];
    for await (const name of this.folder(table).keys()) {
      const id = name.slice(0, -5);
      if (!name.endsWith('.json') || !validId.test(id)) continue;
      const row = await this.get<T>(table, id);
      if (row !== undefined) rows.push(row);
    }
    return rows;
  }
  async put(table: Table, id: string, value: unknown) {
    this.check(id);
    if (table === 'history') {
      this.pending.set(id, value as ProjectVersion[]);
      return;
    }
    if (table === 'files') {
      const blob = value as Blob;
      return write(this.folder(table), id + '.' + extension[blob.type], blob);
    }
    if (table === 'projects') {
      const history = this.pending.get(id);
      if (!history) throw Error('缺少项目历史');
      value = { project: value, history };
    }
    await write(this.folder(table), id + '.json', JSON.stringify(value));
  }
  async remove(table: Table, id: string) {
    this.check(id);
    if (table === 'history') return;
    if (table === 'files') {
      throw Error('删除素材原图需要文件类型');
    }
    await remove(this.folder(table), id + '.json');
  }
}
