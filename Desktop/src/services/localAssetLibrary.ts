/// <reference lib="dom.asynciterable" />
import { assetIdFromSha256, MAX_SOURCE_IMAGE_EDGE, type Asset } from '@poster/design-schema';
import { currentAccount } from './account';
import { directory } from './directory';

export type IndexedFolder = {
  id: string;
  account: string;
  name: string;
  diskPath?: string;
  handle: FileSystemDirectoryHandle;
  count: number;
  updatedAt: string;
};

type StoredIndexedAsset = {
  key: string;
  account: string;
  folderId: string;
  relativePath: string;
  localPath?: string;
  sha256: string;
  fileHandle: FileSystemFileHandle;
  asset: Asset;
  favorite?: { name: string; date: string };
};

const DB_NAME = 'poster-local-asset-library';
const MAX_INDEXED_FILES = 800;
const MAX_DEPTH = 4;
const MAX_FILE_BYTES = 200 * 1_000_000;
const MAX_PIXELS = 64_000_000;
const libraryChanged = 'poster-asset-library-changed';

function activeAccountId(): string {
  return directory?.marker.account ?? currentAccount()?.id ?? 'local';
}

function mimeForName(name: string): string | undefined {
  const lower = name.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  return undefined;
}

function joinDiskPath(base: string | undefined, relativePath: string): string | undefined {
  const trimmed = base?.trim();
  if (!trimmed) return undefined;
  const win = trimmed.includes('\\') || /^[a-zA-Z]:/.test(trimmed);
  const sep = win ? '\\' : '/';
  const cleanBase = trimmed.replace(/[\\/]+$/, '');
  const cleanRel = relativePath.split('/').join(sep);
  return cleanBase + sep + cleanRel;
}

async function sha256Hex(buffer: ArrayBuffer): Promise<string> {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', buffer)), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');
}

let dbPromise: Promise<IDBDatabase> | undefined;
function openLibraryDb(): Promise<IDBDatabase> | undefined {
  if (typeof indexedDB === 'undefined') return undefined;
  return (dbPromise ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains('folders')) req.result.createObjectStore('folders', { keyPath: 'id' });
      if (!req.result.objectStoreNames.contains('entries')) req.result.createObjectStore('entries', { keyPath: 'key' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }));
}

function idbReq<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function withLibraryTx<T>(
  mode: IDBTransactionMode,
  fn: (folders: IDBObjectStore, entries: IDBObjectStore) => Promise<T>,
): Promise<T | undefined> {
  const open = openLibraryDb();
  if (!open) return undefined;
  const db = await open;
  const tx = db.transaction(['folders', 'entries'], mode);
  const done = new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new Error('无法读写本地素材索引'));
  });
  const result = await fn(tx.objectStore('folders'), tx.objectStore('entries'));
  await done;
  return result;
}

export function notifyAssetLibraryChanged() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(libraryChanged));
}

export function onAssetLibraryChanged(listener: () => void) {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener(libraryChanged, listener);
  return () => window.removeEventListener(libraryChanged, listener);
}

async function ensureReadPermission(handle: FileSystemHandle): Promise<boolean> {
  const h = handle as unknown as {
    queryPermission?: (opts: { mode: 'read' }) => Promise<PermissionState>;
    requestPermission?: (opts: { mode: 'read' }) => Promise<PermissionState>;
  };
  if (!h.queryPermission) return true;
  const state = await h.queryPermission({ mode: 'read' });
  if (state === 'granted') return true;
  if (h.requestPermission) return (await h.requestPermission({ mode: 'read' })) === 'granted';
  return false;
}

