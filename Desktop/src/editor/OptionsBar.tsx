import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignStartVertical,
  Copy, Link, Unlink,
  MousePointer2,
} from 'lucide-react';
import { useEditor } from '../stores/editorStore';
import { Num } from './Controls';

const axes = [
  ['left', '左对齐', AlignStartVertical],
  ['center', '水平居中', AlignCenterVertical],
  ['right', '右对齐', AlignEndVertical],
  ['top', '顶部对齐', AlignStartHorizontal],
  ['middle', '垂直居中', AlignCenterHorizontal],
  ['bottom', '底部对齐', AlignEndHorizontal],
] as const;
export function OptionsBar({ move, style }: { move: () => void; style: () => void }) {
  const { aspectLocked, selected, groupChild, present, patch, align, duplicate } = useEditor();
  const layer = selected.length === 1 ? present.elements.find((e) => e.id === selected[0]) : undefined;
  return (
    <div className="options-bar" role="toolbar" aria-label="工具选项">
      <button title="移动工具 · V" aria-label="移动工具" onClick={move}>
        <MousePointer2 size={15} />
      </button>
      {!selected.length ? (
        <>
          <span>移动</span>
          <span className="option-hint">拖动图层移动 · 双击编辑文字 · 空格平移</span>
        </>
      ) : (
        <>
          {layer && !groupChild ? (
            <fieldset disabled={layer.locked}>
              <Num label="X" value={layer.x} onChange={(x) => patch(layer.id, { x })} />
              <Num label="Y" value={layer.y} onChange={(y) => patch(layer.id, { y })} />
              <Num
                label="W"
                value={layer.width}
                min={1}
                max={16000}
                onChange={(width) => patch(layer.id, { width })}
              />
              <Num
                label="H"
                value={layer.height}
                min={1}
                max={16000}
                onChange={(height) => patch(layer.id, { height })}
              />
              {layer.type !== 'group' && <button
                aria-label="保持缩放比例" title="锁定宽高比（拖动与数值输入）"
                aria-pressed={aspectLocked} onClick={() => useEditor.setState({aspectLocked: !aspectLocked})}>
                {aspectLocked ? <Link size={15}/> : <Unlink size={15}/>}
              </button>}
            </fieldset>
          ) : (
            <span>{groupChild ? '组内编辑' : `已选 ${selected.length} 层`}</span>
          )}
          {!groupChild && (
            <div className="option-align">
              {axes.map(([axis, label, Icon]) => (
                <button
                  key={axis}
                  disabled={layer?.locked}
                  aria-label={label + '选区'}
                  title={label}
                  onClick={() => align(axis)}
                >
                  <Icon size={15} />
                </button>
              ))}
            </div>
          )}
          {layer && (layer.type !== 'group' || groupChild) && (
            <button title="图层样式" aria-label="打开图层样式" onClick={style}>
              <i>fx</i>
            </button>
          )}
          {!groupChild && (
            <button title="复制 · ⌘ / Ctrl + J" aria-label="复制选区" onClick={duplicate}>
              <Copy size={14} />
            </button>
          )}
        </>
      )}
      <span className="canvas-size">
        {present.canvas.width} × {present.canvas.height} px
      </span>
    </div>
  );
}
