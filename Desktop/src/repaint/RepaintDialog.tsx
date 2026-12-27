import { aiSetting, rememberAI } from '../services/account';
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  Brush,
  Circle,
  Eraser,
  Lasso,
  RectangleHorizontal,
  Redo2,
  Sparkles,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import type { DesignDocument, DesignElement } from '@poster/design-schema';
import type { FillDraft, useLocalMcp } from '../editor/useLocalMcp';
import {
  applyPatch,
  composite,
  eligibility,
  paint,
  photo,
  prepare,
  type Stroke,
  type Surface,
  type Tool,
  type Frame,
} from './pixels';
import './repaint.css';

const tools = {
  brush: ['画笔', Brush],
  erase: ['擦除', Eraser],
  rect: ['矩形', RectangleHorizontal],
  ellipse: ['椭圆', Circle],
  lasso: ['套索', Lasso],
} as const;
type Props = {
  base: DesignDocument;
  image: DesignElement;
  draft: FillDraft;
  bridge: ReturnType<typeof useLocalMcp>;
  close: () => void;
};
function preview(c: Surface, slot: HTMLCanvasElement | null) {
  if (!slot) return;
  slot.width = slot.height = 240;
  slot.getContext('2d')!.drawImage(c, 0, 0, 240, 240);
}
export function RepaintDialog({ base, image, draft, bridge, close }: Props) {
  const brushRing = useRef<HTMLDivElement>(null);
  const dialog = useRef<HTMLDialogElement>(null),
    canvas = useRef<Surface>(null),
    mask = useRef<Surface>(null),
    sample = useRef<Surface>(null),
    region = useRef<Surface>(null);
  const [src, setSrc] = useState<Surface>(),
    [tool, setTool] = useState<Tool>('brush'),
    [size, setSize] = useState(() => aiSetting('brush', 4)),
    [zoom, setZoom] = useState(1);
  const [history, setHistory] = useState<Stroke[]>([]),
    [cursor, setCursor] = useState(0),
    stroke = useRef<Stroke | null>(null);
  const [prompt, setPrompt] = useState(draft.prompt ?? ''),
    [code, setCode] = useState(''),
    [error, setError] = useState('');
  const [frame, setFrame] = useState<Frame>(),
    [result, setResult] = useState<HTMLImageElement>(),
    patch = useRef<Surface | null>(null);
  const [feather, setFeather] = useState(() => aiSetting('feather', 8)),
    [blur, setBlur] = useState(() => aiSetting('blur', 0)),
    [split, setSplit] = useState(100);
  const [busy, setBusy] = useState(''),
    request = useRef<AbortController | null>(null);
  useEffect(() => {
    if (bridge.connected) setCode('');
  }, [bridge.connected]);
  const reason = eligibility(base, image);
  const enabled = !!frame && !busy && !!bridge.fillProviders?.agy && !!prompt.trim();
  useLayoutEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => {
      request.current?.abort();
      node.close();
    };
  }, []);
  useEffect(() => {
    if (reason) return;
    let live = true;
    photo(image)
      .then((s) => {
        if (!live) return;
        setSrc(s);
        if (draft.box) {
          const [x, y, w, h] = draft.box;
          setHistory([
            {
              tool: 'rect',
              size: 1,
              points: [
                [x * s.width, y * s.height],
                [(x + w) * s.width, (y + h) * s.height],
              ],
            },
          ]);
          setCursor(1);
        }
      })
      .catch(() => {
        if (live) setError('读取图片失败，请检查原素材。');
      });
    return () => {
      live = false;
    };
  }, [image, draft, reason]);
  useLayoutEffect(() => {
    if (!src) return;
    paint(mask.current!, history.slice(0, cursor));
    setError('');
    if (!cursor) {
      setFrame(undefined);
      return;
    }
    try {
      setFrame(prepare(src, mask.current!));
    } catch (e) {
      setFrame(undefined);
      setError((e as Error).message);
    }
  }, [src, history, cursor]);
  useLayoutEffect(() => {
    if (frame) {
      preview(frame.local, sample.current);
      preview(frame.binary, region.current);
    }
  }, [frame]);
  useLayoutEffect(() => {
    if (!src) return;
    const ctx = canvas.current!.getContext('2d', { willReadFrequently: true })!;
    ctx.clearRect(0, 0, src.width, src.height);
    ctx.drawImage(src, 0, 0);
    patch.current = null;
    if (!frame || !result) return;
    const piece = composite(frame, result, src, feather, blur);
    patch.current = piece;
    ctx.drawImage(piece, frame.left, frame.top);
  }, [src, frame, result, feather, blur]);
  useLayoutEffect(() => {
    if (!src || !frame) return;
    const c = mask.current!;
    if (!result) {
      paint(c, history.slice(0, cursor));
      return;
    }
    const ctx = c.getContext('2d')!;
    const x = frame.left + (split * frame.width) / 100;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.drawImage(src, x, 0, src.width - x, src.height, x, 0, src.width - x, src.height);
    if (split > 0 && split < 100) {
      ctx.fillStyle = '#fff';
      ctx.fillRect(x, 0, Math.max(1, src.width / 800), src.height);
    }
  }, [result, frame, src, split, history, cursor]);
  function point(e: PointerEvent<Surface>): [number, number] {
    const r = e.currentTarget.getBoundingClientRect();
    return [((e.clientX - r.left) * src!.width) / r.width, ((e.clientY - r.top) * src!.height) / r.height];
  }
  function start(e: PointerEvent<Surface>) {
    if (!src || busy || result || !e.isPrimary || e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    stroke.current = { tool, points: [point(e)], size: (size * Math.max(src.width, src.height)) / 100 };
    paint(e.currentTarget, [...history.slice(0, cursor), stroke.current]);
  }
  function move(e: PointerEvent<Surface>) {
    if (brushRing.current && src) {
      const [x, y] = point(e);
      const ring = brushRing.current.style;
      ring.display = 'block';
      ring.left = (x / src.width) * 100 + '%';
      ring.top = (y / src.height) * 100 + '%';
    }
    if (!stroke.current || !e.isPrimary) return;
    const p = stroke.current.points;
    if (tool === 'rect' || tool === 'ellipse') p[1] = point(e);
    else p.push(point(e));
    paint(e.currentTarget, [...history.slice(0, cursor), stroke.current]);
  }
  function end(e: PointerEvent<Surface>) {
    if (!stroke.current || !e.isPrimary) return;
    if (tool !== 'brush' && tool !== 'erase') move(e);
    const next = [...history.slice(0, cursor), stroke.current];
    stroke.current = null;
    setHistory(next);
    setCursor(next.length);
  }
  async function run(label: string, task: (signal: AbortSignal) => Promise<void>) {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(label);
    setError('');
    try {
      await task(controller.signal);
    } catch (e) {
      if (!controller.signal.aborted) setError((e as Error).message);
    } finally {
      request.current = null;
      setBusy('');
    }
  }
  function generate() {
    if (!enabled || !frame || stroke.current) return;
    if (!window.confirm('将右侧两张预览图和提示词通过本机 AGY 发送至 Google，消耗账号额度。继续生成一张？'))
      return;
    void run('正在通过 AGY 生成…', async (signal) => {
      const reply = await bridge.sendFill(
        {
          provider: 'agy',
          prompt: prompt.trim(),
          confirmed: true,
          base: frame.local.toDataURL().split(',')[1],
          mask: frame.binary.toDataURL().split(',')[1],
        },
        signal,
      );
      if (!reply.image || !['image/jpeg', 'image/png'].includes(reply.mime ?? ''))
        throw Error('AGY 没有返回有效图片');
      const img = new Image();
      img.src = 'data:' + reply.mime + ';base64,' + reply.image;
      await img.decode();
      signal.throwIfAborted();
      if (img.width !== img.height || img.width < 256 || img.width > 4096)
        throw Error('回图比例或分辨率不符，请重新生成');
      setSplit(100);
      setResult(img);
    });
  }
  function apply() {
    if (!frame || !patch.current || !result) return;
    void run('正在保存图层…', async (signal) => {
      await applyPatch(base, image, frame, patch.current!, signal);
      close();
    });
  }
  return createPortal(
    <dialog
      className="repaint"
      aria-label="AI 局部重绘"
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <header>
        <Sparkles size={19} />
        <strong>AI 局部重绘</strong>
        <span>{image.name}</span>
        <button aria-label="关闭重绘" onClick={close}>
          <X size={18} />
        </button>
      </header>
      <div className="rp-main">
        <div className="rp-work">
          <div className="rp-tools">
            {(Object.keys(tools) as Tool[]).map((k) => {
              const [name, Icon] = tools[k];
              return (
                <button
                  key={k}
                  aria-pressed={tool === k}
                  disabled={!!result || !!busy}
                  onClick={() => setTool(k)}
                  title={name}
                  aria-label={name}
                >
                  <Icon size={16} />
                  <span>{name}</span>
                </button>
              );
            })}
            <i />
            <button
              aria-label="撤销选区"
              title="撤销选区"
              disabled={!cursor || !!result || !!busy}
              onClick={() => setCursor(cursor - 1)}
            >
              <Undo2 size={16} />
            </button>
            <button
              aria-label="重做选区"
              title="重做选区"
              disabled={cursor === history.length || !!result || !!busy}
              onClick={() => setCursor(cursor + 1)}
            >
              <Redo2 size={16} />
            </button>
            <button
              aria-label="清空选区"
              title="清空选区"
              disabled={!cursor || !!result || !!busy}
              onClick={() => setCursor(0)}
            >
              <Trash2 size={16} />
            </button>
          </div>
          <div className="rp-viewport">
            {src ? (
              <div className="rp-holder" style={{ width: zoom * 100 + '%', height: zoom * 100 + '%' }}>
                <div
                  className="rp-image"
                  style={{
                    aspectRatio: src.width / src.height,
                    width: 'min(100cqw, ' + (100 * src.width) / src.height + 'cqh)',
                  }}
                >
                  <canvas ref={canvas} width={src.width} height={src.height} aria-label="重绘图像预览" />
                  <canvas
                    ref={mask}
                    width={src.width}
                    height={src.height}
                    aria-label="绘制重绘选区"
                    style={{ opacity: result ? 1 : 0.55, cursor: result ? 'default' : 'crosshair' }}
                    onPointerDown={start}
                    onPointerMove={move}
                    onPointerLeave={() => {
                      if (brushRing.current) brushRing.current.style.display = 'none';
                    }}
                    onPointerUp={end}
                    onPointerCancel={(e) => {
                      stroke.current = null;
                      paint(e.currentTarget, history.slice(0, cursor));
                    }}
                  />
                  {!busy && !result && (tool === 'brush' || tool === 'erase') && (
                    <div
                      aria-hidden="true"
                      className="rp-ring"
                      ref={brushRing}
                      style={{ width: (size * Math.max(src.width, src.height)) / src.width + '%' }}
                    />
                  )}
                </div>
              </div>
            ) : (
              <p>{reason || error || '正在读取图层…'}</p>
            )}
          </div>
          <footer>
            {result ? (
              <label>
                原图
                <input
                  aria-label="对比原图"
                  type="range"
                  min={0}
                  max={100}
                  value={split}
                  onChange={(e) => setSplit(+e.target.value)}
                />
                新图
              </label>
            ) : tool === 'brush' || tool === 'erase' ? (
              <label>
                笔刷
                <input
                  aria-label="重绘笔刷大小"
                  type="range"
                  min=".2"
                  max="20"
                  step=".2"
                  value={size}
                  onChange={(e) => {
                    setSize(+e.target.value);
                    rememberAI('brush', +e.target.value);
                  }}
                />
                {Math.round((size * Math.max(src?.width ?? 0, src?.height ?? 0)) / 100)} px
              </label>
            ) : (
              <small>拖动绘制选区，可连续添加</small>
            )}
            <select aria-label="重绘缩放" value={zoom} onChange={(e) => setZoom(+e.target.value)}>
              {[1, 1.5, 2, 3, 4].map((v) => (
                <option key={v} value={v}>
                  {v === 1 ? '适应窗口' : v + '×'}
                </option>
              ))}
            </select>
          </footer>
        </div>
        <aside>
          <strong>AGY · 客户端默认模型</strong>
          {!bridge.connected ? (
            <>
              <small>向本机助手说「用 poster-local 获取配对码」。连接后，点击生成才会发送图片。</small>
              <div className="rp-connect">
                <input
                  autoComplete="off"
                  type="password"
                  placeholder="本机配对码"
                  aria-label="重绘配对码"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                />
                <button disabled={!code || bridge.state === 'pairing'} onClick={() => bridge.connect(code, bridge.preferPopup)}>
                  {bridge.state === 'pairing' ? '连接中…' : bridge.preferPopup ? '独立窗口连接' : '连接'}
                </button>
              </div>
              <button
                disabled={!code || bridge.state === 'pairing'}
                onClick={() => bridge.connect(code, !bridge.preferPopup)}
              >
                {bridge.preferPopup ? '改用直接连接' : '用独立窗口连接'}
              </button>
              {bridge.notice && <small>{bridge.notice}</small>}
            </>
          ) : !bridge.fillProviders?.agy ? (
            <small role="alert">未检测到 AGY。请登录 Antigravity CLI，并重启新版 poster-local。</small>
          ) : (
            <small>已连接本机 · 由 Antigravity 调用生图工具</small>
          )}
          <hr />
          <strong>发送范围</strong>
          {frame ? (
            <div className="rp-pair">
              <figure>
                <canvas ref={sample} />
                <figcaption>局部原图</figcaption>
              </figure>
              <figure>
                <canvas ref={region} />
                <figcaption>白色区域可修改</figcaption>
              </figure>
            </div>
          ) : (
            <small>在图上涂抹或框选。生成前可在此查看将要发送的图像和蒙版。</small>
          )}
          <label className="rp-prompt">
            描述修改
            <textarea
              rows={4}
              maxLength={1600}
              value={prompt}
              disabled={!!busy}
              placeholder="例如，在远处的海面加一艘半沉的旧货轮，保持灰蓝色雾气"
              onChange={(e) => {
                setError('');
                setPrompt(e.target.value);
              }}
            />
          </label>
          {result && (
            <>
              <label>
                羽化
                <input
                  aria-label="重绘羽化"
                  type="range"
                  min={0}
                  max={60}
                  value={feather}
                  onChange={(e) => {
                    setFeather(+e.target.value);
                    rememberAI('feather', +e.target.value);
                  }}
                />
                {feather}px
              </label>
              <label>
                虚化
                <input
                  aria-label="重绘虚化"
                  type="range"
                  min={0}
                  max={14}
                  step=".5"
                  value={blur}
                  onChange={(e) => {
                    setBlur(+e.target.value);
                    rememberAI('blur', +e.target.value);
                  }}
                />
                {blur}px
              </label>
              <button
                disabled={!!busy}
                onClick={() => {
                  setResult(undefined);
                  setError('');
                }}
              >
                返回修改选区
              </button>
            </>
          )}
          <small>仅发送上方两张图和描述至 Google。使用 AGY 账号额度，选区外由本机保留。</small>
          {error && <small role="alert">{error}</small>}
          {busy ? (
            <>
              <span role="status">{busy}</span>
              <button onClick={() => request.current?.abort()}>取消本次操作</button>
              <small>取消会停止本机等待。已提交的生成仍可能消耗账号额度。</small>
            </>
          ) : (
            <>
              <button className={result ? '' : 'rp-primary'} disabled={!enabled} onClick={generate}>
                <Sparkles size={16} />
                {result ? '重新生成' : '生成预览'}
              </button>
              {result && (
                <button className="rp-primary" onClick={apply}>
                  应用为新图层
                </button>
              )}
            </>
          )}
        </aside>
      </div>
    </dialog>,
    document.body,
  );
}
