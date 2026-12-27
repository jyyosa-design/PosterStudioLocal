import { LOCAL_IMAGE_MB } from '../services/localWorkspace';
import {
  linkAssetFolder,
  listIndexedFolders,
  onAssetLibraryChanged,
  rescanAssetFolder,
  unlinkAssetFolder,
  type IndexedFolder,
} from '../services/localAssetLibrary';
import { useFavoriteImages, favoriteImage, refreshFavorites } from '../services/favoriteImages';
import { FolderOpen, RefreshCw, Star, Unlink } from 'lucide-react';
import { directory } from '../services/directory';
import { useEffect, useRef, useState } from 'react';
import { ImagePlus, Search, Trash2, UploadCloud } from 'lucide-react';
import type { Asset } from '@poster/design-schema';

import { api, isLocalWorkspace, message, upload } from '../services/api';
import { AssetImage } from './AssetImage';
import { Empty, ErrorBox, Spinner } from './ui';

export type Picture = Pick<Asset, 'url' | 'thumbnailUrl' | 'name' | 'width' | 'height' | 'category'> &
  Partial<Asset>;

const originals: Picture[] = [];
export function ImageLibrary({
  choose,
  removeOwn,
  admin = false,
  compact = false,
  replacement = false,
}: {
  choose: (asset: Picture) => void;
  removeOwn?: string;
  admin?: boolean;
  compact?: boolean;
  replacement?: boolean;
}) {
  const stars = useFavoriteImages();
  const [items, setItems] = useState<Asset[]>([]);
  const [folders, setFolders] = useState<IndexedFolder[]>([]);
  const [diskPathHint, setDiskPathHint] = useState('');
  const [collection, setCollection] = useState<'all' | 'own' | 'library' | 'stock' | 'files' | 'creative'>('all');
  const [query, setQuery] = useState(''),
    [category, setCategory] = useState('');
  const [scope, setScope] = useState('personal'),
    [group, setGroup] = useState('通用');
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    let active = true;
    const load = () => {
      if (isLocalWorkspace()) {
        void listIndexedFolders().then((list) => active && setFolders(list)).catch(() => {});
      }
      if (collection !== 'files' && collection !== 'creative' && collection !== 'library' && !(isLocalWorkspace() && collection === 'all'))
        return;
      api<Asset[]>('/assets')
        .then((data) => {
          if (active) setItems(data);
        })
        .catch((e) => active && setError(message(e)));
    };
    load();
    const off = onAssetLibraryChanged(load);
    return () => {
      active = false;
      off();
    };
  }, [compact, collection]);
  const indexedItems = items.filter((a) => !!a.libraryFolderId);
  const source: Picture[] =
    collection === 'library'
      ? indexedItems
      : collection === 'creative'
        ? items.filter((a) => a.category === '创作导入')
        : collection === 'files'
          ? items
          : collection === 'own'
            ? stars.items
            : directory
              ? [...stars.items, ...indexedItems.filter((a) => !stars.has(a.url))]
              : collection === 'stock'
                ? originals
                : [
                    ...stars.items,
                    ...indexedItems.filter((a) => !stars.has(a.url)),
                    ...originals.filter((a) => !stars.has(a.url)),
                  ];
  const list = source.filter(
    (a) =>
      (!category || a.category === category) &&
      (a.name + a.category).toLowerCase().includes(query.trim().toLowerCase()),
  );
  async function files(files: FileList | null) {
    if (!files?.length || busy) return;
    setError('');
    setBusy(true);
    const errors: string[] = [];
    for (const file of Array.from(files)) {
      try {
        const asset = await upload(file, group.trim() || '通用', scope);
        setItems((current) => [asset, ...current]);
        await favoriteImage(asset, true);
        setCollection('own');
        setCategory('');
        setQuery('');
      } catch (e) {
        errors.push(file.name + ' · ' + message(e));
      }
    }
    setError(errors.join('，'));
    setBusy(false);
    if (input.current) input.current.value = '';
  }
  return (
    <div className={'image-library' + (compact ? ' compact' : '')}>
      {!compact && (
        <>
          <div className="library-bar">
            <div>
              <h2>素材库</h2>
              <p className="storage-note">
                {directory
                  ? '支持关联本地文件夹建立路径索引（不复制文件，AI 可直接按路径或稳定 ID 调用）；主动上传的图片则按 SHA-256 去重保存在工作区 files 文件夹。'
                  : isLocalWorkspace()
                    ? '支持关联本地文件夹建立路径索引（零拷贝），或上传图片（按内容哈希自动去重）。'
                    : '图片素材来自收藏和主动上传。可在文件管理中找回原图或收藏工作室共享图片。'}
              </p>
            </div>
            <input
              hidden
              multiple
              ref={input}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={(e) => void files(e.target.files)}
            />
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {isLocalWorkspace() && (
                <button
                  disabled={busy}
                  title="只建立目录路径与哈希索引，不复制图片文件到工作区"
                  onClick={async () => {
                    setError('');
                    setBusy(true);
                    try {
                      await linkAssetFolder(diskPathHint);
                      refreshFavorites();
                      setCollection('library');
                    } catch (e) {
                      if (!(e instanceof DOMException && e.name === 'AbortError')) setError(message(e));
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  <FolderOpen size={16} />
                  关联本地目录（不复制）
                </button>
              )}
              <button className="primary" disabled={busy} onClick={() => input.current?.click()}>
                {busy ? <Spinner /> : <ImagePlus size={16} />}上传素材
              </button>
            </div>
          </div>
          {isLocalWorkspace() && (
            <div className="panel-section" style={{ marginBottom: 14 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <strong style={{ fontSize: 13 }}>本地素材目录索引（零拷贝）</strong>
                <input
                  aria-label="本地目录磁盘路径（可选，供 AI 直接按路径读取）"
                  placeholder="可选：填写关联目录完整路径供 AI 原地调用"
                  value={diskPathHint}
                  onChange={(e) => setDiskPathHint(e.target.value)}
                  style={{ flex: '1 1 280px', minWidth: 220 }}
                />
              </div>
              {folders.length > 0 ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 8 }}>
                  {folders.map((f) => (
                    <div
                      key={f.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                        fontSize: 13,
                        padding: '6px 10px',
                        borderRadius: 8,
                        background: 'var(--soft)',
                      }}
                    >
                      <FolderOpen size={14} />
                      <b>{f.name}</b>
                      <small style={{ color: 'var(--muted)' }}>
                        已索引 {f.count} 张 · {f.diskPath ? `路径 ${f.diskPath}` : '句柄直接读取（未复制副本）'}
                      </small>
                      <span style={{ marginLeft: 'auto', display: 'flex', gap: 4 }}>
                        <button
                          className="icon"
                          disabled={busy}
                          title="重新扫描该目录（如填写了上方磁盘路径将一并更新）"
                          aria-label={`刷新目录 ${f.name}`}
                          onClick={async () => {
                            setBusy(true);
                            setError('');
                            try {
                              await rescanAssetFolder(f.id, diskPathHint.trim() || f.diskPath);
                              refreshFavorites();
                            } catch (e) {
                              setError(message(e));
                            } finally {
                              setBusy(false);
                            }
                          }}
                        >
                          <RefreshCw size={14} />
                        </button>
                        <button
                          className="icon"
                          disabled={busy}
                          title="移除目录索引（不会删除您电脑上的原文件）"
                          aria-label={`取消关联 ${f.name}`}
                          onClick={async () => {
                            setBusy(true);
                            setError('');
                            try {
                              await unlinkAssetFolder(f.id);
                              refreshFavorites();
                            } catch (e) {
                              setError(message(e));
                            } finally {
                              setBusy(false);
                            }
                          }}
                        >
                          <Unlink size={14} />
                        </button>
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <small style={{ display: 'block', marginTop: 6, color: 'var(--muted)' }}>
                  尚未关联本地素材文件夹。关联后只建立路径与 SHA-256 索引，不占用工作区磁盘空间，AI 也可直接引用。
                </small>
              )}
            </div>
          )}
          <div
            className={'drop-box' + (dragging ? ' over' : '')}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false);
            }}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              void files(e.dataTransfer.files);
            }}
          >
            <button disabled={busy} onClick={() => input.current?.click()}>
              <UploadCloud size={26} />
              <span>
                拖放图片到这里，或点击上传<small>PNG / JPG / WebP · 每张不超过 {isLocalWorkspace() ? LOCAL_IMAGE_MB : 20} MB</small>
              </span>
            </button>
            <label>
              上传分类
              <input
                aria-label="上传分类"
                value={group}
                maxLength={60}
                onChange={(e) => setGroup(e.target.value)}
              />
            </label>
            {!isLocalWorkspace() && (
              <select value={scope} onChange={(e) => setScope(e.target.value)} aria-label="素材可见范围">
                <option value="personal">仅我可见</option>
                <option value="workspace">工作室共享</option>
              </select>
            )}
          </div>
        </>
      )}
      <div className="picture-controls">
        <div className="categories">
          {(['all', 'own', 'library', 'stock', 'files', 'creative'] as const)
            .filter(
              (key) =>
                (key !== 'library' || isLocalWorkspace()) &&
                (!directory || key !== 'stock') &&
                (!compact || replacement || key !== 'files') &&
                (replacement || key !== 'creative'),
            )
            .map((key) => (
              <button
                key={key}
                aria-pressed={collection === key}
                onClick={() => {
                  setCollection(key);
                  setCategory('');
                }}
              >
                {{
                  all: '全部',
                  own: '已收藏',
                  library: '本地目录',
                  stock: '精选图片',
                  files: replacement ? '最近文件' : '文件管理',
                  creative: '创作导入',
                }[key]}
              </button>
            ))}
        </div>
        <div className="library-search">
          <Search size={16} />
          <input
            type="search"
            aria-label="搜索素材"
            placeholder="搜索素材名称"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        {!compact && (
          <select value={category} aria-label="素材分类" onChange={(e) => setCategory(e.target.value)}>
            <option value="">全部分类</option>
            {[...new Set(source.map((a) => a.category))].map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        )}
      </div>
      {collection === 'files' && (
        <p className="storage-note">
          这里保留作品引用的源文件。收藏后可在图片素材中复用。取消收藏不删除文件。
        </p>
      )}
      <ErrorBox error={error || stars.error} />
      <div className="art-grid">
        {list.map((a) => (
          <article key={a.url} className="art-card">
            <button
              className="photo-pick"
              aria-label={(compact ? '选择 ' : '查看 ') + a.name}
              onClick={() => choose(a)}
            >
              <AssetImage loading="lazy" src={a.thumbnailUrl} alt={a.name} />
            </button>
            <div className="art-caption">
              <button className="art-name" onClick={() => choose(a)}>
                {a.name}
              </button>
              <button
                className="icon image-star"
                disabled={!!stars.busy}
                aria-pressed={stars.has(a.url)}
                aria-label={(stars.has(a.url) ? '从图片素材移除 ' : '收藏图片 ') + a.name}
                title={stars.has(a.url) ? '移除收藏，保留原图' : '收藏图片'}
                onClick={() => void stars.toggle(a, !stars.has(a.url))}
              >
                <Star size={15} fill={stars.has(a.url) ? 'currentColor' : 'none'} />
              </button>
              {collection === 'files' && !a.libraryFolderId && removeOwn && a.id && (a.ownerId === removeOwn || admin) && (
                <button
                  className="icon"
                  aria-label={'删除 ' + a.name}
                  onClick={async () => {
                    if (!confirm('删除「' + a.name + '」？已被引用的素材无法删除。')) return;
                    setError('');
                    try {
                      await api('/assets/' + a.id, { method: 'DELETE' });
                      refreshFavorites();
                      setItems((current) => current.filter((item) => item.id !== a.id));
                      setCategory('');
                    } catch (e) {
                      setError(message(e));
                    }
                  }}
                >
                  <Trash2 size={15} />
                </button>
              )}
            </div>
            {!compact && (
              <small>
                {a.category} ·{' '}
                {a.libraryFolderId
                  ? '目录索引（零拷贝）'
                  : a.id
                    ? a.scope === 'workspace'
                      ? '工作室共享'
                      : '个人素材'
                    : '内置素材'}
              </small>
            )}
          </article>
        ))}
      </div>
      {!list.length && (
        <Empty>
          {!stars.items.length && collection === 'own'
            ? '还没有收藏，点击图片图层的 ☆ 即可加入。'
            : '没有匹配的素材，请更换关键词或分类。'}
        </Empty>
      )}
    </div>
  );
}
