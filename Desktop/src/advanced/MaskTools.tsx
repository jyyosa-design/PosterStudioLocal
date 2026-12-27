import { adjustMask, blankInk, compositeStroke, dab } from '../creation/maskEdit';
import { reid } from '../stores/layerTree';
import { SliceDialog } from './SliceDialog';
import { segment } from './segment';
import { CreationAssets } from '../creation/assets';
import { refineMask } from '../creation/masks';
import { imageFor } from '../canvas/PosterCanvas';
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { Eraser, Brush, Scissors, Undo2, Redo2 } from 'lucide-react';
import {
  MASK_SIDE,
  MASK_PIXELS,
  maskAlpha,
  type DesignElement,
  findDesignElement,
} from '@poster/design-schema';
import { maskSurface, packSurface } from '../canvas/brushMask';
import { pathTo } from '../stores/layerTree';
import { useEditor } from '../stores/editorStore';
import { useAssetUrl } from '../components/AssetImage';
import { Dialog, ErrorBox, Spinner } from '../components/ui';
import './retouch.css';

export function MaskTools({ image }: { image: DesignElement }) {
  const [editing, setEditing] = useState<{ image: DesignElement; auto: boolean } | null>(null);
  const locked = useEditor((s) => pathTo(s.present.elements, image.id).some((e) => e.locked));
  const mask = image.brushMask;
  const patch = useEditor((s) => s.patch);
  const [slice, setSlice] = useState(false);
  const selection = useEditor((s) => s.maskSelection);
  const top = useEditor((s) => s.present.elements.some((e) => e.id === image.id));
  function derive(adjust: boolean) {
    const s = useEditor.getState();
    try {
      const doc = structuredClone(s.present);
      const parent = pathTo(doc.elements, image.id).at(-2);
      const rows = parent?.children ?? doc.elements;
      const i = rows.findIndex((e) => e.id === image.id);
      if (i < 0 || image.clipToBelow || rows[i + 1]?.clipToBelow) throw Error('请先解除剪贴关系');
      const copy = reid(rows[i]);
      copy.brushMask = { ...selection!, disabled: false };
      copy.name = (adjust ? '选区曝光 · ' : '透明选区 · ') + image.name.slice(0, 160);
      if (adjust)
        copy.adjustments = [
          ...(copy.adjustments ?? []),
          { id: crypto.randomUUID(), kind: 'exposure', name: '选区曝光', stops: 0, opacity: 1 },
        ];
      rows[i].visible = false;
      rows.splice(i + 1, 0, copy);
      s.commit(doc, parent ? undefined : [copy.id]);
      if (parent) s.select([pathTo(doc.elements, copy.id)[0].id], copy.id);
    } catch (e) {
      window.alert((e as Error).message);
    }
  }
  if (locked || !image.editable) return null;
  return (
    <>
      <div className="retouch-row mask-launch">
        <button onClick={() => setEditing({ image, auto: true })}>
          <Scissors size={15} />
          智能抠图
        </button>
        <button onClick={() => setEditing({ image, auto: false })}>
          <Brush size={15} />
          画笔蒙版
        </button>
      </div>
      {mask && (
        <div className="retouch-row mask-controls">
          <label>
            <input
              type="checkbox"
              checked={!mask.disabled}
              onChange={(ev) => patch(image.id, { brushMask: { ...mask, disabled: !ev.target.checked } })}
            />
            启用蒙版
          </label>
          <button onClick={() => patch(image.id, { brushMask: undefined })}>移除蒙版</button>
        </div>
      )}
      <div className="retouch-row mask-controls">
        {top && <button onClick={() => setSlice(true)}>拆分图片</button>}
        {mask && (
          <button onClick={() => useEditor.setState({ maskSelection: structuredClone(mask) })}>
            蒙版转选区
          </button>
        )}
        {mask && <span>蒙版已应用到图层</span>}
        {selection && (
          <>
            <span>
              选区 {selection.width} × {selection.height} · 按原图比例映射
            </span>
            <button onClick={() => patch(image.id, { brushMask: { ...selection, disabled: false } })}>
              复制为蒙版
            </button>
            <button title="保留并隐藏原层" onClick={() => derive(false)}>
              生成透明新层
            </button>
            <button title="保留并隐藏原层，新层可调曝光" onClick={() => derive(true)}>
              生成调整层
            </button>
            <button onClick={() => useEditor.setState({ maskSelection: undefined })}>清除选区</button>
          </>
        )}
      </div>
      {slice && <SliceDialog image={image} close={() => setSlice(false)} />}
      {editing && <MaskDialog {...editing} close={() => setEditing(null)} />}
    </>
  );
}

