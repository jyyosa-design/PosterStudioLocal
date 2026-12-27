import { useState } from 'react';
import { FlipHorizontal2, FlipVertical2, Plus, RotateCcw, X } from 'lucide-react';
import {
  blendModeSchema,
  clippingBase,
  fadeMaskSchema,
  type BlendMode,
  type DesignElement,
  type ImageEffects,
  type ShapeGradientFill,
} from '@poster/design-schema';
import { Color } from './Controls';
import { useEditor } from '../stores/editorStore';

const blendLabels: Record<BlendMode, string> = {
  normal: '正常',
  multiply: '正片叠底',
  screen: '滤色',
  overlay: '叠加',
  'soft-light': '柔光',
  lighten: '变亮',
  darken: '变暗',
  'color-burn': '颜色加深',
  'color-dodge': '颜色减淡',
  'hard-light': '强光',
  difference: '差值',
  exclusion: '排除',
  hue: '色相',
  saturation: '饱和度',
  color: '颜色',
  luminosity: '明度',
};

type SliderProps = {
  label: string;
  value: number;
  min?: number;
  max?: number;
  unit?: string;
  step?: number;
  onChange: (value: number) => void;
};
export function Slider({ label, value, min = 0, max = 100, unit = '', step = 1, onChange }: SliderProps) {
  const [draft, setDraft] = useState<string>();
  const shown = step === 1 ? Math.round(value) : Number(value.toFixed(2));
  return (
    <div className="fx-slider">
      <span>{label}</span>
      <input
        type="range"
        aria-label={label + '滑块'}
        min={min}
        max={max}
        step={step}
        value={shown}
        onChange={(e) => onChange(+e.target.value)}
      />
      <label>
        <input
          aria-label={label}
          type="number"
          min={min}
          max={max}
          step={step}
          value={draft ?? shown}
          onBlur={() => setDraft(undefined)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
          }}
          onChange={(e) => {
            setDraft(e.target.value);
            const n = e.target.valueAsNumber;
            if (Number.isFinite(n) && n >= min && n <= max) onChange(n);
          }}
        />
        <small>{unit}</small>
      </label>
    </div>
  );
}

export function BlendControls({ layer, disabled = false }: { layer: DesignElement; disabled?: boolean }) {
  const patch = useEditor((s) => s.patch);
  return (
    <fieldset className="layer-blend" disabled={disabled}>
      <select
        aria-label="混合模式"
        value={layer.blendMode ?? 'normal'}
        onChange={(e) => patch(layer.id, { blendMode: e.target.value as BlendMode })}
      >
        {blendModeSchema.options.map((mode) => (
          <option key={mode} value={mode}>
            {blendLabels[mode]}
          </option>
        ))}
      </select>
      <Slider
        label="不透明度"
        value={layer.opacity * 100}
        unit="%"
        onChange={(opacity) => patch(layer.id, { opacity: opacity / 100 })}
      />
    </fieldset>
  );
}

