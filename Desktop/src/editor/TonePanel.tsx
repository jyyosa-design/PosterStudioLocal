import { pinMatchStep } from '../canvas/match';
import { edgeField } from '../canvas/edge';
import { useState, useLayoutEffect, useEffect, useRef, useMemo } from 'react';
import { Eye, EyeOff, ChevronUp, ChevronDown, Trash2, RotateCcw } from 'lucide-react';
import { type Adjustment, type ToneMask, type DesignElement } from '@poster/design-schema';
import { useEditor } from '../stores/editorStore';
import { curveTable, drawStrokes, maskWeight } from '../canvas/tone';
import { sampleLayer, analyze } from '../canvas/analysis';
import { Slider } from './AppearanceControls';
import './tone.css';

type Kind = Adjustment['kind'];
const names = {
  curves: '曲线',
  levels: '色阶',
  balance: '色彩平衡',
  exposure: '曝光',
  hsl: 'HSL',
  gradient: '渐变映射',
};
const channels = { rgb: 'RGB', red: '红', green: '绿', blue: '蓝' };
const colors = ['#ed6559', '#55ba86', '#6298ef', '#afb5bf'];
const make = (kind: Kind, id = crypto.randomUUID() as string): Adjustment => {
  const base = { id, name: names[kind] };
  switch (kind) {
    case 'curves':
      return {
        ...base,
        kind,
        channel: 'rgb',
        points: [
          [0, 0],
          [128, 128],
          [255, 255],
        ],
      };
    case 'levels':
      return { ...base, kind, channel: 'rgb', input: [0, 255], gamma: 1, output: [0, 255] };
    case 'balance':
      return {
        ...base,
        kind,
        shadows: [0, 0, 0],
        midtones: [0, 0, 0],
        highlights: [0, 0, 0],
        preserveLight: true,
      };
    case 'exposure':
      return { ...base, kind, stops: 0 };
    case 'hsl':
      return { ...base, kind, hue: 0, saturation: 0, lightness: 0 };
    case 'gradient':
      return { ...base, kind, dark: '#11223a', light: '#ffe8bc', opacity: 0.35 };
  }
};
type Edit = (a: Adjustment) => void;
function Histogram({ image }: { image?: HTMLCanvasElement }) {
  const stats = useMemo(() => image && analyze(image), [image]);
  if (!stats) return <small>读取像素…</small>;
  const { hist, mean, percentiles } = stats;
  const max = Math.sqrt(Math.max(1, ...hist.flat()));
  return (
    <>
      <svg
        className="tone-hist"
        viewBox="0 0 256 50"
        preserveAspectRatio="none"
        role="img"
        aria-label="RGB 直方图"
      >
        {hist.map((v, i) => (
          <path
            key={i}
            fill={colors[i]}
            opacity={0.58}
            d={
              'M0 50 ' +
              v.map((n, x) => 'L' + x + ' ' + (49 - (48 * Math.sqrt(n)) / max)).join(' ') +
              ' L256 50Z'
            }
          />
        ))}
      </svg>
      <div className="tone-read">
        <span>平均亮度 {mean[3] ?? '—'}</span>
        <span>P5 / 50 / 95　{percentiles.join(' · ')}</span>
      </div>
    </>
  );
}
function point(e: React.PointerEvent) {
  const box = e.currentTarget.getBoundingClientRect(),
    clamp = (n: number) => Math.min(1, Math.max(0, n));
  return [clamp((e.clientX - box.left) / box.width), clamp((e.clientY - box.top) / box.height)] as [
    number,
    number,
  ];
}
export function Curve({ a, edit, preview=false }: { preview?: boolean; a: Extract<Adjustment, { kind: 'curves' }>; edit: Edit }) {
  const [active, set] = useState(1);
  const drag = useRef<number | undefined>(undefined);
  const p = a.points,
    i = Math.min(active, p.length - 1);
  const move = (index: number, x: number, y: number) => {
    const points = p.slice();
    points[index] = [
      index === 0
        ? 0
        : index === p.length - 1
          ? 255
          : Math.max(p[index - 1][0] + 1, Math.min(x, p[index + 1][0] - 1)),
      y,
    ];
    edit({ ...a, points });
  };
  function coords(e: React.PointerEvent) {
    const [x, y] = point(e);
    return [Math.round(x * 255), Math.round((1 - y) * 255)] as [number, number];
  }
  return (
    <>
      <svg
        className="tone-curve"
        viewBox="0 0 255 255"
        preserveAspectRatio="none"
        aria-label="曲线控制点"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          if(!preview) useEditor.setState({ sliderRevision: useEditor.getState().revision });
          const [x, y] = coords(e);
          let j = p.findIndex(([u, v]) => Math.abs(x - u) < 8 && Math.abs(y - v) < 12);
          if (j < 0) j = p.findIndex(([u]) => Math.abs(x - u) < 2);
          if (j < 0 && p.length < 16) {
            j = p.findIndex(([u]) => u > x);
            const points = p.slice();
            points.splice(j, 0, [x, y]);
            edit({ ...a, points });
          }
          if (j >= 0) {
            drag.current = j;
            set(j);
          }
        }}
        onLostPointerCapture={() => {
          drag.current = undefined;
        }}
        onPointerMove={(e) => {
          if (drag.current !== undefined && e.currentTarget.hasPointerCapture(e.pointerId))
            move(drag.current, ...coords(e));
        }}
      >
        {[64, 128, 192].map((n) => (
          <path key={n} d={`M0 ${n}H255 M${n} 0V255`} stroke="#ffffff20" />
        ))}
        <path d="M0 255L255 0" stroke="#999" strokeDasharray="4 6" />
        <polyline
          fill="none"
          stroke={a.channel === 'rgb' ? '#fff' : colors[Object.keys(channels).indexOf(a.channel) - 1]}
          strokeWidth={2.5}
          points={Array.from(curveTable(p), (v, x) => x + ',' + (255 - v)).join(' ')}
        />
        {p.map(([x, y], j) => (
          <ellipse key={j} cx={x} cy={255 - y} rx={4} ry={6} fill={j === i ? '#ff7141' : 'white'} />
        ))}
      </svg>
      <div className="tone-read">
        点击加点，拖动调节{' '}
        <button
          disabled={!i || i === p.length - 1}
          onClick={() => {
            edit({ ...a, points: p.filter((_, j) => i !== j) });
            set(i - 1);
          }}
        >
          删除点
        </button>
      </div>
      {i > 0 && i < p.length - 1 && (
        <Slider
          label="输入"
          value={p[i][0]}
          min={p[i - 1][0] + 1}
          max={p[i + 1][0] - 1}
          onChange={(x) => move(i, x, p[i][1])}
        />
      )}
      <Slider label="输出" value={p[i][1]} max={255} onChange={(y) => move(i, p[i][0], y)} />
    </>
  );
}
function Parameters({ a, edit }: { a: Adjustment; edit: Edit }) {
  const [zone, setZone] = useState<'shadows' | 'midtones' | 'highlights'>('midtones');
  return (
    <>
      {(a.kind === 'curves' || a.kind === 'levels') && (
        <div className="fx-actions">
          {(Object.keys(channels) as (keyof typeof channels)[]).map((k) => (
            <button key={k} aria-pressed={a.channel === k} onClick={() => edit({ ...a, channel: k })}>
              {channels[k]}
            </button>
          ))}
        </div>
      )}
      {a.kind === 'curves' && <Curve a={a} edit={edit} />}
      {a.kind === 'levels' && (
        <>
          {(['input', 'output'] as const).map((k) => (
            <div key={k}>
              <Slider
                label={k === 'input' ? '黑场' : '输出黑'}
                max={a[k][1] - 1}
                value={a[k][0]}
                onChange={(x) => edit({ ...a, [k]: [x, a[k][1]] })}
              />
              {k === 'input' && (
                <Slider
                  label="伽马"
                  min={0.1}
                  max={10}
                  step={0.01}
                  value={a.gamma}
                  onChange={(x) => edit({ ...a, gamma: x })}
                />
              )}
              <Slider
                label={k === 'input' ? '白场' : '输出白'}
                min={a[k][0] + 1}
                max={255}
                value={a[k][1]}
                onChange={(x) => edit({ ...a, [k]: [a[k][0], x] })}
              />
            </div>
          ))}
        </>
      )}
      {a.kind === 'balance' && (
        <>
          <div className="fx-actions">
            {(['shadows', 'midtones', 'highlights'] as const).map((k, i) => (
              <button key={k} aria-pressed={zone === k} onClick={() => setZone(k)}>
                {['阴影', '中间调', '高光'][i]}
              </button>
            ))}
          </div>
          {['青 / 红', '洋红 / 绿', '黄 / 蓝'].map((label, i) => (
            <Slider
              label={label}
              key={i}
              min={-100}
              value={a[zone][i]}
              onChange={(v) => {
                const next = [...a[zone]];
                next[i] = v;
                edit({ ...a, [zone]: next });
              }}
            />
          ))}
          <label className="checkbox">
            <input
              type="checkbox"
              checked={a.preserveLight}
              onChange={(e) => edit({ ...a, preserveLight: e.target.checked })}
            />
            保持明度
          </label>
        </>
      )}
      {a.kind === 'hsl' &&
        (['hue', 'saturation', 'lightness'] as const).map((k, i) => (
          <Slider
            key={k}
            label={['色相偏移', '饱和度偏移', '明度偏移'][i]}
            min={i ? -100 : -180}
            max={i ? 100 : 180}
            value={a[k]}
            onChange={(v) => edit({ ...a, [k]: v })}
          />
        ))}
      {a.kind === 'exposure' && (
        <Slider
          label="曝光 EV"
          min={-5}
          max={5}
          step={0.01}
          value={a.stops}
          onChange={(v) => edit({ ...a, stops: v })}
        />
      )}
      {a.kind === 'gradient' && (
        <div className="fx-actions">
          <input
            aria-label="暗部颜色"
            type="color"
            value={a.dark}
            onChange={(e) => edit({ ...a, dark: e.target.value })}
          />
          <div
            style={{ height: 20, background: 'linear-gradient(to right,' + a.dark + ',' + a.light + ')' }}
          />
          <input
            aria-label="亮部颜色"
            type="color"
            value={a.light}
            onChange={(e) => edit({ ...a, light: e.target.value })}
          />
        </div>
      )}
    </>
  );
}
type Stroke = NonNullable<ToneMask['strokes']>[number];
function Mask({ a, edit, image }: { a: Adjustment; edit: Edit; image?: HTMLCanvasElement }) {
  const m = a.mask ?? {},
    set = (patch: Partial<ToneMask>) => edit({ ...a, mask: { ...m, ...patch } });
  const [tool, choose] = useState<'move' | 'add' | 'erase' | 'sample'>('move');
  const [size, setSize] = useState(15);
  const [solo, setSolo] = useState(false);
  const [stroke, paint] = useState<Stroke>();
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!image || !canvas.current) return;
    const c = canvas.current,
      w = (c.width = image.width),
      h = (c.height = image.height);
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    const strokes = stroke ? [...(m.strokes ?? []), stroke] : m.strokes;
    if (strokes?.length) drawStrokes(ctx, { ...m, strokes }, w, h);
    const brush = strokes?.length ? ctx.getImageData(0, 0, w, h).data : undefined;
    const mask = maskWeight(m, m.edge ? edgeField(image, 0, 0, w, h) : undefined);
    const frame = image.getContext('2d')!.getImageData(0, 0, w, h),
      p = frame.data;
    for (let i = 0; i < p.length; i += 4) {
      const v = mask(
        (((i / 4) % w) + 0.5) / w,
        (Math.floor(i / 4 / w) + 0.5) / h,
        p[i] * 0.2126 + p[i + 1] * 0.7152 + p[i + 2] * 0.0722,
        p[i],
        p[i + 1],
        p[i + 2],
        brush ? brush[i + 3] / 255 : 1,
      );
      if (solo) p[i] = p[i + 1] = p[i + 2] = v * 255;
      else if (m.edge || m.region || m.color || m.luminance || strokes?.length) {
        p[i] += (255 - p[i]) * 0.42 * v;
        p[i + 1] *= 1 - 0.32 * v;
        p[i + 2] *= 1 - 0.23 * v;
      }
    }
    ctx.putImageData(frame, 0, 0);
  }, [m, image, stroke, solo]);
  const region = m.region;
  const xy = region?.center ?? [0.5, 0.5],
    radius = region?.radius ?? [0.3, 0.3];
  const range = m.luminance;
  return (
    <details className="tone-mask">
      <summary>局部蒙版 {a.mask ? ' · 已设置' : ''}</summary>
      <div className="fx-actions">
        <button
          aria-pressed={!!region}
          onClick={() => set({ region: region ? undefined : { center: xy, radius } })}
        >
          径向
        </button>
        <button aria-pressed={!!range} onClick={() => set({ luminance: range ? undefined : [0, 128] })}>
          明度
        </button>
        <button
          aria-pressed={!!m.color}
          onClick={() => set({ color: m.color ? undefined : { target: '#ffdf33', tolerance: 0.25 } })}
        >
          颜色
        </button>
        <button aria-pressed={solo} onClick={() => setSolo(!solo)}>
          黑白
        </button>
      </div>
      <canvas
        ref={canvas}
        aria-label="调整蒙版预览"
        className="tone-target"
        onPointerDown={(e) => {
          if (!image) return;
          const v = point(e);
          if (tool === 'sample') {
            const p = image
              .getContext('2d')!
              .getImageData(
                Math.min(image.width - 1, Math.floor(v[0] * image.width)),
                Math.min(image.height - 1, Math.floor(v[1] * image.height)),
                1,
                1,
              ).data;
            if (p[3])
              set({
                color: {
                  target: '#' + [...p.slice(0, 3)].map((n) => n.toString(16).padStart(2, '0')).join(''),
                  tolerance: m.color?.tolerance ?? 0.25,
                },
              });
            return;
          }
          if (tool === 'move') {
            set({ region: { center: v, radius } });
            return;
          }
          if ((m.strokes?.length ?? 0) >= 80) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          paint({ size: size / 100, erase: tool === 'erase', points: [v] });
        }}
        onPointerMove={(e) => {
          if (stroke && stroke.points.length < 512 && e.currentTarget.hasPointerCapture(e.pointerId))
            paint({ ...stroke, points: [...stroke.points, point(e)] });
        }}
        onPointerUp={() => {
          if (stroke) {
            set({ strokes: [...(m.strokes ?? []), stroke] });
            paint(undefined);
          }
        }}
        onPointerCancel={() => paint(undefined)}
      />
      <p className="hint">
        {solo ? '白色生效，黑色保护' : '红色标记生效区'} ·{' '}
        {tool === 'move' ? '点击设置径向中心' : tool === 'sample' ? '点击取色' : '在上图涂抹，松开应用'}
      </p>
      <div className="fx-actions">
        {(['move', 'add', 'erase', 'sample'] as const).map((key, i) => (
          <button key={key} aria-pressed={tool === key} onClick={() => choose(key)}>
            {['定位', '画笔', '擦除', '取色'][i]}
          </button>
        ))}
      </div>
      {(tool === 'add' || tool === 'erase') && (
        <>
          <Slider label="画笔大小" min={1} value={size} onChange={setSize} />
          <button disabled={!m.strokes?.length} onClick={() => set({ strokes: undefined })}>
            清除笔迹 {m.strokes?.length ?? 0}/80
          </button>
        </>
      )}
      {region &&
        [0, 1].map((k) => (
          <Slider
            key={k}
            label={k ? '纵向半径' : '横向半径'}
            min={1}
            value={radius[k] * 100}
            onChange={(v) =>
              set({ region: { center: xy, radius: k ? [radius[0], v / 100] : [v / 100, radius[1]] } })
            }
          />
        ))}
      {range && (
        <>
          <Slider
            label="明度下限"
            max={range[1] - 1}
            value={range[0]}
            onChange={(v) => set({ luminance: [v, range[1]] })}
          />
          <Slider
            label="明度上限"
            min={range[0] + 1}
            max={255}
            value={range[1]}
            onChange={(v) => set({ luminance: [range[0], v] })}
          />
        </>
      )}
      {m.color && (
        <>
          <input
            aria-label="蒙版目标色"
            type="color"
            value={m.color.target}
            onChange={(e) => set({ color: { ...m.color!, target: e.target.value } })}
          />
          <Slider
            label="颜色容差"
            min={1}
            value={m.color.tolerance * 100}
            onChange={(v) => set({ color: { ...m.color!, tolerance: v / 100 } })}
          />
        </>
      )}
      <label className="checkbox">
        <input
          type="checkbox"
          checked={!!m.edge}
          onChange={(e) => set({ edge: e.target.checked ? 0.045 : undefined })}
        />
        沿主体透明边缘
      </label>
      {m.edge && (
        <Slider
          label="边缘宽度"
          unit="%"
          min={0.5}
          max={12}
          step={0.1}
          value={m.edge * 100}
          onChange={(v) => set({ edge: v / 100 })}
        />
      )}
      {(region || range || m.color) && (
        <Slider
          label="边缘羽化"
          unit="%"
          value={(m.feather ?? 0.25) * 100}
          onChange={(v) => set({ feather: v / 100 })}
        />
      )}
      <Slider
        label="蒙版浓度"
        unit="%"
        value={(m.density ?? 1) * 100}
        onChange={(v) => set({ density: v / 100 })}
      />
      <div className="fx-actions">
        <button aria-pressed={!!m.invert} onClick={() => set({ invert: !m.invert })}>
          反相
        </button>
        <button onClick={() => edit({ ...a, mask: undefined })}>清除蒙版</button>
      </div>
    </details>
  );
}
export function TonePanel({ layer, focus }: { layer: DesignElement; focus?: { id?: string } }) {
  const patch = useEditor((s) => s.patch);
  const list = layer.adjustments ?? [];
  const [id, select] = useState('');
  useLayoutEffect(() => {
    select(focus?.id ?? '');
  }, [focus]);
  const [image, show] = useState<HTMLCanvasElement>();
  const [before, input] = useState<HTMLCanvasElement>();
  const [error, warn] = useState('');
  const i = Math.max(
      0,
      list.findIndex((a) => a.id === id) === -1 ? list.length - 1 : list.findIndex((a) => a.id === id),
    ),
    a = list[i];
  function update(all: Adjustment[]) {
    patch(layer.id, { adjustments: all.length ? all : undefined });
  }
  function edit(next: Adjustment) {
    const tuned=pinMatchStep(next);
    if(tuned.id!==next.id)select(tuned.id);
    update(list.map((item, j) => (i === j ? tuned : item)));
  }
  function swap(j: number, k: number) {
    const next = list.slice();
    [next[j], next[k]] = [next[k], next[j]];
    update(next);
    select(list[j].id);
  }
  const signature = JSON.stringify(layer);
  useEffect(() => {
    let live = true;
    const timer = setTimeout(async () => {
      try {
        const after = await sampleLayer(layer);
        if (!live) return;
        show(after);
        warn('');
        if (a) {
          const prev = await sampleLayer({ ...layer, adjustments: list.slice(0, i) });
          if (live) input(prev);
        }
      } catch {
        if (live) warn('暂时无法读取图层像素');
      }
    }, 160);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [signature, i]);
  return (
    <section className="panel-section tone">
      <div className="fx-heading">
        <strong>调整图层</strong>
        <small>
          {layer.type === 'group' ? '作用于整个组' : '仅此图片'} · {list.length}/16
        </small>
      </div>
      {error || <Histogram image={image} />}
      <div className="tone-add">
        {(Object.keys(names) as Kind[]).map((k) => (
          <button
            key={k}
            disabled={list.length >= 16}
            onClick={() => {
              const item = make(k);
              select(item.id);
              update([...list, item]);
            }}
          >
            {names[k]}
          </button>
        ))}
      </div>
      {list.map((item, j) => (
        <div key={item.id} className="tone-item" data-active={i === j}>
          <button
            title={item.enabled === false ? '启用调整' : '停用调整'}
            onClick={() => update(list.map((v, k) => (k === j ? pinMatchStep({ ...v, enabled: v.enabled === false }) : v)))}
          >
            {item.enabled === false ? <EyeOff /> : <Eye />}
          </button>
          <button aria-pressed={j === i} onClick={() => select(item.id)}>
            {item.name}
            {item.mask ? ' ◩' : ''}
          </button>
          <button title="前移" disabled={j === 0} onClick={() => swap(j, j - 1)}>
            <ChevronUp />
          </button>
          <button title="后移" disabled={j === list.length - 1} onClick={() => swap(j, j + 1)}>
            <ChevronDown />
          </button>
          <button title="移除调整" onClick={() => update(list.filter((_, k) => k !== j))}>
            <Trash2 />
          </button>
        </div>
      ))}
      {a && (
        <div key={a.id.replace(/^ps-(match|tuned)-/,'slot-')} className="tone-fields">
          {a.id.startsWith('ps-tuned-')&&<small>手动精调已保留。移除此项后可重新自动匹配。</small>}
          <div className="fx-heading">
            <span>
              {names[a.kind]}
              {a.enabled === false ? ' · 已停用' : ''}
            </span>
            <button
              title="重置参数"
              onClick={() => edit({ ...make(a.kind, a.id), name: a.name, mask: a.mask, enabled: a.enabled })}
            >
              <RotateCcw size={13} />
              重置参数
            </button>
          </div>
          <Slider
            label="调整强度"
            value={(a.opacity ?? 1) * 100}
            unit="%"
            onChange={(v) => edit({ ...a, opacity: v / 100 })}
          />
          <Parameters a={a} edit={edit} />
          <Mask a={a} edit={edit} image={before} />
        </div>
      )}
    </section>
  );
}
