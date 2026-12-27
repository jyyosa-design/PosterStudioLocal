import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { ScanFace, Undo2, Redo2 } from 'lucide-react';
import {
  portraitLabels,
  cosPortrait,
  portraitSchema,
  type DesignElement,
  type Portrait,
  type Stroke,
} from '@poster/design-schema';
import { imageFor } from '../canvas/PosterCanvas';
import { useEditor } from '../stores/editorStore';
import { pathTo } from '../stores/layerTree';
import { detectFace } from './detect';
import { renderPortrait } from './render';
import './portrait.css';

type Tool = Stroke['tool'];
type Point = Stroke['points'][number];
const tools: Record<Tool, string> = {
  warp: '向前变形',
  left: '向左推移',
  bloat: '膨胀',
  pucker: '收缩',
  cw: '顺时针',
  ccw: '逆时针',
  smooth: '平滑',
  restore: '重建',
  freeze: '冻结',
  thaw: '解冻',
};
export function PortraitPanel({ layer }: { layer: DesignElement }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="portrait-entry">
      <button className="match-open" disabled={!layer.editable} onClick={() => setOpen(true)}>
        <ScanFace size={16} />
        人像精修与液化
      </button>
      <p>
        {layer.portrait?.face ? '已定位面部' : '本机识别人脸或手动框选'} ·{' '}
        {layer.portrait?.strokes?.length ?? 0} 笔液化
      </p>
      <p>在原片上调整，保留妆发与皮肤纹理。应用后可随时回来修改。</p>
      {open && createPortal(<Studio layer={layer} close={() => setOpen(false)} />, document.body)}
    </div>
  );
}
function Studio({ layer, close }: { layer: DesignElement; close: () => void }) {
  const original = useRef(layer).current;
  const dialog = useRef<HTMLDialogElement>(null),
    canvas = useRef<HTMLCanvasElement>(null),
    view = useRef<HTMLDivElement>(null);
  const [img, setImg] = useState<HTMLImageElement>(),
    [message, say] = useState('正在读取原片…');
  const [busy, setBusy] = useState(false),
    [warp, setWarp] = useState(false),
    [before, compare] = useState(false),
    [mask, setMask] = useState(false),
    [overlay, setOverlay] = useState(true);
  const [zoom, setZoom] = useState(original.portrait?.face ? 1 : 0),
    [focus, setFocus] = useState(0);
  const [tool, setTool] = useState<Tool>('warp'),
    [size, setSize] = useState(50),
    [pressure, setPressure] = useState(40),
    [density, setDensity] = useState(50);
  const [p, set] = useState<Portrait>(original.portrait ?? {}),
    undo = useRef<Portrait[]>([]),
    redo = useRef<Portrait[]>([]);
  const [drawing, draw] = useState<Stroke>(),
    [box, mark] = useState<[Point, Point]>(),
    [manual, select] = useState(false);
  const cursor = useRef<HTMLDivElement>(null),
    abort = useRef<AbortController | null>(null);
  const [dragging, drag] = useState(false),
    slider = useRef<Portrait | null>(null);
  function record(previous: Portrait) {
    undo.current = [...undo.current.slice(-59), previous];
    redo.current = [];
  }
  function edit(next: Portrait) {
    const parsed = portraitSchema.safeParse(next);
    if (!parsed.success) {
      say(parsed.error.issues[0].message);
      return;
    }
    record(p);
    set(next);
    say('');
  }
  function history(back: boolean) {
    const [from, to] = back ? [undo, redo] : [redo, undo];
    const next = from.current.pop();
    if (!next) return;
    to.current.push(p);
    set(next);
    say('');
    select(false);
  }
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    const controller = new AbortController();
    abort.current = controller;
    imageFor(original.src!)
      .then((image) => {
        if (!controller.signal.aborted) {
          setImg(image);
          setSize(
            Math.max(1, Math.min(50, Math.floor(0.1 * Math.max(image.naturalWidth, image.naturalHeight)))),
          );
          say('');
        }
      })
      .catch(() => say('原片读取失败，请检查素材后重试'));
    return () => {
      controller.abort();
      el.close();
    };
  }, [original]);
  const W = img?.naturalWidth ?? 1,
    H = img?.naturalHeight ?? 1,
    L = Math.max(W, H);
  useEffect(() => {
    if (!img) return;
    const c = canvas.current!;
    const frame = requestAnimationFrame(() => {
      const preview = before ? {} : drawing ? { ...p, strokes: [...(p.strokes ?? []), drawing] } : p;
      const scale = dragging || drawing ? Math.min(1, 2600 / L) : zoom ? 1 : Math.min(1, 3000 / L);
      try {
        renderPortrait(img, preview, c, scale, !before && !warp && mask, !before && warp && overlay);
      } catch {
        say('预览失败，请检查图片尺寸或重试');
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [img, p, drawing, zoom, before, mask, overlay, warp, dragging, L]);
  const faceBox = p.face?.box;
  function center() {
    setZoom(1);
    setFocus((v) => v + 1);
  }
  useEffect(() => {
    if (!zoom || !view.current || !img) return;
    const [x, y, w, h] = faceBox ?? [0, 0, 1, 1],
      v = view.current;
    v.scrollTo((x + w / 2) * W * zoom - v.clientWidth / 2, (y + h / 2) * H * zoom - v.clientHeight / 2);
  }, [zoom, focus, faceBox, img, H, W]);
  async function detect() {
    if (!img) return;
    setBusy(true);
    say('本机识别中…');
    select(false);
    const signal = abort.current!.signal;
    try {
      const face = await detectFace(img, signal);
      if (signal.aborted) return;
      if (face) {
        edit({ ...p, face });
        center();
      } else {
        say('未识别到人脸，请拖框选中完整面部');
        select(true);
      }
    } catch {
      if (!signal.aborted) {
        say('模型不可用，请拖框选中完整面部');
        select(true);
      }
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }
  function save() {
    const state = useEditor.getState(),
      path = pathTo(state.present.elements, original.id),
      live = path.at(-1);
    if (
      !live ||
      live.src !== original.src ||
      path.some((e) => e.locked || !e.editable) ||
      JSON.stringify(live.portrait) !== JSON.stringify(original.portrait)
    ) {
      say('原图或图层状态已变化，请取消并重新打开');
      return;
    }
    state.patch(original.id, { portrait: p.face || p.strokes?.length ? p : undefined });
    close();
  }
  function point(e: PointerEvent<HTMLCanvasElement>): Point {
    const b = e.currentTarget.getBoundingClientRect(),
      norm = (n: number) => Math.max(0, Math.min(1, Math.round(n * 100000) / 100000));
    return [
      norm((e.clientX - b.left) / b.width),
      norm((e.clientY - b.top) / b.height),
      e.pointerType === 'pen' && e.pressure ? norm(e.pressure) : 1,
    ];
  }
  function move(e: PointerEvent<HTMLCanvasElement>) {
    const pt = point(e);
    if (cursor.current) {
      const diameter = (2 * size * e.currentTarget.getBoundingClientRect().width) / W;
      Object.assign(cursor.current.style, {
        left: e.clientX + 'px',
        top: e.clientY + 'px',
        width: diameter + 'px',
        height: diameter + 'px',
      });
    }
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    if (box) mark([box[0], pt]);
    if (drawing && drawing.points.length < 2047) {
      const next = { ...drawing, points: [...drawing.points, pt] };
      if (portraitSchema.shape.strokes.safeParse([next]).success) draw(next);
      else say('笔触过长，请分段绘制');
    }
  }
  function finish(e: PointerEvent<HTMLCanvasElement>) {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const pt = point(e);
    if (box) {
      const [a, b] = box[0],
        w = Math.abs(a - pt[0]),
        h = Math.abs(b - pt[1]);
      if (w * W >= 16 && h * H >= 16) {
        edit({ ...p, face: { box: [Math.min(a, pt[0]), Math.min(b, pt[1]), w, h] } });
        select(false);
        center();
      } else say('请框选完整面部');
      mark(undefined);
    }
    if (drawing) {
      const last = drawing.points.at(-1)!;
      const stroke =
        last[0] === pt[0] && last[1] === pt[1] ? drawing : { ...drawing, points: [...drawing.points, pt] };
      edit({ ...p, strokes: [...(p.strokes ?? []), stroke] });
      draw(undefined);
    }
  }
  const enabled = !!img && !busy;
  const file = useRef<HTMLInputElement>(null);
  function exportRecipe() {
    const blob = new Blob(
      [JSON.stringify({ format: 'poster-portrait-1', width: W, height: H, portrait: p }, null, 2)],
      { type: 'application/json' },
    );
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'poster-portrait.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  async function importRecipe(source: File) {
    setBusy(true);
    try {
      if (source.size > 2000000) throw Error();
      const data = JSON.parse(await source.text());
      if (data?.format !== 'poster-portrait-1') throw Error();
      if (data.width !== W || data.height !== H) {
        say('尺寸不同，请在原照片上载入');
        return;
      }
      const recipe = portraitSchema.parse(data.portrait);
      if (abort.current?.signal.aborted) return;
      edit(recipe);
      select(false);
      setMask(false);
      setWarp(false);
      center();
      say('已预览参数，请确认使用同一原片');
    } catch {
      say('无法读取精修参数，请选择有效的精修 JSON 文件');
    } finally {
      setBusy(false);
    }
  }
  return (
    <dialog
      ref={dialog}
      className="portrait-studio"
      aria-label="人像精修与液化"
      onCancel={close}
      onKeyDown={(e) => {
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && enabled) {
          e.preventDefault();
          history(!e.shiftKey);
        }
      }}
    >
      <header>
        <strong>人像精修</strong>
        <span>{layer.name}</span>
        <button
          aria-label="撤销精修"
          disabled={!enabled || !undo.current.length}
          onClick={() => history(true)}
        >
          <Undo2 size={16} />
        </button>
        <button
          aria-label="重做精修"
          disabled={!enabled || !redo.current.length}
          onClick={() => history(false)}
        >
          <Redo2 size={16} />
        </button>
        <button aria-pressed={before} disabled={!enabled} onClick={() => compare(!before)}>
          对比原片
        </button>
        <button onClick={close}>取消</button>
        <button className="commit" disabled={!enabled} onClick={save}>
          应用到图层
        </button>
      </header>
      <div ref={view} className="portrait-view">
        <div style={{ width: zoom ? W * zoom : '100%', height: zoom ? H * zoom : '100%' }}>
          <div
            className="portrait-stage"
            style={{ aspectRatio: W / H, width: zoom ? W * zoom : `min(100%, ${(W / H) * 100}cqh)` }}
          >
            <canvas
              ref={canvas}
              aria-label="人像原片预览"
              style={{ cursor: manual || warp ? 'crosshair' : 'default' }}
              onPointerDown={(e) => {
                if (!enabled || before || (!warp && !manual) || e.button !== 0 || !e.isPrimary) return;
                const pt = point(e);
                e.currentTarget.setPointerCapture(e.pointerId);
                if (manual) mark([pt, pt]);
                else
                  draw({
                    tool,
                    radius: Math.min(0.2, Math.max(0.001, size / L)),
                    strength: pressure / 100,
                    density: density / 100,
                    points: [pt],
                  });
              }}
              onPointerMove={move}
              onPointerCancel={() => {
                mark(undefined);
                draw(undefined);
              }}
              onPointerUp={finish}
            />
            {box && (
              <i
                style={{
                  position: 'absolute',
                  border: '1px dashed white',
                  outline: '1px solid black',
                  pointerEvents: 'none',
                  left: Math.min(box[0][0], box[1][0]) * 100 + '%',
                  top: Math.min(box[0][1], box[1][1]) * 100 + '%',
                  width: Math.abs(box[0][0] - box[1][0]) * 100 + '%',
                  height: Math.abs(box[0][1] - box[1][1]) * 100 + '%',
                }}
              />
            )}
            {warp && !before && <div className="portrait-cursor" ref={cursor} />}
          </div>
        </div>
      </div>
      <aside>
        <fieldset disabled={!enabled || before}>
          <nav>
            <button aria-pressed={!warp} onClick={() => setWarp(false)}>
              人像
            </button>
            <button
              aria-pressed={warp}
              onClick={() => {
                setWarp(true);
                select(false);
                say('');
              }}
            >
              液化
            </button>
          </nav>
          {warp ? (
            <>
              <h3>液化画笔 · {p.strokes?.length ?? 0} 笔</h3>
              <div className="portrait-tools">
                {(Object.keys(tools) as Tool[]).map((k) => (
                  <button key={k} aria-pressed={tool === k} onClick={() => setTool(k)}>
                    {tools[k]}
                  </button>
                ))}
              </div>
              {(
                [
                  ['半径', size, setSize],
                  ['压力', pressure, setPressure],
                  ['密度', density, setDensity],
                ] as const
              ).map(([name, value, update]) => (
                <label key={name}>
                  {name}
                  <output>
                    {value}
                    {name === '半径' ? ' px' : '%'}
                  </output>
                  <input
                    aria-label={name}
                    type="range"
                    min={name === '半径' ? Math.ceil(L * 0.001) : 0}
                    max={name === '半径' ? Math.max(1, Math.floor(L * 0.2)) : 100}
                    value={value}
                    onChange={(e) => update(+e.target.value)}
                  />
                </label>
              ))}
              <label>
                <input type="checkbox" checked={overlay} onChange={(e) => setOverlay(e.target.checked)} />{' '}
                显示冻结区域
              </label>
              <p>在原片上拖动画笔。冻结区以红色标记，只保护后续笔触。</p>
              <button onClick={() => edit({ ...p, strokes: [] })} disabled={!p.strokes?.length}>
                重置液化
              </button>
            </>
          ) : (
            <>
              <h3>{p.face?.regions ? '已识别面部' : p.face ? '手动面部范围' : '定位单人面部'}</h3>
              <div className="portrait-tools">
                <button onClick={detect}>识别人脸</button>
                <button
                  aria-pressed={manual}
                  onClick={() => {
                    select(!manual);
                    say('');
                  }}
                >
                  手动框选
                </button>
              </div>
              {manual && <p>在照片上拖框，从额头到下巴。手动框选按正脸比例估算五官。</p>}
              <fieldset disabled={!p.face || manual}>
                <button className="preset" onClick={() => edit({ ...p, ...cosPortrait, protect: true })}>
                  COS 轻精修
                </button>
                <label>
                  <input
                    type="checkbox"
                    checked={p.protect !== false}
                    onChange={(e) => edit({ ...p, protect: e.target.checked })}
                  />{' '}
                  保护妆发
                </label>
                <label>
                  <input type="checkbox" checked={mask} onChange={(e) => setMask(e.target.checked)} />{' '}
                  显示皮肤范围
                </label>
                {(Object.keys(portraitLabels) as (keyof typeof portraitLabels)[]).map((k) => (
                  <label key={k}>
                    {portraitLabels[k]}
                    <output>
                      {p[k] ?? 0}
                      {k === 'exposure' ? ' EV' : '%'}
                    </output>
                    <input
                      type="range"
                      aria-label={portraitLabels[k]}
                      min={k === 'exposure' ? -1 : 0}
                      max={k === 'exposure' ? 1 : 100}
                      step={k === 'exposure' ? 0.01 : 1}
                      value={p[k] ?? 0}
                      onPointerDown={() => {
                        slider.current = p;
                        drag(true);
                      }}
                      onPointerUp={() => {
                        slider.current = null;
                        drag(false);
                      }}
                      onPointerCancel={() => {
                        slider.current = null;
                        drag(false);
                      }}
                      onChange={(e) => {
                        if (!slider.current || slider.current === p) record(p);
                        set({ ...p, [k]: +e.target.value });
                      }}
                    />
                  </label>
                ))}
                <button onClick={() => edit({ face: p.face, strokes: p.strokes })}>重置人像</button>
              </fieldset>
            </>
          )}
          <div className="portrait-tools recipe">
            <input
              type="file"
              hidden
              ref={file}
              accept=".json,application/json"
              aria-label="精修参数文件"
              onChange={(e) => {
                const source = e.target.files?.[0];
                e.target.value = '';
                if (source) void importRecipe(source);
              }}
            />
            <button onClick={() => file.current?.click()}>载入参数</button>
            <button disabled={!p.face && !p.strokes?.length} onClick={exportRecipe}>
              导出参数
            </button>
          </div>
        </fieldset>
      </aside>
      <footer>
        <button aria-pressed={!zoom} onClick={() => setZoom(0)}>
          适应
        </button>
        <button onClick={center}>100%</button>
        <button
          onClick={() => {
            setZoom(2);
            setFocus((v) => v + 1);
          }}
        >
          200%
        </button>
        <span role="status">
          {message ||
            (before
              ? '原片对比中'
              : mask && !warp
                ? '绿色为皮肤作用范围'
                : zoom
                  ? '滚动查看原片细节'
                  : '原片空间 · 在图层裁切与调色前处理')}
        </span>
      </footer>
    </dialog>
  );
}