export function GradientEditor({
  gradient: g,
  change,
}: {
  gradient: ShapeGradientFill;
  change: (g: ShapeGradientFill) => void;
}) {
  const stops = g.stops;
  const paint = [...stops]
    .sort((a, b) => a.offset - b.offset)
    .map((s) => s.color + ' ' + 100 * s.offset + '%')
    .join(',');
  function add() {
    const sorted = [...stops].sort((a, b) => a.offset - b.offset);
    let index = 1;
    for (let i = 2; i < sorted.length; i++)
      if (sorted[i].offset - sorted[i - 1].offset > sorted[index].offset - sorted[index - 1].offset)
        index = i;
    sorted.splice(index, 0, {
      color: '#ffffff',
      offset: (sorted[index - 1].offset + sorted[index].offset) / 2,
    });
    change({ ...g, stops: sorted });
  }
  return (
    <div className="gradient-stops">
      <div className="fx-actions">
        <select
          aria-label="渐变类型"
          value={g.type}
          onChange={(e) => change({ ...g, type: e.target.value as ShapeGradientFill['type'] })}
        >
          <option value="linear">线性</option>
          <option value="radial">径向</option>
        </select>
        <button disabled={stops.length >= 8} onClick={add}>
          <Plus size={13} />
          色标
        </button>
        <button
          onClick={() =>
            change({ ...g, stops: stops.map((s) => ({ ...s, offset: 1 - s.offset })).reverse() })
          }
        >
          反向
        </button>
      </div>
      <div className="gradient-strip" style={{ background: 'linear-gradient(to right,' + paint + ')' }} />
      {stops.map((s, i) => (
        <div key={i} className="stop-row">
          <Color
            label={'色标 ' + (i + 1)}
            value={s.color}
            onChange={(color) =>
              change({ ...g, stops: stops.map((v, n) => (n === i ? { ...s, color } : v)) })
            }
          />
          <input
            type="number"
            aria-label={'色标位置 ' + (i + 1)}
            min={0}
            max={100}
            value={+(100 * s.offset).toFixed(2)}
            onChange={(e) => {
              const offset = e.target.valueAsNumber / 100;
              if (offset >= 0 && offset <= 1)
                change({ ...g, stops: stops.map((v, n) => (n === i ? { ...s, offset } : v)) });
            }}
          />
          <span>%</span>
          <button
            className="icon"
            aria-label={'移除色标 ' + (i + 1)}
            disabled={stops.length <= 2}
            onClick={() => change({ ...g, stops: stops.filter((_, n) => i !== n) })}
          >
            <X size={13} />
          </button>
        </div>
      ))}
      {g.type === 'linear' && (
        <Slider
          label="渐变角度"
          value={g.angle ?? 90}
          min={-360}
          max={360}
          unit="°"
          onChange={(angle) => change({ ...g, angle })}
        />
      )}
    </div>
  );
}

