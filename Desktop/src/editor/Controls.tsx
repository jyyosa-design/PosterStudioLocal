import { GeometryFields, useFavorites } from './GeometryFields';
import { LayerOrder } from './LayerOrder';
import {resizePage} from './imagePlacement';
import {containedImage} from '@poster/design-schema';
import { MaskTools } from '../advanced/MaskTools';
import { TextFitHint } from './TextFitHint';
import { ReplaceImage } from './ReplaceImage';
export { ReplaceImage };
import { AssetImage } from '../components/AssetImage';
import { useState } from 'react';
import {
  Copy,
  Trash2,
  AlignLeft,
  AlignCenter,
  AlignRight,
  AlignStartVertical,
  AlignCenterVertical,
  AlignEndVertical,
  Ungroup,
} from 'lucide-react';
import { applyDesignOperations, type DesignElement } from '@poster/design-schema';
import { useEditor, type GroupAction } from '../stores/editorStore';
import { Field } from '../components/ui';
import { ImageClipControl } from './ImageClipControl';
import { TextProperties } from './TextProperties';
import { GroupProperties, MultiSelectionProperties } from './GroupProperties';
import { Num } from './Num';
export { Num };
export function Color({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <Field label={label}>
      <div className="color-control">
        <input
          aria-label={`${label}颜色`}
          type="color"
          value={/^#[0-9a-f]{6}/i.test(value) ? value.slice(0, 7) : '#000000'}
          onChange={(e) => onChange(e.target.value)}
        />
        <input
          aria-label={label}
          value={draft ?? value}
          onBlur={() => {
            const v = draft?.trim();
            if (v && /^#?[0-9a-f]{3,4}$/i.test(v))
              onChange(
                '#' +
                  v
                    .replace('#', '')
                    .split('')
                    .map((c) => c + c)
                    .join(''),
              );
            setDraft(null);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur();
          }}
          onChange={(event) => {
            const v = event.currentTarget.value;
            setDraft(v);
            if (/^#?(?:[0-9a-f]{6}|[0-9a-f]{8})$/i.test(v)) onChange('#' + v.replace('#', ''));
            else if (v === 'transparent') onChange(v);
          }}
        />
      </div>
    </Field>
  );
}
function ResizeArtwork() {
  const { present, commit } = useEditor();
  const [format, setFormat] = useState('1080x1350');
  const [notice, setNotice] = useState('');
  const [width, height] = format.split('x').map(Number);
  function resize() {
    try {
      const result = applyDesignOperations(
        present,
        [{ type: 'resize_canvas', width, height, layout: 'fit' }],
        { newId: () => crypto.randomUUID() },
      );
      commit(result.design);
      setNotice(result.warnings.join('。'));
    } catch {
      setNotice('超出图层尺寸或位置限制，请选择接近原图比例的画幅。');
    }
  }
  return (
    <div className="canvas-preset-resize">
      <Field label="预设海报尺寸">
        <select
          aria-label="预设海报尺寸"
          value={format}
          onChange={(ev) => {
            setFormat(ev.target.value);
            setNotice('');
          }}
        >
          <option value="1080x1350">4∶5 竖版海报（1080 × 1350）</option>
          <option value="1080x1440">3∶4 社交竖版（1080 × 1440）</option>
          <option value="1080x1920">9∶16 全屏竖版（1080 × 1920）</option>
          <option value="1080x1080">1∶1 方形海报（1080 × 1080）</option>
          <option value="1920x1080">16∶9 横版海报（1920 × 1080）</option>
        </select>
      </Field>
      <button
        className="full preset-apply-btn"
        title="可编辑内容等比居中，满版背景铺满新画幅。锁定或不可编辑的图层及其所在组保持原位。"
        disabled={width === present.canvas.width && height === present.canvas.height}
        onClick={resize}
      >
        应用预设并适配当前内容
      </button>
      {notice && (
        <p className="hint" role="status">
          {notice}
        </p>
      )}
    </div>
  );
}
export function BackgroundControl({ showPresets = true }: { showPresets?: boolean } = {}) {
  const d = useEditor((s) => s.present);
  const update = useEditor((s) => s.update);
  return (
    <section className="panel-section">
      <h3>画布设置</h3>
      <div className="row">
        <Num
          label="画布宽度"
          value={d.canvas.width}
          min={64}
          max={Math.min(8000, Math.floor(24000000 / d.canvas.height))}
          onChange={(v) =>
            update((d) => {
              resizePage(d, 'width', v);
            })
          }
        />
        <Num
          label="画布高度"
          value={d.canvas.height}
          min={64}
          max={Math.min(8000, Math.floor(24000000 / d.canvas.width))}
          onChange={(v) =>
            update((d) => {
              resizePage(d, 'height', v);
            })
          }
        />
      </div>
      {showPresets && <ResizeArtwork />}
      <div className="bg-inline-row">
        <Color
          label="背景颜色"
          value={d.canvas.background}
          onChange={(v) =>
            update((d) => {
              d.canvas.background = v;
              delete d.canvas.gradient;
            })
          }
        />
        <label className="checkbox">
          <input
            type="checkbox"
            checked={!!d.canvas.gradient}
            onChange={(e) =>
              update((d) => {
                if (e.target.checked)
                  d.canvas.gradient = { from: d.canvas.background, to: '#bdff41', angle: 90 };
                else delete d.canvas.gradient;
              })
            }
          />
          渐变背景
        </label>
      </div>
      {d.canvas.gradient && (
        <>
          <div className="row">
            <Color
              label="起始颜色"
              value={d.canvas.gradient.from}
              onChange={(v) =>
                update((d) => {
                  d.canvas.gradient!.from = v;
                })
              }
            />
            <Color
              label="结束颜色"
              value={d.canvas.gradient.to}
              onChange={(v) =>
                update((d) => {
                  d.canvas.gradient!.to = v;
                })
              }
            />
          </div>
          <Num
            label="渐变角度"
            value={d.canvas.gradient.angle}
            min={-360}
            max={360}
            onChange={(v) =>
              update((d) => {
                d.canvas.gradient!.angle = v;
              })
            }
          />
        </>
      )}
    </section>
  );
}
function quickFields(elements: DesignElement[]): DesignElement[] {
  return elements.flatMap((e) => {
    if (e.locked || !e.visible) return [];
    if (e.children) return quickFields(e.children);
    return e.role && e.editable && (e.type === 'text' || e.type === 'image') ? [e] : [];
  });
}
export function QuickPanel({ inline = false }: { inline?: boolean }) {
  const d = useEditor((s) => s.present);
  const patch = useEditor((s) => s.patch);
  const select = useEditor((s) => s.select);
  const fields = quickFields(d.elements);
  return (
    <>
      {fields
        .sort((a, b) => Number(a.type === 'image') - Number(b.type === 'image'))
        .map((e) => (
          <section key={e.id} className="panel-section quick-field" onClick={() => !inline && select([e.id])}>
            <h3>{e.name}</h3>
            {e.type === 'text' ? (
              <>
                <textarea
                  aria-label={e.name}
                  rows={Math.min(5, e.text?.split('\n').length ?? 1)}
                  value={e.text ?? ''}
                  maxLength={10000}
                  onChange={(v) => patch(e.id, { text: v.target.value })}
                />
                <TextFitHint
                  element={e}
                  apply={inline ? (fontSize) => patch(e.id, { fontSize }) : undefined}
                />
              </>
            ) : e.type === 'image' ? (
              <>
                <AssetImage className="quick-image" src={e.src} alt={e.name} />
                <ReplaceImage element={e} />
              </>
            ) : null}
          </section>
        ))}
      {!fields.length && (
        <p className="hint panel-section">当前设计没有可快速编辑的内容。请为文字或图片图层配置业务字段。</p>
      )}
    </>
  );
}
export function Properties({ onGroupAction, backgroundOpen }: { backgroundOpen: boolean; onGroupAction: (action: GroupAction) => void }) {
  const d = useEditor((s) => s.present);
  const favorites = useFavorites();
  const [geometryOpen,setGeometryOpen]=useState(()=>{
    try {return localStorage.getItem('poster:geometry-open')==='true'}catch{return false}
  });
  const selected = useEditor((s) => s.selected);
  const store = useEditor();
  const e = d.elements.find((e) => selected.includes(e.id));
  if (selected.length > 1) return <MultiSelectionProperties onGroupAction={onGroupAction} />;
  if (!e)
    return (
      <>
        {quickFields(d.elements).length ? (
          <>
            <div className="panel-title">编辑内容</div>
            <QuickPanel inline />
            {!backgroundOpen && <BackgroundControl />}
          </>
        ) : (
          <>
            <div className="panel-title">设计属性</div>
            {!backgroundOpen && <BackgroundControl />}
          </>
        )}
      </>
    );
  const patch = (p: Partial<DesignElement>) => store.patch(e.id, p);
  return (
    <>
      <div className="panel-title">
        {e.type === 'text'
          ? '文字属性'
          : e.type === 'image'
            ? '图片属性'
            : e.type === 'group'
              ? '图层组属性'
              : '图层属性'}
      </div>
      <section className="panel-section compact-order-section">
        <LayerOrder id={e.id}/>
        <GeometryFields element={e} favorites={favorites} pinned/>
      </section>
      <details className="panel-section" open={geometryOpen} onToggle={(event)=>{
        const open=event.currentTarget.open;
        setGeometryOpen(open);
        try {localStorage.setItem('poster:geometry-open',String(open))} catch {}
      }}>
        <summary>位置与尺寸</summary>
        <Field label={e.type === 'group' ? '图层组名称' : '图层名称'}>
          <input value={e.name} onChange={(v) => patch({ name: v.target.value })} />
        </Field>
        <div className="align-tools">
          {[
            [AlignLeft, 'left', '左对齐'],
            [AlignCenter, 'center', '水平居中'],
            [AlignRight, 'right', '右对齐'],
            [AlignStartVertical, 'top', '顶部对齐'],
            [AlignCenterVertical, 'middle', '垂直居中'],
            [AlignEndVertical, 'bottom', '底部对齐'],
          ].map(([I, axis, title]) => {
            const Icon = I as typeof AlignLeft;
            return (
              <button
                key={String(axis)}
                title={String(title)}
                aria-label={String(title)}
                onClick={() => store.align(axis as 'left')}
              >
                <Icon size={16} />
              </button>
            );
          })}
        </div>
        {e.type !== 'group' && <label className="checkbox">
            <input type="checkbox" checked={store.aspectLocked}
              onChange={event => useEditor.setState({aspectLocked:event.target.checked})} />
            锁定宽高比
          </label>}
        {(store.aspectLocked || e.type==='group')&&<small className="hint">拖动边柄固定对边中点，按住 Alt / Option 从中心缩放</small>}
        <GeometryFields element={e} favorites={favorites}/>
      </details>
      {!backgroundOpen && <details className="panel-section">
        <summary>底画布尺寸 · {d.canvas.width} × {d.canvas.height}</summary>
        <BackgroundControl showPresets={false} />
      </details>}
      {e.type === 'text' && <TextProperties key={e.id} element={e} onChange={patch} />}
      {e.type === 'group' && <GroupProperties key={e.id} group={e} />}
      {e.type === 'image' && (
        <section className="panel-section">
          <h3>图片</h3>
          <AssetImage className="quick-image" src={e.src} alt={e.name} />
          <ReplaceImage element={e} />
          <MaskTools key={e.id} image={e} />
          {e.intrinsicWidth && e.intrinsicHeight && !e.clip && !e.radius && !e.rotation && !e.clipToBelow && (
            <>
              <div className="hint">原图 {e.intrinsicWidth} × {e.intrinsicHeight} px</div>
              <div className="row">
                <button disabled={e.locked || !e.editable} title="按原图比例居中，超出画板时缩小"
                  onClick={() => patch({
                    ...containedImage(d.canvas, { width: e.intrinsicWidth!, height: e.intrinsicHeight! }),
                    fit: 'contain', cropX: .5, cropY: .5
                  })}>适合画板</button>
                <button disabled={e.locked || !e.editable} title="将图框扩至画板大小，超出部分裁切"
                  onClick={() => patch({ x: 0, y: 0, width: d.canvas.width, height: d.canvas.height,
                    fit: 'cover', cropX: .5, cropY: .5 })}>铺满画板</button>
              </div>
            </>
          )}
          <div className="row">
            <ImageClipControl element={e} onChange={patch} />
            <Field label="填充模式">
              <select
                value={e.fit ?? 'contain'}
                onChange={(v) => patch({ fit: v.target.value as 'contain' | 'cover' })}
              >
                <option value="contain">完整显示</option>
                <option value="cover">裁切填满</option>
              </select>
            </Field>
          </div>
          <div className="row">
            <Field label="横向裁切位置">
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={e.cropX ?? 0.5}
                onChange={(v) => patch({ cropX: +v.target.value })}
              />
            </Field>
            <Field label="纵向裁切位置">
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={e.cropY ?? 0.5}
                onChange={(v) => patch({ cropY: +v.target.value })}
              />
            </Field>
          </div>
        </section>
      )}
      {e.type !== 'image' && e.type !== 'group' && (
        <section className="panel-section">
          {e.type !== 'text' && (
            <Color
              label="填充颜色"
              value={e.fill}
              onChange={(v) => patch({ fill: v, fillToken: undefined })}
            />
          )}
          <div className="row">
            <Color label="描边颜色" value={e.stroke ?? '#000000'} onChange={(v) => patch({ stroke: v })} />
            <Num
              label="描边宽度"
              value={e.strokeWidth ?? 0}
              min={0}
              max={100}
              onChange={(v) => patch({ strokeWidth: v })}
            />
          </div>
        </section>
      )}
      {((e.type === 'rect' && !e.points) || (e.type === 'image' && !e.clip)) && (
        <section className="panel-section">
          <Num label="圆角" value={e.radius ?? 0} min={0} max={8000} onChange={(v) => patch({ radius: v })} />
        </section>
      )}
      <section className="panel-section">
        <div className="toggle-pair">
          <label className="checkbox">
            <input
              type="checkbox"
              checked={!!e.shadow}
              onChange={(v) =>
                patch({
                  shadow: v.target.checked
                    ? { color: '#00000066', blur: 20, offsetX: 0, offsetY: 10 }
                    : undefined,
                })
              }
            />
            启用阴影
          </label>
          <label className="checkbox">
            <input
              type="checkbox"
              checked={e.editable}
              onChange={(v) => patch({ editable: v.target.checked })}
            />
            允许快速编辑
          </label>
        </div>
        {e.shadow && (
          <>
            <div className="row">
              <Color
                label="阴影颜色"
                value={e.shadow.color}
                onChange={(v) => patch({ shadow: { ...e.shadow!, color: v } })}
              />
              <Num
                label="模糊半径"
                value={e.shadow.blur}
                min={0}
                max={200}
                onChange={(v) => patch({ shadow: { ...e.shadow!, blur: v } })}
              />
            </div>
            <div className="row">
              <Num
                label="偏移 X"
                value={e.shadow.offsetX}
                min={-500}
                max={500}
                onChange={(v) => patch({ shadow: { ...e.shadow!, offsetX: v } })}
              />
              <Num
                label="偏移 Y"
                value={e.shadow.offsetY}
                min={-500}
                max={500}
                onChange={(v) => patch({ shadow: { ...e.shadow!, offsetY: v } })}
              />
            </div>
          </>
        )}
        <Field label="业务字段角色">
          <input
            placeholder="例如 product / title"
            value={e.role ?? ''}
            onChange={(v) => patch({ role: v.target.value })}
          />
        </Field>
      </section>
      <section className="panel-section">
        <div className="row">
          <button onClick={store.duplicate}>
            <Copy size={14} />
            复制
          </button>
          <button onClick={store.remove}>
            <Trash2 size={14} />
            删除
          </button>
        </div>
        {e.type === 'group' && (
          <button className="full" disabled={e.locked} onClick={() => onGroupAction('ungroup')}>
            <Ungroup size={14} />
            解组
          </button>
        )}
      </section>
    </>
  );
}