async function scanDirectoryHandle(
  root: FileSystemDirectoryHandle,
  folderId: string,
  account: string,
  diskPath?: string,
): Promise<StoredIndexedAsset[]> {
  const found: { handle: FileSystemFileHandle; relativePath: string; category: string }[] = [];
  async function walk(dir: FileSystemDirectoryHandle, prefix: string, depth: number) {
    if (depth > MAX_DEPTH || found.length >= MAX_INDEXED_FILES) return;
    for await (const [name, entry] of dir.entries()) {
      if (name.startsWith('.') || found.length >= MAX_INDEXED_FILES) continue;
      const rel = prefix ? `${prefix}/${name}` : name;
      if (entry.kind === 'directory') {
        await walk(entry as FileSystemDirectoryHandle, rel, depth + 1);
      } else if (entry.kind === 'file' && mimeForName(name)) {
        const category = prefix ? prefix.split('/')[0].slice(0, 60) : root.name.slice(0, 60) || '本地目录';
        found.push({ handle: entry as FileSystemFileHandle, relativePath: rel, category });
      }
    }
  }
  await walk(root, '', 0);
  const rows = new Map<string, StoredIndexedAsset>();
  for (const item of found) {
    try {
      const file = await item.handle.getFile();
      const mime = file.type && ['image/png', 'image/jpeg', 'image/webp'].includes(file.type)
        ? file.type
        : mimeForName(file.name);
      if (!mime || file.size < 12 || file.size > MAX_FILE_BYTES) continue;
      const sha256 = await sha256Hex(await file.arrayBuffer());
      const id = assetIdFromSha256(sha256);
      const key = `${account}:${id}`;
      if (rows.has(key)) continue;
      const bitmap = await createImageBitmap(file);
      const { width, height } = bitmap;
      bitmap.close();
      if (!width || !height || width * height > MAX_PIXELS || width > MAX_SOURCE_IMAGE_EDGE || height > MAX_SOURCE_IMAGE_EDGE)
        continue;
      const url = `/api/assets/${id}/file`;
      const localPath = joinDiskPath(diskPath, item.relativePath);
      const asset: Asset = {
        id,
        sha256,
        localPath,
        libraryFolderId: folderId,
        relativePath: item.relativePath,
        name: file.name.slice(0, 190),
        category: item.category,
        scope: 'personal',
        url,
        thumbnailUrl: url,
        width,
        height,
        size: file.size,
        mime,
        ownerId: account,
        createdAt: new Date(file.lastModified || Date.now()).toISOString(),
      };
      rows.set(key, {
        key,
        account,
        folderId,
        relativePath: item.relativePath,
        localPath,
        sha256,
        fileHandle: item.handle,
        asset,
      });
    } catch {
      // Skip unreadable or corrupted files without aborting the directory index.
    }
  }
  return [...rows.values()];
}

