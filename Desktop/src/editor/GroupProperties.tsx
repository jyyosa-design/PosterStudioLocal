import { LayerOrder } from './LayerOrder';
import { MaskTools } from '../advanced/MaskTools';
import { findDesignElement, walkElements, type DesignElement } from '@poster/design-schema';
import { useEditor, type GroupAction } from '../stores/editorStore';
import { LayerGroupButtons } from './LayersPanel';
import { Field } from '../components/ui';
import { ImageClipControl } from './ImageClipControl';
import { TextProperties } from './TextProperties';
import { Color, Num, ReplaceImage } from './Controls';
export function GroupProperties({ group }: { group: DesignElement }) {
  const { patch, select, groupChild } = useEditor();
  const priority = (e: DesignElement) => (e.type === 'text' ? 0 : e.type === 'image' ? 1 : 2);
  const children = walkElements(group.children ?? []).sort((a, b) => priority(a) - priority(b)),
    child =
      findDesignElement(group.children ?? [], groupChild ?? '') ??
      children.find((e) => e.type === 'text') ??
      children[0];
  const update = (p: Partial<DesignElement>) => {
    if (child) patch(child.id, p);
  };
  return (
    <>
      <section className="panel-section">
        <h3>组合内图层</h3>
        {children.length ? (
          <>
            <p className="group-edit-hint">选择下方图层直接编辑，组合布局会保留。</p>
            <div className="group-fields">
              {children.map((e) => (
                <button
                  key={e.id}
                  className={child?.id === e.id ? 'active' : ''}
                  aria-label={`编辑子图层${e.name}`}
                  onClick={() => select([group.id], e.id)}
                >
                  <span>
                    {e.type === 'text' ? 'T' : e.type === 'image' ? '▧' : e.type === 'group' ? '▦' : '◇'} {e.name}
                  </span>
                  <small>{e.locked ? '锁定' : ''}</small>
                </button>
              ))}
            </div>
          </>
        ) : (
          <p className="hint">空图层组 · 点击下方「新建」或将图层拖入此组。</p>
        )}
      </section>
      {child && (
        <div className="child-properties" key={child.id}>
          <h4>正在编辑 · {child.name}</h4>
          {child.textLink && <p className="hint">特效文字联动内容与字体，颜色和偏移可分别设置。</p>}
          <label className="checkbox">
            <input
              type="checkbox"
              checked={child.locked}
              onChange={(v) => update({ locked: v.target.checked })}
            />
            锁定子图层
          </label>
          <fieldset disabled={child.locked}>
            <LayerOrder id={child.id}/>
            {child.type === 'text' && <TextProperties element={child} onChange={update} />}
            <details className="panel-section">
              <summary>子图层位置与尺寸</summary>
              <Field label="子图层名称">
                <input
                  maxLength={200}
                  aria-label="子图层名称"
                  value={child.name}
                  onChange={(v) => update({ name: v.target.value })}
                />
              </Field>
              <div className="row">
                <Num label="子图层 X" value={child.x} onChange={(x) => update({ x })} />
                <Num label="子图层 Y" value={child.y} onChange={(y) => update({ y })} />
              </div>
              <div className="row">
                <Num
                  label="子图层宽度"
                  value={child.width}
                  min={1}
                  max={16000}
                  onChange={(width) => update({ width })}
                />
                <Num
                  label="子图层高度"
                  value={child.height}
                  min={1}
                  max={16000}
                  onChange={(height) => update({ height })}
                />
              </div>
              <Num
                label="子图层旋转"
                value={child.rotation}
                min={-3600}
                max={3600}
                onChange={(rotation) => update({ rotation })}
              />
              <Num
                label="子图层透明度"
                value={child.opacity * 100}
                min={0}
                max={100}
                onChange={(v) => update({ opacity: v / 100 })}
              />
            </details>
            <section className="panel-section">
              {child.type === 'image' ? (
                <>
                  <ReplaceImage element={child} />
                  <MaskTools key={child.id} image={child} />
                  <ImageClipControl element={child} onChange={update} />
                  <Field label="图片填充模式">
                    <select
                      value={child.fit ?? 'contain'}
                      onChange={(e) => update({ fit: e.target.value as 'contain' | 'cover' })}
                    >
                      <option value="contain">完整显示</option>
                      <option value="cover">裁切填满</option>
                    </select>
                  </Field>
                  <Field label="横向裁切位置">
                    <input
                      aria-label="子图层横向裁切位置"
                      type="range"
                      min={0}
                      max={1}
                      step={0.01}
                      value={child.cropX ?? 0.5}
                      onChange={(e) => update({ cropX: +e.target.value })}
                    />
                  </Field>
                  <Field label="纵向裁切位置">
                    <input
                      aria-label="子图层纵向裁切位置"
                      type="range"
                      min={0}
                      max={1}
                      step={0.01}
                      value={child.cropY ?? 0.5}
                      onChange={(e) => update({ cropY: +e.target.value })}
                    />
                  </Field>
                </>
              ) : (
                <Color
                  label="子图层颜色"
                  value={child.fill}
                  onChange={(fill) => update({ fill, fillToken: undefined })}
                />
              )}
              <div className="row">
                <Color
                  label="子图层描边"
                  value={child.stroke ?? '#172126'}
                  onChange={(stroke) => update({ stroke })}
                />
                <Num
                  label="子图层描边宽度"
                  value={child.strokeWidth ?? 0}
                  min={0}
                  max={100}
                  onChange={(strokeWidth) => update({ strokeWidth })}
                />
              </div>
              <label className="checkbox">
                <input
                  type="checkbox"
                  checked={child.visible}
                  onChange={(v) => update({ visible: v.target.checked })}
                />
                显示子图层
              </label>
              <label className="checkbox">
                <input
                  type="checkbox"
                  checked={!!child.shadow}
                  onChange={(v) =>
                    update({
                      shadow: v.target.checked
                        ? { color: '#17212680', blur: 12, offsetX: 4, offsetY: 4 }
                        : undefined,
                    })
                  }
                />
                子图层阴影
              </label>
              {child.shadow && (
                <>
                  <Color
                    label="子图层阴影颜色"
                    value={child.shadow.color}
                    onChange={(color) => update({ shadow: { ...child.shadow!, color } })}
                  />
                  <Num
                    label="子图层阴影模糊"
                    value={child.shadow.blur}
                    min={0}
                    max={200}
                    onChange={(blur) => update({ shadow: { ...child.shadow!, blur } })}
                  />
                  <Num
                    label="子图层阴影 X"
                    value={child.shadow.offsetX}
                    min={-500}
                    max={500}
                    onChange={(offsetX) => update({ shadow: { ...child.shadow!, offsetX } })}
                  />
                  <Num
                    label="子图层阴影 Y"
                    value={child.shadow.offsetY}
                    min={-500}
                    max={500}
                    onChange={(offsetY) => update({ shadow: { ...child.shadow!, offsetY } })}
                  />
                </>
              )}
              <Field label="子图层业务字段">
                <input
                  aria-label="子图层业务字段"
                  value={child.role ?? ''}
                  onChange={(v) => update({ role: v.target.value })}
                />
              </Field>
              <label className="checkbox">
                <input
                  type="checkbox"
                  checked={child.editable}
                  onChange={(v) => update({ editable: v.target.checked })}
                />
                允许快速编辑
              </label>
            </section>
          </fieldset>
        </div>
      )}
    </>
  );
}
export function MultiSelectionProperties({
  onGroupAction,
}: {
  onGroupAction: (action: GroupAction) => void;
}) {
  const store = useEditor(),
    selected = store.present.elements.filter((e) => store.selected.includes(e.id));
  const axes = [
    ['left', '左对齐'],
    ['center', '水平居中'],
    ['right', '右对齐'],
    ['top', '顶部对齐'],
    ['middle', '垂直居中'],
    ['bottom', '底部对齐'],
  ] as const;
  function all(p: Partial<DesignElement>) {
    store.update((d) => {
      for (const e of d.elements) if (store.selected.includes(e.id) && !e.locked) Object.assign(e, p);
    });
  }
  return (
    <>
      <div className="panel-title">已选择 {selected.length} 个图层</div>
      <section className="panel-section">
        <h3>对齐与分布</h3>
        <div className="quick-text-grid">
          {axes.map(([axis, label]) => (
            <button key={axis} onClick={() => store.align(axis)}>
              {label}
            </button>
          ))}
        </div>
        {selected.length >= 3 && (
          <div className="row">
            <button onClick={() => store.distribute('x')}>水平等距</button>
            <button onClick={() => store.distribute('y')}>垂直等距</button>
          </div>
        )}
        <Num
          label="统一不透明度 %"
          value={(selected[0]?.opacity ?? 1) * 100}
          min={0}
          max={100}
          onChange={(v) => all({ opacity: v / 100 })}
        />
      </section>
      <section className="panel-section">
        <div className="quick-text-grid">
          <LayerGroupButtons onAction={onGroupAction} />
          <button onClick={store.duplicate}>复制选中</button>
          <button onClick={store.remove}>删除选中</button>
          <button
            onClick={() => {
              all({ locked: true });
              store.select([]);
            }}
          >
            锁定选中
          </button>
          <button
            onClick={() => {
              all({ visible: false });
              store.select([]);
            }}
          >
            隐藏选中
          </button>
        </div>
      </section>
    </>
  );
}
