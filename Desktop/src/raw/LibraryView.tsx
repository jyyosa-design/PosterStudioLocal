import {
  useState,
  useEffect,
  useRef,
  useLayoutEffect,
  type MouseEvent,
  type ReactNode,
  type DragEvent,
} from 'react';
import {
  FolderPlus,
  FolderOpen,
  Plus,
  ChevronRight,
  ChevronDown,
  Search,
  RefreshCw,
  Link2,
  ImagePlus,
  Archive,
  SlidersHorizontal,
  Check,
  ArrowUpLeft,
  Camera,
  FolderInput,
  X,
  PenLine,
  Trash2,
  Star,
} from 'lucide-react';
import type { Photo } from './catalog';
import {
  cleanName,
  colors,
  edited,
  foldersOf,
  join,
  leaf,
  parentOf,
  within,
  swatches,
  picker,
  type Library,
  type Binding,
} from './folders';
import './library.css';

export function PhotoImage({ blob, name }: { blob: Blob | ArrayBuffer; name: string }) {
  const image = useRef<HTMLImageElement>(null);
  useLayoutEffect(() => {
    const src = URL.createObjectURL(
      blob instanceof ArrayBuffer ? new Blob([blob], { type: 'image/jpeg' }) : blob,
    );
    image.current!.src = src;
    return () => URL.revokeObjectURL(src);
  }, [blob]);
  return <img ref={image} draggable={false} alt={name} />;
}
export type View = { search: string; order: string; color: string; status: string; minimum: number };
export const defaults: View = { search: '', order: 'added', color: '', status: '', minimum: 0 };
export function listing(photos: Photo[], folder: string, v: View) {
  const term = v.search.toLocaleLowerCase().trim();
  return photos
    .filter(
      (p) =>
        p.folder === folder &&
        p.stars >= v.minimum &&
        (!term || p.name.toLocaleLowerCase().includes(term)) &&
        (!v.color || (p.label ?? 0) === +v.color) &&
        (!v.status || (v.status === 'edited' ? edited(p) : !edited(p))),
    )
    .sort((a, b) =>
      v.order === 'name'
        ? a.name.localeCompare(b.name, 'zh-CN', { numeric: true })
        : v.order === 'stars'
          ? b.stars - a.stars
          : v.order === 'taken'
            ? (a.taken ?? a.added) - (b.taken ?? b.added)
            : b.added - a.added,
    );
}
export function toggleGroup(list: Photo[], ids: string[], anchor: string, current: string, range: boolean) {
  const index = list.findIndex((p) => p.id === anchor);
  const end = list.findIndex((p) => p.id === current);
  if (range && index >= 0 && end >= 0)
    return list.slice(Math.min(index, end), Math.max(index, end) + 1).map((p) => p.id);
  return ids.includes(current) ? ids.filter((id) => id !== current) : [...ids, current];
}
const dragType = 'application/x-poster-raw';
export function LibraryView({
  lib,
  photos,
  list,
  folder,
  go,
  open,
  selected,
  check,
  view,
  setView,
  scroll,
  locked,
  importPhoto,
  importProject,
  importFolder,
  link,
  commit,
  error,
  header,
  notice,
  previous,
  exportBatch,
  sync,
}: {
  lib: Library;
  photos: Photo[];
  list: Photo[];
  folder: string;
  go: (path: string) => void;
  open: (id: string) => void;
  selected: string[];
  check: (ids: string[]) => void;
  view: View;
  setView: (v: View) => void;
  scroll: React.MutableRefObject<number>;
  locked: boolean;
  importPhoto: () => void;
  importProject: () => void;
  importFolder: () => void;
  link: (binding?: Binding) => void;
  commit: (lib: Library, changes: Photo[], removed?: string[], next?: string) => void;
  error: (s: string) => void;
  header: ReactNode;
  notice: ReactNode;
  previous?: string;
  exportBatch: () => void;
  sync: (source: Photo) => void;
}) {
  const [menu, show] = useState(false),
    [dragging, drag] = useState(false);
  const anchor = useRef(''),
    toolbar = useRef<HTMLDivElement>(null);
  const paths = foldersOf(lib, photos);
  const crumbs = folder
    ? folder.split('/').map((_, i) =>
        folder
          .split('/')
          .slice(0, i + 1)
          .join('/'),
      )
    : [];
  const me = lib.bindings.find((b) => within(folder, b.folder));
  const ids = new Set(selected);
  const selection = list.filter((p) => ids.has(p.id));
  const first = selection.find((p) => p.id === selected[0]) ?? selection[0];
  const children = paths.filter(
    (f) => parentOf(f) === folder && leaf(f).toLowerCase().includes(view.search.trim().toLowerCase()),
  );
  const all = list.length > 0 && list.every((p) => ids.has(p.id));
  function select(p: Photo, e: MouseEvent, add = false) {
    if (locked) return;
    if (e.ctrlKey || e.metaKey || e.shiftKey || add)
      check(toggleGroup(list, selected, anchor.current, p.id, e.shiftKey));
    else check([p.id]);
    if (!e.shiftKey) anchor.current = p.id;
  }
  useLayoutEffect(() => {
    window.scrollTo(0, scroll.current);
    const save = () => {
      scroll.current = window.scrollY;
    };
    window.addEventListener('scroll', save);
    return () => window.removeEventListener('scroll', save);
  }, [folder]);
  useEffect(() => {
    const out = (e: PointerEvent) => {
      if (!toolbar.current?.contains(e.target as Node)) show(false);
    };
    const key = (e: KeyboardEvent) => {
      if (locked || (e.target as HTMLElement)?.closest('input,select,textarea,[contenteditable]')) return;
      if (e.key === 'Escape') {
        check([]);
        show(false);
      }
      if (e.key === 'Enter' && first && !(e.target as HTMLElement)?.closest('button')) open(first.id);
      if (!e.metaKey && !e.ctrlKey && selection.length && /^[0-5]$/.test(e.key))
        commit(
          lib,
          selection.map((p) => ({ ...p, stars: +e.key })),
        );
    };
    window.addEventListener('pointerdown', out);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('pointerdown', out);
      window.removeEventListener('keydown', key);
    };
  });
  function rename(path?: string, dest?: string) {
    try {
      const input =
        dest === undefined
          ? prompt(path ? '重命名图库文件夹' : '新建文件夹', path ? leaf(path) : '')
          : leaf(path!);
      if (!input) return;
      const name = join(dest ?? folder, cleanName(input));
      if (name === path) return;
      if (paths.includes(name)) throw Error('同级文件夹已存在。');
      if (path && within(dest ?? folder, path)) throw Error('不能移入自身或子文件夹。');
      if (path && lib.bindings.some((b) => within(path, b.folder) && path !== b.folder))
        throw Error('关联子目录由磁盘管理。');
      if (lib.bindings.some((b) => within(dest ?? folder, b.folder)))
        throw Error('关联目录只读，请在本机新建或调整目录。');
      const map = (p: string) => (path && within(p, path) ? name + p.slice(path.length) : p);
      commit(
        {
          folders: [...new Set([...paths.map(map), name])],
          bindings: lib.bindings.map((b) => ({ ...b, folder: map(b.folder) })),
        },
        photos.filter((p) => map(p.folder) !== p.folder).map((p) => ({ ...p, folder: map(p.folder) })),
      );
    } catch (e) {
      error((e as Error).message);
    }
  }
  function move(ids: string[], dest: string) {
    if (locked || dest === folder) return;
    if (lib.bindings.some((b) => within(dest, b.folder)))
      return error('关联目录只读，请移至普通图库文件夹。');
    commit(
      lib,
      photos.filter((p) => ids.includes(p.id) && p.folder === folder).map((p) => ({ ...p, folder: dest })),
    );
  }
  function drop(dest: string) {
    return {
      onDragOver: (e: DragEvent) => {
        if (e.dataTransfer.types.includes(dragType)) {
          e.preventDefault();
          e.stopPropagation();
          e.currentTarget.classList.add('drop-target');
        }
      },
      onDragLeave: (e: DragEvent) => e.currentTarget.classList.remove('drop-target'),
      onDrop: (e: DragEvent) => {
        e.currentTarget.classList.remove('drop-target');
        const data = e.dataTransfer.getData(dragType);
        if (!data || locked) return;
        e.preventDefault();
        e.stopPropagation();
        if (data.startsWith('folder:')) {
          const path = data.slice(7);
          if (children.includes(path)) rename(path, dest);
        } else move(data.split(','), dest);
      },
    };
  }
  function patch(v: Partial<View>) {
    check([]);
    setView({ ...view, ...v });
  }
  const actions = [
    { label: '导入照片', icon: ImagePlus, run: importPhoto },
    { label: '导入 RAW 工程', icon: Archive, run: importProject },
    { label: '复制导入文件夹', icon: FolderInput, run: importFolder },
    { label: '关联本地文件夹', icon: Link2, run: () => link() },
  ];
  return (
    <>
      {header}
      <main className="wrap raw-library" onDragEnd={() => drag(false)}>
        <div className="rl-head">
          <h1>照片图库</h1>
          <div className="rl-actions" ref={toolbar}>
            {me && (
              <button disabled={locked} onClick={() => link(me)}>
                <RefreshCw size={15} />
                刷新关联
              </button>
            )}
            {!me && (
              <button disabled={locked} onClick={() => rename()}>
                <FolderPlus size={17} />
                新建文件夹
              </button>
            )}
            <button className="primary" aria-expanded={menu} disabled={locked} onClick={() => show(!menu)}>
              <Plus size={17} />
              导入
              <ChevronDown size={14} />
            </button>
            {menu && (
              <div className="rl-menu">
                {actions.map(({ label, icon: Icon, run }, i) => (
                  <button
                    key={label}
                    disabled={(i === 3 && !picker) || (i > 1 && !!me)}
                    onClick={() => {
                      show(false);
                      run();
                    }}
                  >
                    <Icon size={16} />
                    {label}
                  </button>
                ))}
                <small>
                  {picker ? '关联仅索引原片，不移动磁盘文件。' : '应用不支持关联，请使用复制导入。'}
                </small>
              </div>
            )}
          </div>
        </div>
        <div className="rl-tools">
          <nav aria-label="图库路径">
            <button {...drop('')} onClick={() => go('')}>
              全部照片
            </button>
            {crumbs.map((c) => (
              <span key={c}>
                <ChevronRight size={14} />
                <button {...drop(c)} onClick={() => go(c)}>
                  {leaf(c)}
                </button>
              </span>
            ))}
          </nav>
          <label>
            <Search size={15} />
            <input
              type="search"
              aria-label="搜索当前文件夹"
              placeholder="搜索照片或文件夹"
              value={view.search}
              onChange={(e) => patch({ search: e.target.value })}
            />
          </label>
          <select
            aria-label="评级筛选"
            value={view.minimum}
            onChange={(e) => patch({ minimum: +e.target.value })}
          >
            <option value="0">全部评级</option>
            {[1, 2, 3, 4, 5].map((n) => (
              <option key={n} value={n}>
                {n} 星及以上
              </option>
            ))}
          </select>
          <select aria-label="颜色筛选" value={view.color} onChange={(e) => patch({ color: e.target.value })}>
            <option value="">所有颜色</option>
            {colors.map((c, i) => (
              <option key={c} value={i}>
                {c}
              </option>
            ))}
          </select>
          <select
            aria-label="编辑筛选"
            value={view.status}
            onChange={(e) => patch({ status: e.target.value })}
          >
            <option value="">全部状态</option>
            <option value="edited">已调色</option>
            <option value="new">未调色</option>
          </select>
          <select aria-label="照片排序" value={view.order} onChange={(e) => patch({ order: e.target.value })}>
            <option value="added">最近导入</option>
            <option value="taken">拍摄时间</option>
            <option value="name">文件名</option>
            <option value="stars">星级优先</option>
          </select>
        </div>
        {notice}
        <div className="rl-info">
          <span>
            {children.length} 个文件夹　{list.length} 张照片
          </span>
          {list.length > 0 && (
            <button disabled={locked} onClick={() => check(all ? [] : list.map((p) => p.id))}>
              {all ? '取消全选' : '全选'}
            </button>
          )}
          {previous && list.some((p) => p.id === previous) && (
            <button className="rl-continue" disabled={locked} onClick={() => open(previous)}>
              继续上次调色 <ArrowUpLeft size={14} />
            </button>
          )}
        </div>
        {first && (
          <fieldset disabled={locked} className="rl-selection">
            <strong>已选 {selection.length} 张</strong>
            <button onClick={() => open(first.id)}>打开调色</button>
            <select
              aria-label="移动到文件夹"
              value=""
              onChange={(e) => move(selected, e.target.value.slice(1))}
            >
              <option disabled value="">
                移动到…
              </option>
              {['', ...paths]
                .filter((f) => f !== folder && !lib.bindings.some((b) => within(f, b.folder)))
                .map((f) => (
                  <option key={f} value={'/' + f}>
                    {f || '全部照片'}
                  </option>
                ))}
            </select>
            <select
              aria-label="设置颜色标签"
              value={first.label ?? 0}
              onChange={(e) =>
                commit(
                  lib,
                  selection.map((p) => ({ ...p, label: +e.target.value })),
                )
              }
            >
              {colors.map((c, i) => (
                <option value={i} key={c}>
                  {c}
                </option>
              ))}
            </select>
            <select
              aria-label="设置星级"
              value={first.stars}
              onChange={(e) =>
                commit(
                  lib,
                  selection.map((p) => ({ ...p, stars: +e.target.value })),
                )
              }
            >
              {[0, 1, 2, 3, 4, 5].map((i) => (
                <option value={i} key={i}>
                  {i ? i + ' 星' : '无评级'}
                </option>
              ))}
            </select>
            {selection.length === 1 ? (
              <button
                onClick={() => {
                  try {
                    const idx = first.name.lastIndexOf('.');
                    const name = prompt('修改图库显示名，磁盘文件不变', first.name.slice(0, idx));
                    if (name) commit(lib, [{ ...first, name: cleanName(name) + first.name.slice(idx) }]);
                  } catch (e) {
                    error((e as Error).message);
                  }
                }}
              >
                <PenLine size={14} />
                重命名
              </button>
            ) : (
              <button onClick={() => sync(first)}>同步调色</button>
            )}
            <button onClick={exportBatch}>导出所选</button>
            <button
              onClick={() => {
                if (confirm('从图库移除所选 ' + selection.length + ' 张照片及其调色？磁盘原片不会删除。'))
                  commit(lib, [], selected);
              }}
            >
              <Trash2 size={14} />
              移除
            </button>
            <button aria-label="取消选择" onClick={() => check([])}>
              <X size={16} />
            </button>
          </fieldset>
        )}
        <section className={'rl-grid' + (dragging ? ' moving' : '')} aria-label="照片与文件夹">
          {children.map((path) => {
            const rows = photos.filter((p) => within(p.folder, path));
            const binding = lib.bindings.find((b) => b.folder === path);
            const cover = rows.find((p) => !!p.thumbnail) ?? rows[0];
            return (
              <article
                key={path}
                className="rl-folder"
                {...drop(path)}
                draggable={!locked}
                onDragStart={(e) => {
                  drag(true);
                  e.dataTransfer.setData(dragType, 'folder:' + path);
                }}
              >
                <button
                  className="rl-tile"
                  disabled={locked}
                  aria-label={'打开文件夹 ' + leaf(path)}
                  onClick={() => go(path)}
                >
                  <div className="rl-art" data-thumb={cover?.id}>
                    <span className="rl-folder-icon">
                      {cover?.thumbnail ? (
                        <PhotoImage blob={cover.thumbnail} name="" />
                      ) : (
                        <FolderOpen size={28} />
                      )}
                    </span>
                  </div>
                  <b>
                    {binding && <Link2 size={14} />} {leaf(path)}
                  </b>
                  <small>
                    {rows.length} 张照片{binding ? ' · 已关联' : ''}
                  </small>
                </button>
                <div className="rl-opts">
                  {binding && (
                    <button title="刷新关联" disabled={locked} onClick={() => link(binding)}>
                      <RefreshCw size={14} />
                    </button>
                  )}
                  {!me && (
                    <button title="重命名文件夹" disabled={locked} onClick={() => rename(path)}>
                      <PenLine size={14} />
                    </button>
                  )}
                  {!me && (!rows.length || binding) && (
                    <button
                      title={binding ? '解除关联' : '删除空文件夹'}
                      disabled={locked}
                      onClick={() => {
                        const ids = binding
                          ? photos.filter((p) => p.link?.root === binding.id).map((p) => p.id)
                          : [];
                        if (!binding && lib.bindings.some((b) => within(b.folder, path)))
                          return error('请先解除子目录关联。');
                        if (
                          confirm(
                            binding
                              ? '移除该关联及其 ' + ids.length + ' 张照片的本地调色记录？不会删除磁盘文件。'
                              : '删除空文件夹？',
                          )
                        )
                          commit(
                            {
                              folders: paths.filter((f) => !within(f, path)),
                              bindings: lib.bindings.filter((b) => b !== binding),
                            },
                            [],
                            ids,
                          );
                      }}
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
              </article>
            );
          })}
          {list.map((p) => (
            <article
              key={p.id}
              className={'rl-photo' + (ids.has(p.id) ? ' selected' : '')}
              draggable={!locked}
              onDragStart={(e) => {
                drag(true);
                e.dataTransfer.setData(dragType, (ids.has(p.id) ? selected : [p.id]).join(','));
              }}
            >
              <button
                disabled={locked}
                className="rl-tile"
                aria-label={'照片 ' + p.name}
                aria-pressed={ids.has(p.id)}
                onClick={(e) => select(p, e)}
                onDoubleClick={(e) => {
                  if (!e.ctrlKey && !e.metaKey && !e.shiftKey) open(p.id);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    open(p.id);
                  }
                }}
              >
                <div className="rl-art" data-thumb={p.id}>
                  {p.thumbnail ? <PhotoImage blob={p.thumbnail} name="" /> : <Camera size={29} />}
                  {p.missing ? (
                    <em>原片离线</em>
                  ) : (
                    edited(p) && (
                      <em>
                        <SlidersHorizontal size={11} /> 已调色
                      </em>
                    )
                  )}
                </div>
                <b>
                  {!!p.label && <i style={{ background: swatches[p.label] }} />}
                  {p.name}
                </b>
                <small>
                  {p.link && <Link2 size={13} />}
                  {p.name.split('.').at(-1)?.toUpperCase()}　
                  {Array.from({ length: p.stars }, (_, i) => (
                    <Star key={i} size={12} fill="currentColor" />
                  ))}
                </small>
              </button>
              <button
                className="rl-mark"
                disabled={locked}
                aria-label={'勾选 ' + p.name}
                onClick={(e) => select(p, e, true)}
              >
                {ids.has(p.id) && <Check size={13} />}
              </button>
            </article>
          ))}
        </section>
        {!children.length && !list.length && (
          <div className="rl-empty">
            <ImagePlus size={36} />
            <h2>{photos.length || paths.length ? '这里还没有匹配的照片' : '导入第一张原片'}</h2>
            <p>拖入 RAW、JPEG、PNG 或 .posterraw 工程，照片与调色记录保留在本机。</p>
            <div>
              <button className="primary" onClick={importPhoto} disabled={locked}>
                导入照片
              </button>
              <button onClick={importProject} disabled={locked}>
                导入 RAW 工程
              </button>
              {picker && !me && (
                <button disabled={locked} onClick={() => link()}>
                  关联本地文件夹
                </button>
              )}
            </div>
          </div>
        )}
      </main>
    </>
  );
}
