import { useParams } from 'react-router-dom';
import { api, message } from '../services/api';
import { useEffect, useRef, useState } from 'react';
import {
  BookmarkPlus,
  ChevronRight,
  ClipboardPaste,
  Copy,
  Eye,
  EyeOff,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import {
  builtInEffectPresets,
  effectKeys,
  effectLabels,
  MAX_EFFECT_PRESETS,
  mergeEffects,
  type DesignElement,
  type EffectKey,
  type EffectPreset,
  type EffectsPatch,
  type LayerEffects,
} from '@poster/design-schema';
import { useEditor } from '../stores/editorStore';
import { drawEffectSample } from '../canvas/layerEffects';
import { Color } from './Controls';
import { GradientEditor, Slider } from './AppearanceControls';

function Sample({ preset, active, apply }: { preset: EffectPreset; active: boolean; apply: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const signature = JSON.stringify(preset.effects);
  useEffect(() => {
    if (ref.current) drawEffectSample(ref.current, preset.effects);
  }, [signature]);
  return (
    <button aria-pressed={active} onClick={apply} title={preset.name}>
      <canvas width={150} height={92} ref={ref} aria-hidden="true" />
      <span>{preset.name}</span>
    </button>
  );
}

function Parameters({
  name,
  fx,
  change,
}: {
  name: EffectKey;
  fx: LayerEffects;
  change: (p: EffectsPatch) => void;
}) {
  const params = fx[name];
  if (!params) return null;
  const update = (patch: Record<string, unknown>) => change({ [name]: patch });
  return (
    <div className="effect-params">
      {'color' in params && (
        <Color label="颜色" value={params.color} onChange={(color) => update({ color })} />
      )}
      {'stops' in params && (
        <GradientEditor gradient={params} change={(gradientOverlay) => change({ gradientOverlay })} />
      )}
      {'opacity' in params && (
        <Slider
          label="强度"
          value={params.opacity * 100}
          unit="%"
          onChange={(v) => update({ opacity: v / 100 })}
        />
      )}
      {'size' in params && (
        <Slider label="大小" value={params.size} max={120} unit="px" onChange={(size) => update({ size })} />
      )}
      {'depth' in params && (
        <Slider
          label="厚度"
          value={params.depth}
          max={120}
          unit="px"
          onChange={(depth) => update({ depth })}
        />
      )}
      {'blur' in params && (
        <Slider label="模糊" value={params.blur} max={120} unit="px" onChange={(blur) => update({ blur })} />
      )}
      {'distance' in params && (
        <Slider
          label="距离"
          value={params.distance}
          max={250}
          unit="px"
          onChange={(distance) => update({ distance })}
        />
      )}
      {'angle' in params && !('stops' in params) && (
        <Slider
          label={name === 'bevel' ? '光照角度' : '角度'}
          value={params.angle}
          min={-360}
          max={360}
          unit="°"
          onChange={(angle) => update({ angle })}
        />
      )}
      {'strength' in params && (
        <>
          <Slider
            label="强度"
            value={params.strength * 100}
            unit="%"
            onChange={(v) => update({ strength: v / 100 })}
          />
          <Color label="高光" value={params.highlight} onChange={(highlight) => update({ highlight })} />
          <Color label="暗部" value={params.shade} onChange={(shade) => update({ shade })} />
        </>
      )}
    </div>
  );
}

type PresetProject = { id: string; name: string; presets: EffectPreset[] };
function ProjectStyles({ apply }: { apply: (fx: LayerEffects) => void }) {
  const { id } = useParams();
  const [projects, setProjects] = useState<PresetProject[]>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function load() {
    setBusy(true);
    setError('');
    try {
      setProjects((await api<PresetProject[]>('/projects/effect-presets')).filter((p) => p.id !== id));
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="other-styles">
      {!projects ? (
        <button className="quiet" disabled={busy} onClick={load}>
          {busy ? '正在读取…' : '从其他项目套用样式'}
        </button>
      ) : projects.length ? (
        <select
          aria-label="其他项目样式"
          value=""
          onChange={(e) => {
            const [i, j] = e.target.value.split('/').map(Number);
            if (projects[i]?.presets[j]) apply(projects[i].presets[j].effects);
          }}
        >
          <option value="">从其他项目套用样式…</option>
          {projects.map((p, i) => (
            <optgroup key={p.id} label={p.name}>
              {p.presets.map((style, j) => (
                <option value={i + '/' + j} key={style.id}>
                  {style.name}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      ) : (
        <span>其他项目中还没有已保存的样式。</span>
      )}
      {error && <span role="alert">{error}</span>}
    </div>
  );
}

export function EffectsPanel({ layer }: { layer: DesignElement }) {
  const { present, patch, update, styleClipboard } = useEditor();
  const fx = layer.layerEffects;
  const count = effectKeys.filter((k) => fx?.[k]?.enabled).length;
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState('');
  const [expanded, setExpanded] = useState<EffectKey | null>(null);
  const presets = present.effectPresets ?? [];
  const signature = JSON.stringify(fx);
  const set = (layerEffects?: LayerEffects) => patch(layer.id, { layerEffects });
  const change = (p: EffectsPatch) => set(mergeEffects(fx, p));
  function toggle(key: EffectKey, enabled: boolean) {
    change({ ...(enabled ? { enabled: true } : {}), [key]: { enabled } });
    if (enabled) setExpanded(key);
    else if (expanded === key) setExpanded(null);
  }
  function save() {
    if (!name.trim() || !fx || presets.length >= MAX_EFFECT_PRESETS) return;
    update((d) =>
      (d.effectPresets ??= []).push({
        id: crypto.randomUUID(),
        name: name.trim(),
        effects: structuredClone(fx),
      }),
    );
    setSaving(false);
    setName('');
  }
  return (
    <>
      <div className="fx-strip">
        <button
          className="quiet"
          disabled={!fx}
          onClick={() => change({ enabled: !fx?.enabled })}
          aria-label={fx?.enabled ? '隐藏全部样式' : '显示全部样式'}
        >
          {fx?.enabled ? <Eye size={15} /> : <EyeOff size={15} />} {count} 项效果
        </button>
        <button
          className="icon"
          title="复制图层样式"
          aria-label="复制图层样式"
          disabled={!fx}
          onClick={() => useEditor.setState({ styleClipboard: structuredClone(fx) })}
        >
          <Copy size={15} />
        </button>
        <button
          className="icon"
          title="粘贴图层样式"
          aria-label="粘贴图层样式"
          disabled={!styleClipboard}
          onClick={() => set(styleClipboard)}
        >
          <ClipboardPaste size={15} />
        </button>
        <button
          className="icon"
          title="清除图层样式"
          aria-label="清除图层样式"
          disabled={!fx}
          onClick={() => {
            set();
            setExpanded(null);
            setSaving(false);
          }}
        >
          <RotateCcw size={15} />
        </button>
        <button
          className="quiet"
          title="保存为项目样式"
          disabled={!fx || presets.length >= MAX_EFFECT_PRESETS}
          onClick={() => setSaving(!saving)}
        >
          <BookmarkPlus size={15} />
          存为预设
        </button>
      </div>
      {saving && fx && (
        <form
          className="fx-save"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <input
            autoFocus
            aria-label="样式名称"
            placeholder="项目样式名称"
            maxLength={40}
            value={name}
            onChange={(v) => setName(v.target.value)}
          />
          <button className="primary" type="submit" disabled={!name.trim()}>
            保存样式
          </button>
        </form>
      )}
      <details className="fx-library" open>
        <summary>样式预设</summary>
        <div className="fx-presets">
          {[...presets, ...builtInEffectPresets].map((p) => (
            <div key={p.id}>
              <Sample
                preset={p}
                active={signature === JSON.stringify(p.effects)}
                apply={() => {
                  set(p.effects);
                  setExpanded(null);
                }}
              />
              {presets.includes(p) && (
                <button
                  className="remove-style"
                  title="移除项目样式"
                  aria-label={'移除样式 ' + p.name}
                  onClick={() =>
                    update((d) => {
                      d.effectPresets = d.effectPresets?.filter((other) => other.id !== p.id);
                      if (!d.effectPresets?.length) delete d.effectPresets;
                    })
                  }
                >
                  <Trash2 size={11} />
                </button>
              )}
            </div>
          ))}
        </div>
        <ProjectStyles
          apply={(effects) => {
            set(effects);
            setExpanded(null);
          }}
        />
      </details>
      {fx && !fx.enabled && (
        <button className="fx-off" onClick={() => change({ enabled: true })}>
          样式已隐藏，点击恢复预览
        </button>
      )}
      <div className="effect-list">
        {effectKeys.map((k) => {
          const on = !!fx?.[k]?.enabled,
            open = expanded === k && on;
          const channel = fx?.[k];
          return (
            <div className={'effect-item' + (open ? ' expanded' : '')} key={k}>
              <div className="effect-row">
                <input
                  aria-label={'启用' + effectLabels[k]}
                  type="checkbox"
                  checked={on}
                  onChange={(v) => toggle(k, v.target.checked)}
                />
                <button
                  aria-expanded={open}
                  onClick={() => {
                    if (!on) toggle(k, true);
                    else setExpanded(open ? null : k);
                  }}
                >
                  {effectLabels[k]}
                  {on && channel && 'color' in channel && <i style={{ background: channel.color }} />}
                  <ChevronRight size={14} />
                </button>
              </div>
              {open && fx && <Parameters name={k} fx={fx} change={change} />}
            </div>
          );
        })}
      </div>
    </>
  );
}
