import {
  assetIdFromSha256,
  MAX_SOURCE_IMAGE_EDGE,
  validateBatchSpec,
  type BatchDraft,
  hydratePreset,
  parseDesign,
  parsePresetInput,
  walkElements,
  type Asset,
  type DesignDocument,
  type DesignPreset,
  type Project,
  type ProjectVersion,
  type Template,
  type User,
} from '@poster/design-schema';
import { directory, folderChanged, type RecordsStore, type Table } from './directory';
import { ApiError } from './errors';
import {
  findIndexedBySha256,
  getIndexedAsset,
  getIndexedBlob,
  listIndexedAssets,
  listIndexedFavorites,
  toggleIndexedFavorite,
} from './localAssetLibrary';

export const localUser: User = {
  id: 'local',
  workspaceId: 'local',
  role: 'designer',
  workspaceMode: 'local-only',
  name: '本机工作区',
  email: '',
};
const makeId = () => 'local-' + crypto.randomUUID();
async function transact<T>(_tables: Table[], write: boolean, fn: (tx: RecordsStore) => Promise<T>) {
  if (!directory) throw Error('本机工作区尚未打开');
  const result = await directory.transaction(fn);
  if (write) folderChanged();
  return result;
}
function list<T>(tx: RecordsStore, table: Table) {
  return tx.all<T>(table);
}
const recent = (a: { createdAt: string }, b: { createdAt: string }) => b.createdAt.localeCompare(a.createdAt);
const localPattern = /^\/api\/assets\/(local-[a-f\d-]+)\/file$/;
export const isLocalImage = (src: string) => localPattern.test(src);
export async function localBlob(src: string) {
  const id = src.match(localPattern)?.[1];
  if (!id) throw Error('无效的本机素材引用');
  const file = await transact(['files'], false, (tx) => tx.get<Blob>('files', id));
  if (file) return file;
  const indexed = await getIndexedBlob(id);
  if (indexed) return indexed;
  throw Error('本机素材不存在');
}
async function sha256Hex(buffer: ArrayBuffer): Promise<string> {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', buffer)), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');
}
export async function findWorkspaceAssetBySha256(sha256: string): Promise<Asset | undefined> {
  const normalized = sha256.trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(normalized)) return undefined;
  const indexed = await findIndexedBySha256(normalized);
  if (indexed && (await getIndexedBlob(indexed.id))) return indexed;
  const id = assetIdFromSha256(normalized);
  return transact(['assets'], false, async (tx) => {
    const direct = await tx.get<Asset>('assets', id);
    if (direct) return direct;
    const all = await list<Asset>(tx, 'assets');
    return all.find((a) => a.sha256 === normalized || a.creation?.sha256 === normalized);
  });
}
export async function listWorkspaceAndIndexedAssets(): Promise<Asset[]> {
  const [stored, indexed] = await Promise.all([
    transact(['assets'], false, (tx) => list<Asset>(tx, 'assets')),
    listIndexedAssets(),
  ]);
  const seen = new Set(stored.map((a) => a.id));
  return [...stored, ...indexed.filter((a) => !seen.has(a.id))].sort(recent);
}
export const LOCAL_IMAGE_MB = 200;
const MAX_IMAGE_BYTES = LOCAL_IMAGE_MB * 1_000_000;
const MAX_IMAGE_PIXELS = 64_000_000;

export class ImageSizeError extends Error {
  readonly targetWidth: number;
  readonly targetHeight: number;
  constructor(width: number, height: number) {
    const scale = Math.min(MAX_SOURCE_IMAGE_EDGE / width, MAX_SOURCE_IMAGE_EDGE / height, Math.sqrt(MAX_IMAGE_PIXELS / (width * height)));
    super(`图片尺寸过大（${width}×${height}），单边上限 ${MAX_SOURCE_IMAGE_EDGE} 像素，总计最多 ${MAX_IMAGE_PIXELS / 10000} 万像素。`);
    this.targetWidth = Math.max(1, Math.floor(width * scale));
    this.targetHeight = Math.max(1, Math.floor(height * scale));
  }
}

