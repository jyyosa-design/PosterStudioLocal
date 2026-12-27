import {
  assetIdFromSha256,
  MAX_SOURCE_IMAGE_EDGE,
  parseDesign,
  walkElements,
  type Asset,
  type DesignDocument,
  type DesignElement,
} from '@poster/design-schema';
import { previewImage, imageFor } from '../canvas/PosterCanvas';
import { directory } from '../services/directory';
import {
  findWorkspaceAssetBySha256,
  isLocalImage,
  listWorkspaceAndIndexedAssets,
  localBlob,
  localRequest,
  LOCAL_IMAGE_MB,
} from '../services/localWorkspace';
import { pathTo } from '../stores/layerTree';

const maxBytes = LOCAL_IMAGE_MB * 1_000_000,
  chunkSize = 512 * 1024;
const url = (id: string) => '/api/assets/' + id + '/file';
const digest = async (bytes: ArrayBuffer) =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (n) =>
    n.toString(16).padStart(2, '0'),
  ).join('');
type Entry = {
  file: File;
  width: number;
  height: number;
  assetId: string;
  sha256: string;
  sourceLabel?: string;
  persisted?: boolean;
  declaredSize?: number;
  release: () => void;
};
type Incoming = { id: string; size: number; name: string; offset: number; parts: ArrayBuffer[] };
export function editableImages(base: DesignDocument) {
  return walkElements(base.elements).filter(
    (e) =>
      e.type === 'image' &&
      e.src &&
      isLocalImage(e.src) &&
      e.src === url(e.assetId!) &&
      pathTo(base.elements, e.id).every((p) => p.visible && p.opacity > 0 && !p.locked && p.editable),
  );
}
function media(bytes: Uint8Array) {
  const s = String.fromCharCode(...bytes);
  if (s.startsWith('\x89PNG\r\n\x1a\n')) return 'image/png';
  if (s.startsWith('\xff\xd8\xff')) return 'image/jpeg';
  if (s.startsWith('RIFF') && s.slice(8, 12) === 'WEBP') return 'image/webp';
  throw Error('仅接收 PNG、JPEG 或 WebP 图片');
}
function describe({ assetId, width, height, sha256, file, declaredSize, persisted }: Entry) {
  return {
    ok: true,
    assetId,
    width,
    height,
    sha256,
    mime: file.type,
    size: declaredSize ?? file.size,
    ...(persisted ? { reused: true } : {}),
  };
}
export class CreationAssets {
  private workspace = directory;
  private incoming?: Incoming;
  private original?: { blob: Blob; id: string };
  private entries = new Map<string, Entry>();
  private stopped = new AbortController();
  get signal() {
    return this.stopped.signal;
  }
  get(id: string) {
    const item = this.entries.get(id);
    if (!item) throw Error(`素材不属于当前任务或不可用 (assetId: ${id})，请核对画稿图层、本地素材库或重新暂存`);
    return item;
  }
  async resolve(id: string) {
    const current = this.entries.get(id);
    if (current) return current;
    const all = await listWorkspaceAndIndexedAssets().catch(() => []);
    const found = all.find((a) => a.id === id);
    if (found) return this.registerPersisted(found, found.sha256 ?? found.creation?.sha256 ?? '');
    return this.get(id);
  }
  private registerPersisted(existing: Asset, sha256: string): Entry {
    const prev = this.entries.get(existing.id);
    if (prev) return prev;
    const entry: Entry = {
      assetId: existing.id,
      file: new File([], existing.name, { type: existing.mime }),
      width: existing.width,
      height: existing.height,
      sha256,
      persisted: true,
      declaredSize: existing.size,
      release: () => {},
    };
    this.entries.set(entry.assetId, entry);
    return entry;
  }
  dimensions() {
    return Object.fromEntries([...this.entries].map(([id, e]) => [id, { width: e.width, height: e.height }]));
  }
  list() {
    return [...this.entries.values()].map((e) => ({
      assetId: e.assetId,
      name: e.file.name,
      width: e.width,
      height: e.height,
      sha256: e.sha256,
      size: e.declaredSize ?? e.file.size,
      mime: e.file.type,
    }));
  }
  resetRoundTransfer() {
    this.incoming = undefined;
    this.original = undefined;
  }
  // Move ownership of branch dependencies only. Late transfers and all other
  // entries belong to the old round, including the one-shot original.
  fork(design:DesignDocument) {
    this.check();
    const branch = new CreationAssets();
    for (const layer of walkElements(design.elements)) {
      for (const id of [layer.assetId,layer.brushMask?.assetId]) {
        const entry=id && this.entries.get(id);
        if(entry){branch.entries.set(entry.assetId,entry);this.entries.delete(entry.assetId);}
      }
    }
    this.release();
    return branch;
  }
  release() {
    this.stopped.abort();
    this.incoming = undefined;
    this.original = undefined;
    for (const e of this.entries.values()) e.release();
    this.entries.clear();
  }
  check() {
    if (this.signal.aborted || this.workspace !== directory) throw Error('工作区或本轮任务已变更');
  }
  private limit(size: number) {
    if (!Number.isSafeInteger(size) || size < 12 || size > maxBytes)
      throw Error('单图最多 200 MB，每轮最多 32 张、400 MB');
    while (this.entries.size >= 32) {
      const oldestKey = this.entries.keys().next().value;
      if (!oldestKey) break;
      this.entries.get(oldestKey)?.release();
      this.entries.delete(oldestKey);
    }
    let used = [...this.entries.values()].reduce((n, item) => n + item.file.size, 0);
    while (used + size > 400_000_000 && this.entries.size > 0) {
      const oldestKey = this.entries.keys().next().value;
      if (!oldestKey) break;
      const old = this.entries.get(oldestKey)!;
      used -= old.file.size;
      old.release();
      this.entries.delete(oldestKey);
    }
    if (used + size > 400_000_000 || this.entries.size >= 32)
      throw Error('单图最多 200 MB，每轮最多 32 张、400 MB');
  }
  async lookup(sha256Raw: string) {
    this.check();
    const sha256 = sha256Raw.trim().toLowerCase();
    if (!/^[a-f0-9]{64}$/.test(sha256)) return { ok: true, found: false };
    for (const item of this.entries.values()) {
      if (item.sha256 === sha256) return { ...describe(item), found: true, reused: true };
    }
    const existing = await findWorkspaceAssetBySha256(sha256).catch(() => undefined);
    this.check();
    if (existing) {
      const entry = this.registerPersisted(existing, sha256);
      return { ...describe(entry), found: true, reused: true, localPath: existing.localPath };
    }
    return { ok: true, found: false };
  }
  async stage(blob: Blob, name: string, expected?: string, sourceLabel?: string) {
    this.check();
    if (blob.size > maxBytes) throw Error('单图最多 200 MB');
    const type = media(new Uint8Array(await blob.slice(0, 12).arrayBuffer()));
    const sha256 = await digest(await blob.arrayBuffer());
    if (expected !== undefined && expected !== sha256) throw Error('文件校验失败');
    this.check();
    for (const item of this.entries.values()) if (item.sha256 === sha256) return describe(item);
    const existing = await findWorkspaceAssetBySha256(sha256).catch(() => undefined);
    this.check();
    if (existing) {
      return describe(this.registerPersisted(existing, sha256));
    }
    this.limit(blob.size);
    const deterministicId = assetIdFromSha256(sha256);
    const file = new File([blob], name.slice(0, 180), { type });
    const { src, release } = await previewImage(file, deterministicId);
    try {
      const img = await imageFor(src),
        width = img.naturalWidth,
        height = img.naturalHeight;
      this.check();
      if (!width || !height || width * height > 64_000_000 || Math.max(width, height) > MAX_SOURCE_IMAGE_EDGE)
        throw Error('图片解码尺寸超限，请使用 6400 万像素以内的图片');
      this.limit(blob.size);
      const entry = { assetId: deterministicId, file, width, height, release, sha256, sourceLabel };
      this.entries.set(entry.assetId, entry);
      return describe(entry);
    } catch (e) {
      release();
      throw e;
    }
  }
  async transfer(a: Record<string, unknown>, original?: DesignElement) {
    this.check();
    if (a.action === 'lookup') {
      return this.lookup(String(a.sha256 ?? ''));
    }
    if (a.action === 'open' || a.action === 'source') {
      if (!original?.src) {
        if (a.action === 'source') throw Error('未授权原片');
        return { ok: true };
      }
      if (!this.original) this.original = { blob: await localBlob(original.src), id: original.id };
      this.check();
      const { blob, id } = this.original;
      if (id !== original.id) throw Error('原片已更换');
      if (a.action === 'open')
        return {
          ok: true,
          original: {
            elementId: id,
            size: blob.size,
            mime: blob.type,
            width: original.intrinsicWidth,
            height: original.intrinsicHeight,
            space: 'source, EXIF-oriented dimensions, original bytes and metadata',
          },
        };
      return transferChunk(a,blob,id);
    }
    if (typeof a.transfer !== 'string' || !a.transfer) throw Error('缺少传输编号');
    if (a.action === 'begin') {
      const size = Number(a.size);
      this.limit(size);
      this.incoming = { id: a.transfer, size, name: String(a.fileName), offset: 0, parts: [] };
      return { ok: true };
    }
    const stream = this.incoming;
    if (!stream || a.transfer !== stream.id) throw Error('传输已失效');
    if (a.action === 'part') {
      const offset = stream.offset;
      if (a.offset !== offset || typeof a.data !== 'string' || a.data.length > 700000)
        throw Error('分块顺序或长度错误');
      const part = Uint8Array.from(atob(a.data), (c) => c.charCodeAt(0));
      if (
        !part.length ||
        part.length !== Math.min(chunkSize, stream.size - offset) ||
        (await digest(part.buffer)) !== a.sha256 ||
        offset !== stream.offset
      )
        throw Error('分块校验失败');
      stream.parts.push(part.buffer);
      stream.offset += part.length;
      return { ok: true };
    }
    this.incoming = undefined;
    if (a.action === 'abort') return { ok: true };
    if (a.action !== 'end' || stream.offset !== stream.size || typeof a.sha256 !== 'string')
      throw Error('文件不完整');
    return this.stage(new Blob(stream.parts), stream.name, a.sha256);
  }
  // Persist only the accepted branch. Never use network upload or preserve
  // preview ids, paths or object URLs. A rejected candidate writes nothing.
  async accept<T>(
    source: DesignDocument,
    apply: (design: DesignDocument,anchor?:DesignDocument) => Promise<T> | T,
    labels?: ReadonlyMap<string, string>,
    anchor?:DesignDocument,
  ) {
    const copies = new Map<string, Asset>();
    const createdIds = new Set<string>();
    const resolve = async (id?: string) => {
      if (!id || !this.entries.has(id) || this.entries.get(id)?.persisted) return;
      if (!copies.has(id)) {
        this.check();
        const input = this.get(id);
        const existedBefore = await findWorkspaceAssetBySha256(input.sha256).catch(() => undefined);
        const data = new FormData();
        data.append('file', input.file);
        data.append('creationSha256', input.sha256);
        const label = input.sourceLabel ?? labels?.get(id);
        if (label) data.append('creationSource', label);
        data.append('category', '创作导入');
        const asset = (await localRequest('/assets', { method: 'POST', body: data })) as Asset;
        if (!existedBefore) createdIds.add(asset.id);
        copies.set(id, asset);
      }
      return copies.get(id);
    };
    try {
      const doc = parseDesign(source);
      for (const e of walkElements(doc.elements)) {
        const asset = await resolve(e.assetId);
        if (asset) {
          e.assetId = asset.id;
          e.src = asset.url;
        }
        const mask = await resolve(e.brushMask?.assetId);
        if (mask && e.brushMask) e.brushMask.assetId = mask.id;
      }
      this.check();
      const reviewed=anchor&&parseDesign(anchor);
      if(reviewed)for(const layer of walkElements(reviewed.elements)){
        const image=layer.assetId&&copies.get(layer.assetId);
        if(image){layer.assetId=image.id;layer.src=image.url;}
        const mask=layer.brushMask?.assetId&&copies.get(layer.brushMask.assetId);
        if(mask&&layer.brushMask)layer.brushMask.assetId=mask.id;
      }
      return await apply(parseDesign(doc),reviewed);
    } catch (e) {
      for (const id of createdIds)
        if (directory === this.workspace)
          await localRequest('/assets/' + id, { method: 'DELETE' }).catch(() => {});
      throw e;
    }
  }
}

export async function transferChunk(a:Record<string,unknown>,blob:Blob,id:string){
      const offset = Number(a.offset);
      if (
        a.elementId !== id ||
        !Number.isSafeInteger(offset) ||
        offset < 0 ||
        offset % chunkSize ||
        offset >= blob.size
      )
        throw Error('文件分块未授权');
      const buf = await blob.slice(offset, offset + chunkSize).arrayBuffer();
      const bytes = new Uint8Array(buf);
      let binary = '';
      for (let i = 0; i < bytes.length; i += 16384) binary += String.fromCharCode(...bytes.subarray(i, i + 16384));
      return { ok: true, data: btoa(binary), sha256: await digest(buf) };
}