function siblings(layers: DesignElement[], id: string): DesignElement[] | undefined {
  if (layers.some((layer) => layer.id === id)) return layers;
  for (const group of layers)
    if (group.children) {
      const found = siblings(group.children, id);
      if (found) return found;
    }
}
export function Adjustments({ layer: e }: { layer: DesignElement }) {
  const update = useEditor((s) => s.patch);
  const patch = (p: Partial<DesignElement>) => update(e.id, p);
  const fx = e.imageEffects ?? {};
  const mask = e.fadeMask;
  const siblingsHere =
    siblings(
      useEditor((s) => s.present.elements),
      e.id,
    ) ?? [];
  const index = siblingsHere.indexOf(e);
  const below = siblingsHere[index - 1];
  const base = clippingBase(siblingsHere, index) ?? clippingBase(siblingsHere, index - 1) ?? below;
  const image = (p: ImageEffects) => patch({ imageEffects: { ...fx, ...p } });
  return (
    <>
      <section className="panel-section">
        <label className="checkbox">
          <input
            type="checkbox"
            disabled={index <= 0 && !e.clipToBelow}
            checked={!!e.clipToBelow}
            onChange={(ev) => patch({ clipToBelow: ev.target.checked || undefined })}
          />
          剪贴蒙版
        </label>
        <p className="hint">
          {base ? '使用下方「' + base.name + '」的轮廓。' : '请将当前图层移到基底图层上方。'}
        </p>
      </section>
      {e.type === 'image' && (
        <>
          <section className="panel-section">
            <div className="fx-actions">
              <button aria-pressed={!!e.flipX} onClick={() => patch({ flipX: !e.flipX })}>
                <FlipHorizontal2 size={14} />
                水平翻转
              </button>
              <button aria-pressed={!!e.flipY} onClick={() => patch({ flipY: !e.flipY })}>
                <FlipVertical2 size={14} />
                垂直翻转
              </button>
            </div>
          </section>
          <section className="panel-section">
            <div className="fx-heading">
              图像调整
              <button
                className="quiet"
                disabled={!e.imageEffects}
                onClick={() => patch({ imageEffects: undefined })}
              >
                <RotateCcw size={13} />
                重置
              </button>
            </div>
            {(
              [
                ['temperature', '色温'],
                ['highlights', '高光'],
                ['shadows', '阴影'],
                ['brightness', '亮度'],
                ['contrast', '对比度'],
                ['saturation', '饱和度'],
              ] as const
            ).map(([key, label]) => (
              <Slider
                key={key}
                label={label}
                min={-100}
                value={(fx[key] ?? 0) * 100}
                unit="%"
                onChange={(v) => image({ [key]: v / 100 })}
              />
            ))}
            <Slider
              label="色相"
              min={-180}
              max={180}
              value={fx.hue ?? 0}
              unit="°"
              onChange={(hue) => image({ hue })}
            />
            <Slider
              label="黑白"
              value={(fx.grayscale ?? 0) * 100}
              unit="%"
              onChange={(v) => image({ grayscale: v / 100 })}
            />
            <Slider
              label="怀旧"
              value={(fx.sepia ?? 0) * 100}
              unit="%"
              onChange={(v) => image({ sepia: v / 100 })}
            />
            <Slider label="模糊" value={fx.blur ?? 0} unit="px" onChange={(blur) => image({ blur })} />
            <Color
              label="着色"
              value={fx.tintColor ?? '#ffaa55'}
              onChange={(tintColor) => image({ tintColor, tintOpacity: fx.tintOpacity ?? 0.25 })}
            />
            <Slider
              label="着色强度"
              unit="%"
              value={(fx.tintOpacity ?? 0) * 100}
              onChange={(v) => image({ tintColor: fx.tintColor ?? '#ffaa55', tintOpacity: v / 100 })}
            />
          </section>
        </>
      )}
      {(e.type === 'rect' || e.type === 'ellipse') && (
        <section className="panel-section">
          <label className="checkbox">
            <input
              type="checkbox"
              checked={!!e.gradientFill}
              onChange={(event) =>
                patch({
                  gradientFill: event.target.checked
                    ? {
                        type: 'linear',
                        angle: 90,
                        stops: [
                          { offset: 0, color: e.fill },
                          { offset: 1, color: '#ff603a' },
                        ],
                      }
                    : undefined,
                })
              }
            />
            渐变填充
          </label>
          {e.gradientFill && (
            <GradientEditor gradient={e.gradientFill} change={(gradientFill) => patch({ gradientFill })} />
          )}
        </section>
      )}
      <section className="panel-section">
        <div className="fx-heading">
          <label>
            <input
              type="checkbox"
              checked={!!mask?.enabled}
              onChange={(ev) =>
                patch({ fadeMask: fadeMaskSchema.parse({ ...mask, enabled: ev.target.checked }) })
              }
            />
            渐变蒙版
          </label>
          <button className="quiet" disabled={!mask} onClick={() => patch({ fadeMask: undefined })}>
            <RotateCcw size={13} />
            重置
          </button>
        </div>
        {mask?.enabled ? (
          <>
            <div className="fx-actions">
              <select
                aria-label="蒙版类型"
                value={mask.type}
                onChange={(v) =>
                  patch({ fadeMask: { ...mask, type: v.target.value as 'linear' | 'radial' } })
                }
              >
                <option value="linear">线性</option>
                <option value="radial">径向</option>
              </select>
              <button
                aria-pressed={mask.invert}
                onClick={() => patch({ fadeMask: { ...mask, invert: !mask.invert } })}
              >
                反相
              </button>
            </div>
            <Slider
              label="渐隐起点"
              unit="%"
              value={mask.start * 100}
              max={Math.ceil(mask.end * 100) - 1}
              onChange={(v) => {
                if (v / 100 < mask.end) patch({ fadeMask: { ...mask, start: v / 100 } });
              }}
            />
            <Slider
              label="渐隐终点"
              unit="%"
              value={mask.end * 100}
              min={Math.floor(mask.start * 100) + 1}
              onChange={(v) => {
                if (v / 100 > mask.start) patch({ fadeMask: { ...mask, end: v / 100 } });
              }}
            />
            {mask.type === 'linear' && (
              <Slider
                label="蒙版角度"
                unit="°"
                min={-360}
                max={360}
                value={mask.angle}
                onChange={(angle) => patch({ fadeMask: { ...mask, angle } })}
              />
            )}
          </>
        ) : (
          <p className="hint">让图层边缘逐渐透明，保留原始内容。</p>
        )}
      </section>
    </>
  );
}
