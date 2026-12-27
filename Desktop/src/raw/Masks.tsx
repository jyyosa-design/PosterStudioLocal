import { useState, useEffect, type PointerEvent, type ReactNode } from 'react';
import { rawMaskSchema, type RawMask, type RawParams } from '@poster/design-schema';
import { Slider } from '../editor/AppearanceControls';
import { labels } from './Develop';
import { sourcePoint, viewPoint } from './local';
import type { useRawViewport } from './useRawViewport';
import type { DisplayResult } from './engine';
type Point = [number, number];
type Geometry = RawMask['geometry'];
const names = {
  subject: '主体',
  background: '背景',
  sky: '天空估选',
  linear: '线性渐变',
  radial: '径向渐变',
  brush: '画笔',
  luma: '明度范围',
  color: '颜色范围',
};
type Tool = keyof typeof names;
export type MaskState = { index: number; overlay: boolean; erase: boolean };
export const inactive: MaskState = { index: -1, overlay: false, erase: false };
type Editing = { a: RawParams; state: MaskState; edit: (a: RawParams, merge?: boolean) => void };
export function replaceMask(a: RawParams, i: number, v: Partial<RawMask>) {
  return { ...a, masks: a.masks.map((m, j) => (j === i ? { ...m, ...v } : m)) };
}
function geometry(tool: Tool, a: RawParams): Geometry {
  const center = sourcePoint(0.5, 0.5, a);
  switch (tool) {
    case 'background':
    case 'subject':
      return { kind: 'subject', strokes: [], size: 0.025 };
    case 'sky':
      return { kind: 'sky', strokes: [], size: 0.025 };
    case 'radial':
      return {
        kind: tool,
        center,
        rx: Math.max(0.001, a.crop[2] * 0.25),
        ry: Math.max(0.001, a.crop[3] * 0.25),
      };
    case 'linear':
      return { kind: tool, from: sourcePoint(0.5, 0.1, a), to: sourcePoint(0.5, 0.55, a) };
    case 'luma':
      return { kind: tool, low: 0.5, high: 1 };
    case 'brush':
      return { kind: tool, strokes: [], size: 0.025 };
    case 'color':
      return { kind: tool, color: '#a45545', tolerance: 0.18 };
  }
}
export function Masks({
  a,
  state,
  edit,
  set,
  box,
}: { set: (s: MaskState) => void; box?: RawParams['crop'] } & Editing) {
  const { index: i } = state,
    m = a.masks[i],
    g = m?.geometry;
  const [draft, rename] = useState('');
  useEffect(() => rename(m?.name ?? ''), [m?.name, i]);
  function patch(v: Partial<RawMask>, merge = false) {
    edit(replaceMask(a, i, v), merge);
  }
  function add(tool: Tool) {
    const next = rawMaskSchema.parse({
      name: names[tool] + ' ' + (a.masks.length + 1),
      geometry: geometry(tool, a),
      invert: tool === 'background',
    });
    set({ index: a.masks.length, erase: false, overlay: true });
    edit({ ...a, masks: [...a.masks, next] });
  }
  function focus() {
    if (!box) return;
    const [x, y, w, h] = box,
      width = Math.min(1, Math.max(0.1, w * 1.48)),
      height = Math.min(1, Math.max(0.1, h * 1.32));
    edit({
      ...a,
      crop: [
        Math.min(1 - width, Math.max(0, x + (w - width) / 2)),
        Math.min(1 - height, Math.max(0, y + (h - height) * 0.56)),
        width,
        height,
      ],
    });
  }
  return (
    <section>
      <h3>局部蒙版 · {a.masks.length}</h3>
      <div className="raw-section">
        <div className="raw-tools">
          {(Object.keys(names) as Tool[]).map((k) => (
            <button key={k} disabled={a.masks.length >= 16} onClick={() => add(k)}>
              {names[k]}
            </button>
          ))}
        </div>
        {a.masks.length > 0 && (
          <div className="raw-masks">
            {a.masks.map((v, j) => (
              <button
                key={j}
                aria-pressed={i === j}
                onClick={() => set(i === j ? inactive : { ...inactive, index: j })}
              >
                {v.enabled ? '◉' : '○'} {v.name}
              </button>
            ))}
          </div>
        )}
        {m && (
          <>
            <div className="raw-line">
              <label>
                <input type="checkbox" checked={m.enabled} onChange={() => patch({ enabled: !m.enabled })} />{' '}
                启用
              </label>
              <label>
                <input type="checkbox" checked={m.invert} onChange={() => patch({ invert: !m.invert })} />{' '}
                反选
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={state.overlay}
                  onChange={() => set({ ...state, overlay: !state.overlay })}
                />{' '}
                显示选区
              </label>
            </div>
            <input
              aria-label="蒙版名称"
              key={i + '-' + a.masks.length}
              maxLength={48}
              value={draft}
              onChange={(e) => rename(e.target.value)}
              onBlur={() => {
                const name = draft.trim() || m.name;
                rename(name);
                if (name !== m.name) patch({ name });
              }}
            />
            {g.kind === 'subject' && box && !m.invert && <button onClick={focus}>按主体建议裁切</button>}
            {g.kind === 'sky' && <small>根据画面顶部的颜色和连通区域估选，请检查边缘。</small>}
            {g.kind === 'linear' && <small>在预览上从强到弱拖出渐变。</small>}
            {g.kind === 'radial' && <small>从中心向外拖出椭圆，单击移动中心。</small>}
            {'strokes' in g && (
              <>
                <div className="raw-line">
                  <button
                    aria-pressed={!state.erase}
                    onClick={() => set({ ...state, overlay: true, erase: false })}
                  >
                    涂抹
                  </button>
                  <button
                    aria-pressed={state.erase}
                    onClick={() => set({ ...state, overlay: true, erase: true })}
                  >
                    擦除
                  </button>
                  <button onClick={() => patch({ geometry: { ...g, strokes: [] } })}>清空笔触</button>
                </div>
                <Slider
                  label="笔刷半径"
                  min={0.1}
                  max={Math.max(20, g.size * 100)}
                  unit="%"
                  step={0.1}
                  value={g.size * 100}
                  onChange={(v) => patch({ geometry: { ...g, size: v / 100 } }, true)}
                />
                <small>在照片上绘制，半径按原图长边计算。已用 {g.strokes.length} / 64 笔。</small>
              </>
            )}
            {g.kind === 'luma' && (
              <>
                <Slider
                  label="最低明度"
                  value={g.low * 100}
                  max={g.high * 100}
                  onChange={(v) => patch({ geometry: { ...g, low: v / 100 } }, true)}
                />
                <Slider
                  label="最高明度"
                  value={g.high * 100}
                  min={g.low * 100}
                  onChange={(v) => patch({ geometry: { ...g, high: v / 100 } }, true)}
                />
              </>
            )}
            {g.kind === 'color' && (
              <>
                <div className="raw-line">
                  选取颜色
                  <input
                    type="color"
                    aria-label="选取颜色"
                    value={g.color}
                    onChange={(e) => patch({ geometry: { ...g, color: e.target.value } }, true)}
                  />
                </div>
                <Slider
                  label="颜色容差"
                  value={g.tolerance * 100}
                  onChange={(v) => patch({ geometry: { ...g, tolerance: v / 100 } }, true)}
                />
                <small>此蒙版仅保存在 Poster 原片归档中。</small>
              </>
            )}
            {(
              [
                'density',
                'feather',
                'exposure',
                'temperature',
                'tint',
                'contrast',
                'highlights',
                'shadows',
                'saturation',
              ] as const
            ).map((k) =>
              k === 'feather' && ['linear'].includes(g.kind) ? null : (
                <Slider
                  key={k}
                  label={k === 'density' ? '蒙版强度' : k === 'feather' ? '羽化' : '局部' + labels[k]}
                  value={m[k]}
                  step={k === 'exposure' ? 0.05 : 1}
                  min={k === 'density' || k === 'feather' ? 0 : k === 'exposure' ? -4 : -100}
                  max={k === 'exposure' ? 4 : 100}
                  onChange={(v) => {
                    if (state.overlay && k !== 'feather' && k !== 'density')
                      set({ ...state, overlay: false });
                    patch({ [k]: v }, true);
                  }}
                />
              ),
            )}
            <div className="raw-line">
              <button
                onClick={() => {
                  edit({ ...a, masks: a.masks.filter((_, j) => i !== j) });
                  set(inactive);
                }}
              >
                删除蒙版
              </button>
              <button onClick={() => set(inactive)}>完成调整</button>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
export function RawStage({
  a,
  state,
  edit,
  result,
  viewport,
  children,
  fail,
}: Editing & {
  result: DisplayResult;
  viewport: ReturnType<typeof useRawViewport>;
  children: ReactNode;
  fail: (s: string) => void;
}) {
  const { frame, width: w, height: h } = viewport;
  const [points, draw] = useState<Point[]>([]);
  const [split, slide] = useState(50);
  const g = a.masks[state.index]?.enabled ? a.masks[state.index].geometry : undefined;
  const drawing = g && ['linear', 'radial', 'brush', 'subject', 'sky'].includes(g.kind);
  const point = (e: PointerEvent): Point => {
    const b = frame.current!.getBoundingClientRect();
    const clamp = (x: number) => Math.min(1, Math.max(0, x));
    return sourcePoint(clamp((e.clientX - b.left) / b.width), clamp((e.clientY - b.top) / b.height), a).map(
      (v) => clamp(Math.round(v * 100000) / 100000),
    ) as Point;
  };
  function done(e: PointerEvent) {
    if (!points.length || !g) return;
    const p = points[0],
      q = point(e);
    draw([]);
    const rx = Math.abs(p[0] - q[0]),
      ry = Math.abs(p[1] - q[1]);
    let next: Geometry = g;
    if (g.kind === 'radial')
      next = {
        ...g,
        center: p,
        ...(rx + ry > 0.002 ? { rx: Math.max(0.001, rx), ry: Math.max(0.001, ry) } : {}),
      };
    if (g.kind === 'linear' && rx + ry > 0.002) next = { ...g, from: p, to: q };
    if ('strokes' in g) {
      if (
        g.strokes.length >= 64 ||
        a.masks.reduce(
          (n, m) =>
            n + ('strokes' in m.geometry ? m.geometry.strokes.reduce((n, s) => n + s.points.length, 0) : 0),
          0,
        ) +
          points.length +
          1 >
          4096
      ) {
        fail('笔触过多，请清理蒙版或缩短笔触');
        return;
      }
      next = {
        ...g,
        strokes: [...g.strokes, { erase: state.erase, radius: g.size, points: [...points, q] }],
      };
    }
    edit(replaceMask(a, state.index, { geometry: next }));
  }
  const path = points.map((p) => viewPoint(p, a)).map(([x, y]) => [x * w, y * h]);
  const from = path[0],
    to = path.at(-1);
  return (
    <div
      ref={frame}
      className="raw-frame"
      style={{ width: w, height: h, ['--right' as string]: 100 - split + '%' }}
    >
      {children}
      {drawing && (
        <svg
          className="raw-draw"
          onDoubleClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            draw([point(e)]);
          }}
          onPointerMove={(e) => {
            if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
            const p = point(e);
            draw((prev) => (prev.length < 511 ? [...prev, p] : [...prev.filter((_, i) => i % 2 === 0), p]));
          }}
          onPointerCancel={() => draw([])}
          onPointerUp={done}
        >
          {from &&
            to &&
            (g.kind === 'radial' ? (
              <ellipse
                vectorEffect="non-scaling-stroke"
                cx={from[0]}
                cy={from[1]}
                rx={Math.abs(from[0] - to[0])}
                ry={Math.abs(from[1] - to[1])}
              />
            ) : (
              <polyline
                vectorEffect={'strokes' in g ? undefined : 'non-scaling-stroke'}
                strokeWidth={
                  'strokes' in g
                    ? Math.max(
                        1,
                        (2 * g.size * Math.max(result.originalWidth, result.originalHeight) * w) /
                          (a.turns % 2
                            ? a.crop[3] * result.originalHeight
                            : a.crop[2] * result.originalWidth),
                      )
                    : 2
                }
                points={path.map((p) => p.join(',')).join(' ')}
              />
            ))}
        </svg>
      )}
      {result.before && (
        <>
          <i className="raw-divider" style={{ left: split + '%' }} />
          <input
            className="raw-wipe"
            data-viewport-surface=""
            aria-label="前后对比位置"
            type="range"
            value={split}
            onChange={(e) => slide(+e.target.value)}
            onDoubleClick={(e) => e.stopPropagation()}
          />
        </>
      )}
    </div>
  );
}