export async function listIndexedFolders(account = activeAccountId()): Promise<IndexedFolder[]> {
  const all = await withLibraryTx('readonly', async (folders) => idbReq<IndexedFolder[]>(folders.getAll()));
  return (all ?? []).filter((f) => f.account === account).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function listIndexedAssets(account = activeAccountId()): Promise<Asset[]> {
  const all = await withLibraryTx('readonly', async (_, entries) => idbReq<StoredIndexedAsset[]>(entries.getAll()));
  return (all ?? [])
    .filter((e) => e.account === account)
    .map((e) => e.asset)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function listIndexedFavorites(account = activeAccountId()): Promise<Asset[]> {
  const all = await withLibraryTx('readonly', async (_, entries) => idbReq<StoredIndexedAsset[]>(entries.getAll()));
  return (all ?? [])
    .filter((e) => e.account === account && e.favorite)
    .map((e) => ({ ...e.asset, name: e.favorite!.name, createdAt: e.favorite!.date }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function toggleIndexedFavorite(
  id: string,
  name: string,
  favorite: boolean,
  account = activeAccountId(),
): Promise<boolean> {
  const updated = await withLibraryTx('readwrite', async (_, entries) => {
    const key = `${account}:${id}`;
    const row = await idbReq<StoredIndexedAsset | undefined>(entries.get(key));
    if (!row) return false;
    if (favorite) row.favorite ??= { name, date: new Date().toISOString() };
    else delete row.favorite;
    await idbReq(entries.put(row));
    return true;
  });
  if (updated) notifyAssetLibraryChanged();
  return !!updated;
}

export async function getIndexedAsset(id: string, account = activeAccountId()): Promise<Asset | undefined> {
  const row = await withLibraryTx('readonly', async (_, entries) =>
    idbReq<StoredIndexedAsset | undefined>(entries.get(`${account}:${id}`)),
  );
  return row?.asset;
}

export async function findIndexedBySha256(sha256: string, account = activeAccountId()): Promise<Asset | undefined> {
  if (!/^[a-f0-9]{64}$/i.test(sha256)) return undefined;
  return getIndexedAsset(assetIdFromSha256(sha256), account);
}

export async function getIndexedBlob(id: string, account = activeAccountId()): Promise<Blob | undefined> {
  const row = await withLibraryTx('readonly', async (_, entries) =>
    idbReq<StoredIndexedAsset | undefined>(entries.get(`${account}:${id}`)),
  );
  if (!row) return undefined;
  try {
    if (!(await ensureReadPermission(row.fileHandle))) return undefined;
    return await row.fileHandle.getFile();
  } catch {
    return undefined;
  }
}

export async function linkAssetFolder(diskPath?: string, account = activeAccountId()): Promise<IndexedFolder> {
  const picker = (
    window as unknown as {
      showDirectoryPicker?: (opts: { mode: 'read' }) => Promise<FileSystemDirectoryHandle>;
    }
  ).showDirectoryPicker;
  if (!picker) throw new Error('无法关联本地目录，请使用导入素材。');
  const handle = await picker({ mode: 'read' });
  const existing = await listIndexedFolders(account);
  let targetId: string = crypto.randomUUID();
  for (const folder of existing) {
    if (await folder.handle.isSameEntry(handle).catch(() => false)) {
      targetId = folder.id;
      diskPath = diskPath?.trim() || folder.diskPath;
      break;
    }
  }
  return saveFolderIndex(targetId, account, handle, diskPath);
}

export async function rescanAssetFolder(
  folderId: string,
  diskPath?: string,
  account = activeAccountId(),
): Promise<IndexedFolder> {
  const folder = (await listIndexedFolders(account)).find((f) => f.id === folderId);
  if (!folder) throw new Error('未找到已关联的本地素材目录');
  if (!(await ensureReadPermission(folder.handle))) throw new Error('需要授予该本地文件夹的读取权限');
  return saveFolderIndex(folder.id, account, folder.handle, diskPath !== undefined ? diskPath : folder.diskPath);
}

async function saveFolderIndex(
  folderId: string,
  account: string,
  handle: FileSystemDirectoryHandle,
  diskPath?: string,
): Promise<IndexedFolder> {
  const scanned = await scanDirectoryHandle(handle, folderId, account, diskPath);
  const record: IndexedFolder = {
    id: folderId,
    account,
    name: handle.name,
    diskPath: diskPath?.trim() || undefined,
    handle,
    count: scanned.length,
    updatedAt: new Date().toISOString(),
  };
  await withLibraryTx('readwrite', async (folders, entries) => {
    const oldEntries = await idbReq<StoredIndexedAsset[]>(entries.getAll());
    const prevFavorites = new Map<string, StoredIndexedAsset['favorite']>();
    for (const old of oldEntries) {
      if (old.account === account && old.folderId === folderId) {
        if (old.favorite) prevFavorites.set(old.key, old.favorite);
        await idbReq(entries.delete(old.key));
      }
    }
    for (const row of scanned) {
      const fav = prevFavorites.get(row.key);
      if (fav) row.favorite = fav;
      const existing = await idbReq<StoredIndexedAsset | undefined>(entries.get(row.key));
      if (existing && existing.folderId !== folderId) {
        if (existing.favorite && !row.favorite) row.favorite = existing.favorite;
      }
      await idbReq(entries.put(row));
    }
    await idbReq(folders.put(record));
  });
  notifyAssetLibraryChanged();
  return record;
}

export async function unlinkAssetFolder(folderId: string, account = activeAccountId()): Promise<void> {
  await withLibraryTx('readwrite', async (folders, entries) => {
    const all = await idbReq<StoredIndexedAsset[]>(entries.getAll());
    for (const row of all) {
      if (row.account === account && row.folderId === folderId) {
        await idbReq(entries.delete(row.key));
      }
    }
    await idbReq(folders.delete(folderId));
  });
  notifyAssetLibraryChanged();
}