export async function resizeForImport(file: File, size: ImageSizeError) {
  const canvas = document.createElement('canvas');
  canvas.width = size.targetWidth;
  canvas.height = size.targetHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw Error('无法缩小图片，请在本机缩小后重新导入。');
  const bitmap = await createImageBitmap(file, {
    resizeWidth: canvas.width, resizeHeight: canvas.height, resizeQuality: 'high',
  });
  try {
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  } finally {
    bitmap.close();
  }
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, file.type, 0.94));
  canvas.width = canvas.height = 0;
  if (!blob || blob.type !== file.type) throw Error('无法生成缩小的图片，请手动缩小后导入。');
  if (blob.size > MAX_IMAGE_BYTES) throw Error(`缩小后仍超过 ${LOCAL_IMAGE_MB} MB，请压缩后重新导入。`);
  return new File([blob], file.name, { type: file.type });
}

async function addAsset(data: FormData) {
  const file = data.get('file');
  if (
    !(file instanceof File) ||
    !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) ||
    file.size > MAX_IMAGE_BYTES
  )
    throw Error(`请选择 ${LOCAL_IMAGE_MB} MB 以内的 PNG、JPG 或 WebP 图片`);
  const bitmap = await createImageBitmap(file);
  const { width, height } = bitmap;
  bitmap.close();
  if (width * height > MAX_IMAGE_PIXELS || width > MAX_SOURCE_IMAGE_EDGE || height > MAX_SOURCE_IMAGE_EDGE)
    throw new ImageSizeError(width, height);
  const expectedSha = String(data.get('creationSha256') || '').trim().toLowerCase();
  const computedSha = await sha256Hex(await file.arrayBuffer());
  if (expectedSha && expectedSha !== computedSha) throw Error('图片内容哈希校验不匹配');
  const sourceLabel = String(data.get('creationSource') || '').trim().slice(0, 80);
  const indexed = await findIndexedBySha256(computedSha);
  if (indexed && !expectedSha && (await getIndexedBlob(indexed.id))) return indexed;
  const id = assetIdFromSha256(computedSha),
    url = '/api/assets/' + id + '/file';
  const asset: Asset = {
    sha256: computedSha,
    ...(expectedSha && { creation: { sha256: computedSha, sourceLabel: sourceLabel || undefined } }),
    id,
    url,
    thumbnailUrl: url,
    width,
    height,
    mime: file.type,
    name: file.name.slice(0, 190),
    category: String(data.get('category') || '通用'),
    scope: 'personal',
    size: file.size,
    createdAt: new Date().toISOString(),
    ownerId: directory?.marker.account ?? localUser.id,
  };
  return transact(['files', 'assets'], true, async (tx) => {
    const direct = await tx.get<Asset>('assets', id);
    if (direct) return direct;
    const all = await list<Asset>(tx, 'assets');
    for (const item of all) {
      if (item.sha256 === computedSha || item.creation?.sha256 === computedSha) return item;
      if (!item.sha256 && !item.creation?.sha256 && item.size === file.size && item.mime === file.type) {
        const oldBlob = await tx.get<Blob>('files', item.id).catch(() => undefined);
        if (oldBlob && (await sha256Hex(await oldBlob.arrayBuffer())) === computedSha) {
          item.sha256 = computedSha;
          await tx.put('assets', item.id, item);
          return item;
        }
      }
    }
    await tx.put('files', id, file);
    try {
      await tx.put('assets', id, asset);
    } catch (error) {
      if (directory) await directory.discardUnlinkedFile(id, file.type).catch(() => {});
      throw error;
    }
    return asset;
  });
}
async function validateAssets(tx: RecordsStore, d: DesignDocument) {
  for (const element of [d, ...(d.boards ?? [])].flatMap((b) => walkElements(b.elements))) {
    const mask=element.brushMask;
    if(mask?.assetId){
      const asset=await tx.get<Asset>('assets',mask.assetId);
      if(element.type!=='image'||!asset||asset.mime!=='image/png'||asset.width!==mask.width||asset.height!==mask.height)
        throw Error('原尺寸蒙版缺失或不匹配');
    }
    if (directory && element.src && !isLocalImage(element.src)) throw Error('工作区仅允许使用本地图片');
    if (!element.src?.startsWith('/api/')) continue;
    const key = element.src.match(localPattern)?.[1];
    if (!key || key !== element.assetId || (!(await tx.get('assets', key)) && !(await getIndexedAsset(key))))
      throw Error('设计包含无效的本机图片，请替换后保存。');
  }
}
async function removeAsset(id: string) {
  return transact(['projects','history','templates','presets','assets','files','batches'], true, async (tx) => {
    const drafts = directory ? await list<BatchDraft>(tx, 'batches') : [];
    if (drafts.some(d => d.spec.imageOverrides.some(o => o.assetId === id)))
      throw Error('此图片已在批量草稿中使用，无法删除。');
    const designs = [
      ...drafts.map(d => d.template),
      ...(await list<Project>(tx, 'projects')),
      ...(await list<Template>(tx, 'templates')),
      ...(await list<DesignPreset>(tx, 'presets')),
      ...(await list<ProjectVersion[]>(tx, 'history')).flat(),
    ];
    if (
      designs.some((item) =>
        [item.design, ...(item.design.boards ?? [])]
          .flatMap((b) => walkElements(b.elements))
          .some((e) => e.assetId === id || e.brushMask?.assetId === id),
      )
    )
      throw Error('此图片已在设计、版本历史或预设中使用，无法删除。');
    // Remove metadata first on disk. A failed cleanup can then only leave an
    // unreferenced image, never a visible asset with a missing file.
    const asset = await tx.get<Asset>('assets', id);
    await tx.remove('assets', id);
    if (directory) {
      if (asset) await directory.discardUnlinkedFile(id, asset.mime);
    } else await tx.remove('files', id);
  });
}
interface ProjectInput {
  name: string;
  version: number;
  folder: string;
  design: DesignDocument;
  thumbnail?: string;
  versionId?: string;
}
async function projects(tx: RecordsStore, id: string, action: string, method: string, input: ProjectInput) {
  if (!id && method === 'GET')
    return (await list<Project>(tx, 'projects')).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const previous = id ? await tx.get<Project>('projects', id) : undefined;
  if (id && !previous) throw new ApiError('这台设备上未找到该设计', 404);
  if (method === 'GET' && previous && !action) return previous;
  if (method === 'GET' && previous && action === 'version')
    return { version: previous.version, updatedAt: previous.updatedAt };
  if (method === 'DELETE' && previous) {
    await tx.remove('projects', id);
    await tx.remove('history', id);
    return;
  }
  const duplicate = action === 'duplicate';
  const versions: ProjectVersion[] =
    previous && !duplicate ? ((await tx.get<ProjectVersion[]>('history', id)) ?? []) : [];
  if (action === 'versions') return versions;
  if (previous && !duplicate && input.version !== previous.version)
    throw new ApiError('其他窗口已保存新版本，请刷新后重试', 409);
  const restore = action === 'restore' ? versions.find((v) => v.id === input.versionId) : undefined;
  if (action === 'restore' && !restore) throw Error('未找到该历史版本');
  const design = parseDesign(restore?.design ?? (duplicate ? previous?.design : input.design));
  await validateAssets(tx, design);
  const create = !previous || duplicate;
  const now = new Date().toISOString();
  const name = duplicate ? previous?.name + '（副本）' : restore ? previous?.name : input.name;
  const next: Project = {
    id: create ? makeId() : id,
    ownerId: directory?.marker.account ?? localUser.id,
    name: name?.trim().slice(0, 200) || '未命名海报',
    design,
    folder: input.folder ?? previous?.folder ?? '',
    version: create ? 1 : previous.version + 1,
    thumbnail: restore ? null : (input.thumbnail ?? previous?.thumbnail ?? null),
    createdAt: create ? now : previous.createdAt,
    updatedAt: now,
  };
  versions.unshift({
    id: makeId(),
    projectId: next.id,
    version: next.version,
    createdAt: now,
    createdBy: directory?.marker.account ?? localUser.id,
    design,
  });
  await tx.put('history', next.id, versions.slice(0, 30));
  await tx.put('projects', next.id, next);
  return next;
}