type Point = { x: number; y: number };
interface Surface {
  original: HTMLCanvasElement;
  initial?: ImageData;
  mask: CanvasRenderingContext2D;
  past: ImageData[];
  future: ImageData[];
}
export function MaskDialog({
  image,
  auto,
  close,
}: {
  image: DesignElement;
  auto: boolean;
  close: () => void;
}) {
  const src = useAssetUrl(image.src);
  const canvas = useRef<HTMLCanvasElement>(null),
    cursor = useRef<HTMLDivElement>(null);
  const surface = useRef<Surface | null>(null),
    ink = useRef<CanvasRenderingContext2D | null>(null),
    last = useRef<Point | null>(null),
    worker = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState('正在读取原图'),
    [error, setError] = useState(''),
    [size, setSize] = useState(52),
    [opacity, setOpacity] = useState(100),
    [flow, setFlow] = useState(100),
    [density, setDensity] = useState(100),
    [feather, setFeather] = useState(0),
    [hard, setHard] = useState(72);
  const [restore, setRestore] = useState(false),
    [zoom, setZoom] = useState(1),
    [overlay, setOverlay] = useState(false);
  const [history, setHistory] = useState([0, 0]);
  function draw(red = overlay) {
    const s = surface.current,
      view = canvas.current;
    if (!s || !view) return;
    const ctx = view.getContext('2d', { willReadFrequently: true })!,
      { width: w, height: h } = view;
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(s.original, 0, 0, w, h);
    ctx.globalCompositeOperation = 'destination-in';
    ctx.drawImage(s.mask.canvas, 0, 0);
    if (red) {
      ctx.globalCompositeOperation = 'destination-over';
      ctx.fillStyle = '#ff354a88';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(s.original, 0, 0, w, h);
    }
    ctx.globalCompositeOperation = 'source-over';
  }
  function record(direction: 'paint' | 'undo' | 'redo' = 'paint') {
    const s = surface.current!;
    const { width, height } = s.mask.canvas;
    const dest = direction === 'undo' ? s.future : s.past;
    dest.push(s.mask.getImageData(0, 0, width, height));
    if (dest.length > 16) dest.shift();
    if (direction === 'paint') s.future = [];
    else s.mask.putImageData((direction === 'undo' ? s.past : s.future).pop()!, 0, 0);
    setHistory([s.past.length, s.future.length]);
    if (direction !== 'paint') draw();
  }
  async function smart() {
    const s = surface.current!;
    const task = new AbortController();
    worker.current = task;
    setBusy('正在加载本地模型');
    setError('');
    try {
      const matte = await segment(s.original, task.signal, () => setBusy('正在识别主体'));
      if (worker.current !== task) return;
      record();
      const { width, height } = s.mask.canvas;
      s.mask.clearRect(0, 0, width, height);
      s.mask.drawImage(matte, 0, 0, width, height);
      draw();
    } catch (e) {
      if (!task.signal.aborted) setError(e instanceof Error ? e.message : '无法抠图');
    } finally {
      if (worker.current === task) {
        worker.current = null;
        setBusy('');
      }
    }
  }
  useEffect(() => {
    if (!src) return;
    let live = true;
    const original = new Image();
    original.onload = async () => {
      if (!live) return;
      const { naturalWidth: w, naturalHeight: h } = original;
      const ratio = Math.min(
        MASK_SIDE / Math.max(w, h),
        Math.sqrt(MASK_PIXELS / (w * h)),
        Math.max(1, 600 / Math.max(w, h)),
      );
      const file = image.brushMask?.assetId;
      const m = file ? undefined : image.brushMask;
      const view = canvas.current!;
      view.width = m?.width ?? Math.max(1, Math.floor(w * ratio));
      view.height = m?.height ?? Math.max(1, Math.floor(h * ratio));
      view.parentElement!.style.setProperty('--aspect', String(view.width / view.height));
      // Resample once. Switching between GPU and software sampling mid-stroke
      // can otherwise give different edge alpha for the very same mask.
      const source = document.createElement('canvas');
      source.width = view.width;
      source.height = view.height;
      source
        .getContext('2d', { willReadFrequently: true })!
        .drawImage(original, 0, 0, view.width, view.height);
      surface.current = {
        original: source,
        mask: maskSurface(view.width, view.height, m ? maskAlpha(m) : undefined),
        past: [],
        future: [],
      };
      if (file) {
        try {
          const originalMask = await imageFor('/api/assets/' + file + '/file');
          if (!live) return;
          const s = surface.current!;
          s.mask.clearRect(0, 0, view.width, view.height);
          s.mask.drawImage(originalMask, 0, 0, view.width, view.height);
          s.initial = s.mask.getImageData(0, 0, view.width, view.height);
        } catch {
          if (live) {
            surface.current = null;
            setError('原尺寸蒙版无法读取');
            setBusy('');
          }
          return;
        }
      }
      draw();
      setBusy('');
      if (auto) smart();
    };
    original.onerror = () => {
      if (live) {
        setError('原图读取失败，请检查素材。');
        setBusy('');
      }
    };
    original.src = src;
    return () => {
      live = false;
      worker.current?.abort();
      worker.current = null;
      surface.current = null;
    };
  }, [src]);
  function pointer(ev: PointerEvent<HTMLCanvasElement>, start = false) {
    const c = ev.currentTarget;
    if (!surface.current || busy) return;
    const rect = c.getBoundingClientRect(),
      x = ((ev.clientX - rect.left) / rect.width) * c.width,
      y = ((ev.clientY - rect.top) / rect.height) * c.height;
    const radius = size / 2;
    Object.assign(cursor.current!.style, {
      display: 'block',
      left: (x / c.width) * 100 + '%',
      top: (y / c.height) * 100 + '%',
      width: (size / c.width) * 100 + '%',
    });
    if (start) {
      if (ev.button !== 0 || !ev.isPrimary) return;
      c.setPointerCapture(ev.pointerId);
      record();
      ink.current = blankInk(c.width, c.height);
      last.current = { x, y };
    }
    if (!last.current || !c.hasPointerCapture(ev.pointerId)) return;
    const prev = last.current,
      ctx = surface.current.mask;
    dab(ink.current!, prev, { x, y }, radius, hard / 100, flow / 100);
    ctx.putImageData(surface.current.past.at(-1)!, 0, 0);
    compositeStroke(ctx, ink.current!, restore, opacity / 100);
    last.current = { x, y };
    draw();
  }
  async function apply() {
    try {
      const store = useEditor.getState(),
        current = findDesignElement(store.present.elements, image.id);
      if (
        !current ||
        current.src !== image.src ||
        pathTo(store.present.elements, image.id).some((e) => e.locked) ||
        JSON.stringify(image.brushMask) !== JSON.stringify(current.brushMask)
      )
        throw Error('原图或蒙版已变化，请关闭后重新打开。');
      const s = surface.current!;
      if (image.brushMask?.assetId && s.initial) {
        const assets = new CreationAssets();
        setBusy('正在保存原尺寸蒙版');
        try {
          const draft = structuredClone(store.present);
          findDesignElement(draft.elements, image.id)!.brushMask = await refineMask(
            assets,
            image.brushMask,
            s.mask,
            s.initial,
          );
          await assets.accept(draft, (doc) => {
            if (!canvas.current || useEditor.getState().present !== store.present)
              throw Error('画板已变化，请重新打开');
            store.commit(doc);
          });
        } finally {
          assets.release();
          setBusy('');
        }
      } else store.patch(image.id, { brushMask: packSurface(s.mask) });
      close();
    } catch (e) {
      setError(
        e instanceof Error && e.name !== 'ZodError' ? e.message : '无法保存蒙版，请检查画板和蒙版数据量。',
      );
    }
  }
  return (
    <Dialog title={auto ? '智能抠图 · 精修蒙版' : '画笔蒙版'} wide onClose={close}>
      <div className="mask-editor">
        <div className="retouch-row">
          <button disabled={!!busy || !surface.current} onClick={smart}>
            <Scissors size={15} />
            重新抠图
          </button>
          <button disabled={!history[0] || !!busy} onClick={() => record('undo')} aria-label="撤销笔画">
            <Undo2 size={16} />
          </button>
          <button disabled={!history[1] || !!busy} onClick={() => record('redo')} aria-label="重做笔画">
            <Redo2 size={16} />
          </button>
          <button
            disabled={!!busy || !surface.current}
            onClick={() => {
              record();
              const ctx = surface.current!.mask;
              ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
              draw();
            }}
          >
            全部显示
          </button>
          <label>
            <input
              type="checkbox"
              checked={overlay}
              onChange={(ev) => {
                setOverlay(ev.target.checked);
                draw(ev.target.checked);
              }}
            />
            红色叠加
          </label>
          <select aria-label="蒙版缩放" value={zoom} onChange={(ev) => setZoom(+ev.target.value)}>
            <option value={1}>适应窗口</option>
            <option value={2}>放大 2 倍</option>
            <option value={4}>放大 4 倍</option>
          </select>
        </div>
        <div className="mask-viewport">
          <div
            className="mask-paper"
            style={{ width: 'calc(min(100%, var(--aspect,1) * 48dvh) * ' + zoom + ')' }}
          >
            <canvas
              ref={canvas}
              aria-label="绘制蒙版"
              onPointerDown={(ev) => pointer(ev, true)}
              onPointerMove={(ev) => pointer(ev)}
              onLostPointerCapture={() => {
                last.current = null;
                ink.current = null;
              }}
              onPointerLeave={() => {
                if (cursor.current) cursor.current.style.display = 'none';
              }}
            />
            <div ref={cursor} className="mask-cursor" />
          </div>
        </div>
        <div className="retouch-row">
          <button aria-pressed={!restore} onClick={() => setRestore(false)}>
            <Eraser size={15} />
            擦除
          </button>
          <button aria-pressed={restore} onClick={() => setRestore(true)}>
            <Brush size={15} />
            恢复
          </button>
          <label>
            大小 {size} px
            <input
              aria-label="画笔大小"
              type="range"
              min="2"
              max="240"
              value={size}
              onChange={(e) => setSize(+e.target.value)}
            />
          </label>
          <label>
            硬度 {hard}%
            <input
              aria-label="画笔硬度"
              type="range"
              min="0"
              max="100"
              value={hard}
              onChange={(e) => setHard(+e.target.value)}
            />
          </label>
        </div>
        <div className="retouch-row">
          {(
            [
              ['笔刷不透明度', opacity, setOpacity],
              ['流量', flow, setFlow],
              ['密度', density, setDensity],
              ['羽化', feather, setFeather],
            ] as const
          ).map(([name, value, set]) => (
            <label key={name}>
              {name} {value}
              {name === '羽化' ? 'px' : '%'}
              <input
                type="range"
                min="0"
                max="100"
                aria-label={name}
                value={value}
                onChange={(e) => set(+e.target.value)}
              />
            </label>
          ))}
          <button
            disabled={!!busy || !surface.current}
            onClick={() => {
              record();
              adjustMask(surface.current!.mask, { invert: true });
              draw();
            }}
          >
            反相
          </button>
          <button
            disabled={!!busy || !surface.current || (density === 100 && !feather)}
            onClick={() => {
              record();
              adjustMask(surface.current!.mask, { density: density / 100, feather });
              draw();
              setDensity(100);
              setFeather(0);
            }}
          >
            应用密度与羽化
          </button>
        </div>
        <ErrorBox error={error} />
        <div className="retouch-row">
          <span role="status">
            {busy ? (
              <>
                <Spinner />
                {busy}…
              </>
            ) : (
              '蒙版草稿 · 应用后保留裁切、翻转和样式。'
            )}
          </span>
          <button onClick={close}>取消</button>
          <button
            className="primary"
            onClick={apply}
            disabled={!!busy || !surface.current || density !== 100 || !!feather}
          >
            应用蒙版
          </button>
        </div>
      </div>
    </Dialog>
  );
}
