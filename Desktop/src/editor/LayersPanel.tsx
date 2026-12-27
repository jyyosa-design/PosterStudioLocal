import { useState, useEffect, useRef, type ReactNode } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Circle,
  Copy,
  Eye,
  EyeOff,
  Folder,
  FolderOpen,
  FolderPlus,
  Group,
  ImagePlus,
  Lock,
  LockOpen,
  Minus,
  Square,
  SquarePlus,
  Star,
  Trash2,
  Type,
  Ungroup,
} from 'lucide-react';
import {
  elementDefaults,
  isCodeLayer,
  maskAlpha,
  walkElements,
  type BrushMask,
  type DesignElement,
} from '@poster/design-schema';
import { LayerOrder } from './LayerOrder';
import { BlendControls } from './AppearanceControls';
import { MaskDialog } from '../advanced/MaskTools';
import { maskSurface } from '../canvas/brushMask';
import { imageFor } from '../canvas/PosterCanvas';
import { useFavoriteImages } from '../services/favoriteImages';
import { upload, message } from '../services/api';
import { placedImage } from './imagePlacement';
import { markers, openLayerMenu, selectRow, toggleSolo } from './LayerMenu';
import { createDefaultLayer, moveLayer, pathTo, type NewLayerKind } from '../stores/layerTree';
import { AssetImage } from '../components/AssetImage';
import { Empty } from '../components/ui';
import { useEditor, type GroupAction } from '../stores/editorStore';

type GroupActionsProps = { onAction: (action: GroupAction) => void };

export function LayerGroupButtons({
  onAction,
  compact = false,
}: GroupActionsProps & { compact?: boolean }) {
  const { present, selected } = useEditor();
  const unlocked = present.elements.filter((e) => selected.includes(e.id) && !e.locked);
  return (
    <>
      <button
        disabled={unlocked.length < 2}
        aria-label="编组"
        title="编组 · ⌘ / Ctrl + G"
        aria-keyshortcuts="Meta+G Control+G"
        onClick={() => onAction('group')}
      >
        <Group size={14} />
        {!compact && '编组'}
      </button>
      <button
        disabled={!unlocked.some((e) => e.type === 'group')}
        aria-label="解组"
        title="解组 · ⌘ / Ctrl + Shift + G"
        aria-keyshortcuts="Meta+Shift+G Control+Shift+G"
        onClick={() => onAction('ungroup')}
      >
        <Ungroup size={14} />
        {!compact && '解组'}
      </button>
    </>
  );
}