// These request names are dispatched in-process. There is no HTTP fallback.
export async function localRequest(path: string, options: RequestInit): Promise<unknown> {
  const url = new URL(path, location.origin);
  const [, resource, id, action] = url.pathname.split('/');
  const method = options.method ?? 'GET',
    write = method !== 'GET';
  const input = typeof options.body === 'string' ? JSON.parse(options.body) : {};
  if (resource === 'batches' && directory) {
    const ownerId = directory.marker.account;
    // Keep a local template snapshot, so a saved batch survives deleting the template.
    return directory.transaction(async tx => {
      if (!id && method === 'GET')
        return (await tx.all<BatchDraft>('batches')).sort(recent)
          .map(({ template, spec, ...row }) => ({...row, templateName: template.name, rowCount: spec.rows.length}));
      const previous = id ? await tx.get<BatchDraft>('batches', id) : undefined;
      if (id && !previous) throw new ApiError('未找到本地批量草稿', 404);
      if (method === 'DELETE' && id) return tx.remove('batches', id);
      if (method === 'GET') return previous;
      if (previous ? method !== 'PUT' || input.version !== previous.version : method !== 'POST')
        throw new ApiError('批量草稿已变化，请重新载入。', 409);
      const template = previous?.template ?? await tx.get<Template>('templates', input.templateId);
      if (!template) throw Error('请先在本地工作区保存模板。');
      const issue = validateBatchSpec(input.spec).find(i => i.severity === 'error');
      if (issue) throw Error(issue.message);
      await validateAssets(tx, template.design);
      const now = new Date().toISOString();
      const draft: BatchDraft = {id: previous?.id ?? makeId(), name: input.name, ownerId, template,
        spec: input.spec, version: (previous?.version ?? 0) + 1, createdAt: previous?.createdAt ?? now, updatedAt: now};
      await tx.put('batches', draft.id, draft);
      return draft;
    });
  }
  if (resource === 'assets') {
    if(id==='favorites'){
      type Stored=Asset & {favorite?:{name:string;date:string}};
      if(!write){
        const [storedFavs, indexedFavs] = await Promise.all([
          transact(['assets'],false,async tx=>(await list<Stored>(tx,'assets')).filter(a=>a.favorite).map(a=>({...a,name:a.favorite!.name,createdAt:a.favorite!.date}))),
          listIndexedFavorites(),
        ]);
        const seen = new Set(storedFavs.map((a) => a.id));
        return [...storedFavs, ...indexedFavs.filter((a) => !seen.has(a.id))].sort(recent);
      }
      if(method!=='PUT'||typeof input.favorite!=='boolean')throw Error('无效的收藏操作');
      const {src,name,width,height,favorite}=input;
      const key=src.match(localPattern)?.[1];
      if(key){
        const foundInStore = await transact(['assets'],false,tx=>tx.get<Stored>('assets',key));
        if(foundInStore)return transact(['assets'],true,async tx=>{
          const a=await tx.get<Stored>('assets',key);
          if(!a)throw Error('未找到原图');
          if(favorite)a.favorite??={name,date:new Date().toISOString()};
          else delete a.favorite;
          await tx.put('assets',key,a);
          return {ok:true};
        });
        if(await toggleIndexedFavorite(key,name,favorite))return {ok:true};
        throw Error('未找到原图');
      }
      throw Error('请先导入本机图片');
    }
    if (method === 'POST' && options.body instanceof FormData) return addAsset(options.body);
    if (method === 'DELETE') return removeAsset(id);
    if (!write) return listWorkspaceAndIndexedAssets();
  }
  if (resource === 'projects' && id === 'effect-presets' && !write)
    return transact(['projects'], false, async (tx) =>
      (await list<Project>(tx, 'projects'))
        .sort(recent)
        .filter((p) => p.design.effectPresets?.length)
        .map((p) => ({ id: p.id, name: p.name, presets: p.design.effectPresets })),
    );
  if (resource === 'projects')
    return transact(['projects', 'history', 'assets'], write && action!=='versions', (tx) =>
      projects(tx, id, action, method, input),
    );
  if (resource === 'templates' || resource === 'presets') {
    // Resolve modules before opening the transaction. IndexedDB can auto-close on a network await.
    const presets = !write && resource === 'presets' ? await import('@poster/design-schema/presets') : undefined;
    return transact([resource, 'assets'], write, async (tx) => {
      if (method === 'DELETE' && id.startsWith('local-')) {
        await tx.remove(resource, id);
        return;
      }
      if (method === 'POST') {
        const meta = { id: makeId(), createdAt: new Date().toISOString() };
        const record =
          resource === 'templates'
            ? { ...input, ...meta, version: 1, design: parseDesign(input.design) }
            : hydratePreset(parsePresetInput({ ...input, scope: 'personal' }), {
                ...meta,
                ownerId: directory?.marker.account ?? localUser.id,
              });
        await validateAssets(tx, record.design);
        await tx.put(resource, record.id, record);
        return record;
      }
      if (resource === 'templates')
        return (await list<Template>(tx, resource)).sort(recent);
      const kind = url.searchParams.get('kind') === 'component' ? 'component' : 'typography';
      return [
        ...(await list<DesignPreset>(tx, resource)).filter((p) => p.kind === kind),
        ...presets!.getBuiltInPresets(kind).filter(p => !directory || !walkElements(p.design.elements).some(e => e.src)),
      ];
    });
  }
  throw new ApiError('本地工作区不支持此操作', 404);
}