export function LayersPanel({
  onAction,
  onProgram,
  docked = false,
  showBlend = false,
  activeLayer,
  activeDisabled = false,
  onEffects,
  onTone,
}: GroupActionsProps & {
  onProgram?: (id: string) => void;
  docked?: boolean;
  showBlend?: boolean;
  activeLayer?: DesignElement;
  activeDisabled?: boolean;
  onTone?: () => void;
  onEffects?: () => void;
}) {
  const store = useEditor();
  const [editing, setEditing] = useState<DesignElement>();
  const stars = useFavoriteImages();
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [createOpen, setCreateOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const menuWrap = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const placeholderLayer = useRef(elementDefaults('rect', { name: '未选择图层' })).current;
  const { elements } = store.present;
  const list = useRef<HTMLUListElement>(null);
  const [rename, setRename] = useState<string>();
  const [drop, setDrop] = useState<string>();
  const selection = store.groupChild ?? store.selected[0];

  useEffect(() => {
    const row = list.current?.querySelector('.layer.editing,.layer.selected');
    if (row && list.current?.clientHeight) row.scrollIntoView({ block: 'nearest' });
  }, [selection]);

  useEffect(() => {
    if (!createOpen) return;
    const onPointer = (e: Event) => {
      if (!menuWrap.current?.contains(e.target as Node)) setCreateOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCreateOpen(false);
    };
    window.addEventListener('pointerdown', onPointer, true);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onPointer, true);
      window.removeEventListener('keydown', onKey);
    };
  }, [createOpen]);

  const [query, setQuery] = useState(''),
    [filter, setFilter] = useState(''),
    [error, setError] = useState('');
  const searching = !!(query.trim() || filter);
  const matches = (layer: DesignElement) =>
    (!filter ||
      filter === layer.type ||
      (filter === 'code' && isCodeLayer(layer)) ||
      (filter === 'shape' && ['ellipse', 'rect', 'line'].includes(layer.type)) ||
      (filter === 'marked' && layer.marker)) &&
    layer.name.toLowerCase().includes(query.trim().toLowerCase());

  function zone(el: HTMLElement, y: number, group: boolean) {
    const box = el.getBoundingClientRect(),
      fraction = (y - box.top) / box.height;
    return group && fraction > 0.25 && fraction < 0.75 ? 'inside' : fraction < 0.5 ? 'above' : 'below';
  }
  function toggle(id: string) {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function createNewLayer(kind: NewLayerKind) {
    setCreateOpen(false);
    try {
      const state = useEditor.getState();
      const layer = createDefaultLayer(state.present, kind);
      const expandId = state.insert(layer);
      if (expandId) setExpanded((s) => new Set([...s, expandId]));
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : '无法新建图层');
    }
  }

  async function importImageLayers(files: FileList | null) {
    if (!files?.length) return;
    setCreateOpen(false);
    setUploading(true);
    setError('');
    try {
      for (const file of Array.from(files)) {
        const asset = await upload(file);
        const state = useEditor.getState();
        const expandId = state.insert(placedImage(state.present, asset));
        if (expandId) setExpanded((s) => new Set([...s, expandId]));
      }
    } catch (e) {
      setError(message(e));
    } finally {
      setUploading(false);
      if (fileInput.current) fileInput.current.value = '';
    }
  }

  function handleCreateGroup(wrapSingle: boolean) {
    setCreateOpen(false);
    try {
      const gid = store.createGroup(wrapSingle);
      if (gid) setExpanded((s) => new Set([...s, gid]));
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : '无法新建图层组');
    }
  }

  function rows(layers: DesignElement[], root?: DesignElement, depth = 0): ReactNode {
    return [...layers].reverse().map((layer) => {
      if (searching && !walkElements([layer]).some(matches)) return null;
      const isGroup = layer.type === 'group',
        open = searching || expanded.has(layer.id);
      const isSelected = root ? store.groupChild === layer.id : store.selected.includes(layer.id);
      const name = layer.name || (isGroup ? '未命名图层组' : '未命名图层');
      const FolderIcon = open ? FolderOpen : Folder;
      return (
        <li key={layer.id}>
          <div
            className={`layer ${isSelected ? (root ? 'editing' : 'selected') : ''} ${drop?.slice(1) === layer.id ? 'drop-' + drop[0] : ''}`}
            style={{
              paddingInlineStart: depth * 11,
              boxShadow: layer.marker ? 'inset 3px 0 ' + markers[layer.marker] : undefined,
            }}
            onContextMenu={(ev) => {
              ev.preventDefault();
              openLayerMenu(layer.id, ev.clientX, ev.clientY);
            }}
            draggable={!layer.locked && !rename && !searching}
            onDragStart={(ev) => {
              ev.dataTransfer.setData('application/x-poster-layer', layer.id);
              ev.dataTransfer.effectAllowed = 'move';
            }}
            onDragOver={(ev) => {
              if (!searching && ev.dataTransfer.types.includes('application/x-poster-layer')) {
                ev.preventDefault();
                setDrop(zone(ev.currentTarget, ev.clientY, isGroup)[0] + layer.id);
              }
            }}
            onDragEnd={() => setDrop(undefined)}
            onDrop={(ev) => {
              const from = ev.dataTransfer.getData('application/x-poster-layer');
              if (!searching && from) {
                ev.preventDefault();
                try {
                  const where = zone(ev.currentTarget, ev.clientY, isGroup);
                  store.update((d) => moveLayer(d.elements, from, layer.id, where));
                  setExpanded(
                    new Set([
                      ...expanded,
                      ...pathTo(useEditor.getState().present.elements, from).map((x) => x.id),
                    ]),
                  );
                  selectRow(from);
                  setError('');
                } catch (e) {
                  setError(e instanceof Error ? e.message : '移动失败');
                }
                setDrop(undefined);
              }
            }}
          >
            {isGroup ? (
              <button
                className="layer-toggle"
                aria-expanded={open}
                aria-label={`${open ? '折叠' : '展开'} ${name}`}
                onClick={() => toggle(layer.id)}
              >
                {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
              </button>
            ) : (
              <span className="layer-toggle" aria-hidden="true" />
            )}
            {layer.clipToBelow && (
              <span title="剪贴蒙版" className="clip-arrow">
                ↳
              </span>
            )}
            {rename === layer.id ? (
              <input
                autoFocus
                aria-label="重命名图层"
                maxLength={200}
                defaultValue={name}
                onFocus={(e) => e.target.select()}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.currentTarget.blur();
                  if (e.key === 'Escape') {
                    e.currentTarget.value = name;
                    e.currentTarget.blur();
                  }
                }}
                onBlur={(e) => {
                  const next = e.target.value.trim();
                  if (next && next !== name) store.patch(layer.id, { name: next });
                  setRename(undefined);
                }}
              />
            ) : (
              <button
                className="layer-name"
                title={name}
                onDoubleClick={() => {
                  if (!layer.locked) setRename(layer.id);
                }}
                aria-label={root ? `编辑子图层 ${name}` : name}
                aria-pressed={isSelected}
                onClick={(event) => {
                  if (
                    layer.program?.kind === 'edit' &&
                    (event.target as HTMLElement).closest('.layer-program') &&
                    onProgram
                  ) {
                    store.select([root?.id ?? layer.id], root ? layer.id : undefined);
                    onProgram(layer.id);
                    return;
                  }
                  if (root) {
                    store.select([root.id], layer.id);
                    return;
                  }
                  if (event.shiftKey && store.selected.length) {
                    const from = elements.findIndex((e) => e.id === store.selected[0]),
                      to = elements.indexOf(layer);
                    const range = elements.slice(Math.min(from, to), Math.max(from, to) + 1);
                    store.select((from > to ? range.reverse() : range).map((e) => e.id));
                  } else if (event.metaKey || event.ctrlKey) {
                    store.select(
                      isSelected
                        ? store.selected.filter((id) => id !== layer.id)
                        : [...store.selected, layer.id],
                    );
                  } else store.select([layer.id]);
                }}
              >
                <span aria-hidden="true">
                  {isGroup ? (
                    <FolderIcon size={14} />
                  ) : layer.type === 'text' ? (
                    'T'
                  ) : layer.type === 'image' ? (
                    <AssetImage src={layer.src} alt="" loading="lazy" thumbnail />
                  ) : (
                    <i
                      style={{ background: layer.fill, borderRadius: layer.type === 'ellipse' ? '50%' : 2 }}
                    />
                  )}
                </span>
                <span>
                  {layer.program && (
                    <b className="layer-program" title={isCodeLayer(layer) ? 'Code 图层' : '附加工具参数'}>
                      {isCodeLayer(layer) ? '</> Code' : 'ƒ'}
                    </b>
                  )}
                  {name}
                </span>
              </button>
            )}
            {layer.type === 'image' && layer.src && (
              <button
                className="image-star layer-aux"
                disabled={!!stars.busy}
                aria-label={(stars.has(layer.src) ? '取消收藏 ' : '收藏图片 ') + name}
                aria-pressed={stars.has(layer.src)}
                title={stars.has(layer.src) ? '从图片素材移除，保留原图' : '收藏原图到图片素材'}
                onClick={() =>
                  void stars.toggle(
                    {
                      url: layer.src!,
                      name,
                      width: layer.intrinsicWidth ?? layer.width,
                      height: layer.intrinsicHeight ?? layer.height,
                    },
                    !stars.has(layer.src!),
                  )
                }
              >
                <Star size={13} fill={stars.has(layer.src) ? 'currentColor' : 'none'} />
              </button>
            )}
            {!!layer.adjustments?.length && onTone && (
              <button
                className="layer-fx"
                aria-label={'编辑调整 ' + name}
                title="编辑调整图层"
                onClick={() => {
                  if (root) store.select([root.id], layer.id);
                  else store.select([layer.id]);
                  onTone();
                }}
              >
                ◐
              </button>
            )}
            {layer.linkId && (
              <span className="linked-layer" title="关联内容">
                ∞
              </span>
            )}
            {layer.layerEffects && onEffects && (
              <button
                className="layer-fx"
                title="编辑图层样式"
                aria-label={'编辑样式 ' + name}
                onClick={() => {
                  if (root) store.select([root.id], layer.id);
                  else store.select([layer.id]);
                  onEffects();
                }}
              >
                <i>fx</i>
              </button>
            )}
            {layer.brushMask && (
              <button
                title={layer.brushMask.disabled ? '画笔蒙版已停用' : '画笔蒙版'}
                aria-label={'编辑蒙版 ' + name}
                disabled={pathTo(elements, layer.id).some((e) => e.locked || !e.editable)}
                style={{ opacity: layer.brushMask.disabled ? 0.4 : 1 }}
                onClick={(event) => {
                  event.stopPropagation();
                  selectRow(layer.id);
                  setEditing(layer);
                }}
              >
                <MaskThumb mask={layer.brushMask} />
              </button>
            )}
            {layer.fadeMask?.enabled && <span className="layer-mask" title="渐变蒙版" />}
            <button
              className="layer-vis"
              aria-label={`${layer.visible ? '隐藏' : '显示'} ${name}`}
              title="点击切换可见性 · Alt 点击独显"
              onClick={(ev) =>
                ev.altKey && layer.visible
                  ? toggleSolo(layer.id)
                  : store.patch(layer.id, { visible: !layer.visible })
              }
            >
              {layer.visible ? <Eye size={13} /> : <EyeOff size={13} />}
            </button>
            <button
              className={'layer-lock' + (layer.locked ? ' is-locked' : ' layer-aux')}
              aria-label={`${layer.locked ? '解锁' : '锁定'} ${name}`}
              title={layer.locked ? '解锁图层' : '锁定图层'}
              onClick={() => store.patch(layer.id, { locked: !layer.locked })}
            >
              {layer.locked ? <Lock size={12} /> : <LockOpen size={12} />}
            </button>
          </div>
          {isGroup && open && (
            <ul className="layer-children">{rows(layer.children ?? [], root ?? layer, depth + 1)}</ul>
          )}
        </li>
      );
    });
  }

  const childPath = store.groupChild ? pathTo(elements, store.groupChild) : [];
  const childUnlocked = childPath.length > 1 && !childPath.some((x) => x.locked);
  const unlockedSelected = elements.filter((e) => store.selected.includes(e.id) && !e.locked);
  const canRemove = store.groupChild ? childUnlocked : unlockedSelected.length > 0;
  const canDuplicate = store.groupChild
    ? childUnlocked && !childPath.some((x) => !x.visible || !x.opacity || !x.editable || x.clipToBelow)
    : unlockedSelected.some((e) => e.visible && e.opacity > 0 && e.editable && !e.clipToBelow);
  const leaf = activeLayer && activeLayer.type !== 'group' ? activeLayer : undefined;

  return (
    <>
      {editing && <MaskDialog image={editing} auto={false} close={() => setEditing(undefined)} />}
      <input
        hidden
        multiple
        ref={fileInput}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        onChange={(e) => void importImageLayers(e.target.files)}
      />
      {!docked && (
        <div className="panel-title">
          图层<span>{elements.length}</span>
        </div>
      )}
      {showBlend && (
        <div className="layers-blend-bar">
          <BlendControls layer={activeLayer ?? placeholderLayer} disabled={!activeLayer || activeDisabled} />
          <button
            type="button"
            className="icon quick-lock"
            disabled={!activeLayer}
            aria-pressed={!!activeLayer?.locked}
            aria-label={activeLayer?.locked ? '解锁当前图层' : '锁定当前图层'}
            title={activeLayer ? (activeLayer.locked ? '解锁当前图层' : '锁定当前图层') : '选择图层后可快速锁定'}
            onClick={() => activeLayer && store.patch(activeLayer.id, { locked: !activeLayer.locked })}
          >
            {activeLayer?.locked ? <Lock size={13} /> : <LockOpen size={13} />}
          </button>
        </div>
      )}
      {elements.length > 0 && (
        <div className="layer-filter">
          <input
            aria-label="搜索图层"
            type="search"
            placeholder="搜索图层"
            value={query}
            onChange={(ev) => setQuery(ev.target.value)}
          />
          <select aria-label="筛选图层" value={filter} onChange={(ev) => setFilter(ev.target.value)}>
            <option value="">全部类型</option>
            <option value="text">文字</option>
            <option value="image">图片</option>
            <option value="code">Code 图层</option>
            <option value="shape">图形</option>
            <option value="group">组</option>
            <option value="marked">已标记</option>
          </select>
          {store.solo && <button onClick={() => useEditor.setState({ solo: undefined })}>退出独显</button>}
        </div>
      )}
      {stars.error && <p className="layer-inline-alert" role="alert">{stars.error}</p>}
      {error && (
        <button className="layer-inline-alert" onClick={() => setError('')}>
          {error} ×
        </button>
      )}
      {searching && !walkElements(elements).some(matches) && <p className="hint layer-empty-hint">未找到图层</p>}
      {elements.length > 0 ? (
        <ul ref={list} className="layers" aria-label="图层列表">
          {rows(elements)}
        </ul>
      ) : (
        <Empty>
          画布还是空的
          <br />
          点击下方「新建」直接创建图层。
        </Empty>
      )}
      <div className="layer-footer" role="toolbar" aria-label="图层操作栏">
        <div className="layer-footer-left">
          {docked && onEffects && (
            <button
              className="footer-fx"
              disabled={!leaf}
              aria-label="打开图层样式"
              title={leaf ? '添加或编辑图层样式 (fx)' : '选择单个图层后可设置图层样式'}
              onClick={onEffects}
            >
              <i aria-hidden="true">fx</i>
            </button>
          )}
          {docked && onTone && (
            <button
              className="footer-tone"
              disabled={!activeLayer}
              aria-label="打开图层调整"
              title={activeLayer ? '添加或编辑图层调整' : '选择图层后可添加调整'}
              onClick={onTone}
            >
              ◐
            </button>
          )}
          <LayerGroupButtons onAction={onAction} compact />
          {!docked && selection && store.selected.length === 1 && <LayerOrder id={selection} compact />}
        </div>
        <div className="layer-footer-right">
          <button
            aria-label="新建图层组"
            title="新建空白图层组（选中多图层时直接编组，按住 Alt 将单图层装入新组）"
            onClick={(ev) => handleCreateGroup(ev.altKey)}
          >
            <FolderPlus size={15} />
          </button>
          <div className="new-layer-wrap" ref={menuWrap}>
            <button
              className="new-layer-btn"
              disabled={uploading}
              aria-label="新建图层"
              aria-haspopup="menu"
              aria-expanded={createOpen}
              title="在当前位置上方新建图层（按住 Alt 直接新建文字层）"
              onClick={(ev) => {
                if (ev.altKey) {
                  createNewLayer('text');
                  return;
                }
                setCreateOpen((open) => !open);
              }}
            >
              <SquarePlus size={15} />
              <span>新建</span>
            </button>
            {createOpen && (
              <div role="menu" aria-label="选择新建图层类型" className="new-layer-popover">
                <button role="menuitem" onClick={() => createNewLayer('text')}>
                  <Type size={14} />
                  <span>文字图层</span>
                  <kbd>T</kbd>
                </button>
                <button role="menuitem" onClick={() => createNewLayer('rect')}>
                  <Square size={14} />
                  <span>矩形图层</span>
                  <kbd>U</kbd>
                </button>
                <button role="menuitem" onClick={() => createNewLayer('ellipse')}>
                  <Circle size={14} />
                  <span>圆形图层</span>
                </button>
                <button role="menuitem" onClick={() => createNewLayer('line')}>
                  <Minus size={14} />
                  <span>线条图层</span>
                </button>
                <button
                  role="menuitem"
                  onClick={() => {
                    setCreateOpen(false);
                    fileInput.current?.click();
                  }}
                >
                  <ImagePlus size={14} />
                  <span>图片图层…</span>
                </button>
              </div>
            )}
          </div>
          <button
            title="复制图层 · ⌘ / Ctrl + J"
            aria-label="复制图层"
            disabled={!canDuplicate}
            onClick={() => {
              try {
                store.duplicate();
                setError('');
              } catch (e) {
                setError(e instanceof Error ? e.message : '复制失败');
              }
            }}
          >
            <Copy size={15} />
          </button>
          <button
            title="删除图层 · Delete"
            aria-label="删除图层"
            disabled={!canRemove}
            onClick={store.remove}
          >
            <Trash2 size={15} />
          </button>
        </div>
      </div>
    </>
  );
}

function MaskThumb({ mask }: { mask: BrushMask }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    let live = true;
    async function paint() {
      const src = mask.assetId
        ? await imageFor('/api/assets/' + mask.assetId + '/file')
        : maskSurface(mask.width, mask.height, maskAlpha(mask)).canvas;
      if (!live) return;
      const ctx = canvas.getContext('2d')!;
      ctx.clearRect(0, 0, 32, 32);
      ctx.drawImage(src, 0, 0, 32, 32);
      ctx.globalCompositeOperation = 'source-in';
      ctx.fillStyle = 'white';
      ctx.fillRect(0, 0, 32, 32);
      ctx.globalCompositeOperation = 'source-over';
    }
    paint().catch(() => {
      if (live) canvas.title = '蒙版预览无法读取';
    });
    return () => {
      live = false;
    };
  }, [mask.assetId, mask.runs, mask.width, mask.height]);
  return (
    <canvas
      width={32}
      height={32}
      ref={ref}
      style={{ width: 18, height: 18, background: 'black', border: '1px solid #888' }}
    />
  );
}
