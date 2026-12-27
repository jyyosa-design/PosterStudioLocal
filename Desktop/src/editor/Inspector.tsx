import { useEffect, useRef, useState } from 'react';
import { CodeXml as CodeIcon, Sparkles, ChevronDown, ChevronUp, Layers, SlidersHorizontal, X } from 'lucide-react';
import { isCodeLayer, findDesignElement, type DesignElement } from '@poster/design-schema';
import { useEditor, type GroupAction } from '../stores/editorStore';
import { Properties } from './Controls';
import { Adjustments, BlendControls } from './AppearanceControls';
import { EffectsPanel } from './EffectsPanel';
import { TonePanel } from './TonePanel';
import { PortraitPanel } from '../portrait/PortraitPanel';
import { LayersPanel } from './LayersPanel';

export type InspectorTab = 'properties' | 'effects' | 'adjust' | 'portrait';
function blocked(el: DesignElement, id: string): boolean {
  if (el.locked) return true;
  if (el.id === id) return false;
  return el.children?.some((child) => findDesignElement([child], id) && blocked(child, id)) ?? false;
}
export function Inspector({
  backgroundOpen,
  onFill,
  onProgram,
  onMatch,
  toneFocus,
  tab,
  setTab,
  onGroupAction,
  close,
  focused,
}: {
  onFill: (id:string)=>void;
  onProgram: (id:string)=>void;
  onMatch: () => void;
  toneFocus?: { id?: string };
  tab: InspectorTab;
  setTab: (tab: InspectorTab) => void;
  backgroundOpen: boolean;
  onGroupAction: (action: GroupAction) => void;
  close: () => void;
  focused: boolean;
}) {
  const { selected, present, groupChild } = useEditor();
  const root = selected.length === 1 ? present.elements.find((e) => e.id === selected[0]) : undefined;
  const layer = root && groupChild ? findDesignElement(root.children ?? [], groupChild) : root;
  const disabled = !!(layer && root && blocked(root, layer.id));
  const leaf = layer && layer.type !== 'group' ? layer : undefined;
  const [collapsed, setCollapsed] = useState(false);
  const [customSize, setSize] = useState<number>();
  const scroll = useRef<HTMLDivElement>(null);
  const dock = useRef<HTMLElement>(null);
  useEffect(() => {
    if (focused) setCollapsed(false);
  }, [focused]);
  useEffect(() => {
    scroll.current?.scrollTo(0, 0);
  }, [tab, layer?.id, selected.length]);
  const active = tab === 'portrait' && leaf?.type !== 'image' ? 'properties' : leaf || (layer && tab === 'adjust') ? tab : 'properties';
  const [mobile, setMobile] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 940px)').matches : false,
  );
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 940px)');
    const sync = () => setMobile(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);
  const defaultDockSize = present.elements.length >= 6 ? 52 : 46;
  const dockSize = customSize ?? defaultDockSize;
  const blendInDock = !collapsed && !mobile;
  const glyph = !layer
    ? '▢'
    : layer.type === 'text'
      ? 'T'
      : layer.type === 'image'
        ? '▧'
        : layer.type === 'group'
          ? '📁'
          : '◇';
  return (
    <aside ref={dock} className="properties-panel inspector">
      <button className="icon close-drawer" aria-label="关闭属性" onClick={close}>
        <X size={18} />
      </button>
      <div className="inspector-tabs" aria-label="图层编辑">
        <button aria-pressed={active === 'properties'} onClick={() => setTab('properties')}>
          属性
        </button>
        <button
          disabled={!leaf}
          aria-pressed={active === 'effects'}
          title={leaf ? '编辑图层样式' : '请选择单个文字、图片或图形图层'}
          onClick={() => setTab('effects')}
        >
          <i aria-hidden="true">fx</i>图层样式
        </button>
        <button disabled={!layer} aria-pressed={active === 'adjust'} onClick={() => setTab('adjust')}>
          <SlidersHorizontal size={13} />
          调整
        </button>
        {leaf?.type === 'image' && <button aria-pressed={active === 'portrait'} onClick={()=>setTab('portrait')}>人像</button>}
      </div>
      <div className={'inspector-current' + (!blendInDock && layer ? ' with-blend' : '')}>
        <div className="inspector-target" title={layer ? layer.name : '画布文档'}>
          <span className="target-glyph" aria-hidden="true">{glyph}</span>
          {layer ? (
            <>
              {isCodeLayer(layer) && <b className="layer-program">&lt;/&gt; Code</b>}
              <span className="target-name">{layer.name || '未命名图层'}</span>
              {disabled && <small className="target-meta">已锁定</small>}
            </>
          ) : selected.length > 1 ? (
            <span className="target-name">已选择 {selected.length} 个图层</span>
          ) : (
            <>
              <span className="target-name">画布文档</span>
              <small className="target-meta">{present.canvas.width} × {present.canvas.height}</small>
            </>
          )}
        </div>
        {!blendInDock && layer && <BlendControls layer={layer} disabled={disabled} />}
      </div>
      <div className="inspector-scroll" ref={scroll}>
        {active==='properties' && leaf?.type==='image' && (
          <button className="program-reopen" disabled={disabled||!leaf.editable} onClick={()=>onFill(leaf.id)}>
            <Sparkles size={14}/>AI 局部重绘
          </button>
        )}
        {layer?.program && <button className="program-reopen" disabled={disabled} onClick={()=>onProgram(layer.id)}><CodeIcon size={14}/>工具参数 · {layer.program.name}</button>}
        {active === 'properties' ? (
          <Properties backgroundOpen={backgroundOpen} key={root?.id ?? 'canvas'} onGroupAction={onGroupAction} />
        ) : (
          layer && (
            <fieldset className="appearance" disabled={disabled} key={layer.id}>
              {active === 'adjust' && (layer.type === 'image' || layer.type === 'group') && (
                <>
                  <button className="match-open" onClick={onMatch}>
                    <Sparkles size={14} />
                    匹配光影、颜色与背景
                  </button>
                  <TonePanel layer={layer} focus={toneFocus} />
                </>
              )}
              {leaf && (active === 'portrait' ? <PortraitPanel layer={leaf} /> : active === 'effects' ? <EffectsPanel layer={leaf} /> : <Adjustments layer={leaf} />)}
            </fieldset>
          )
        )}
      </div>
      <section
        className={'layers-dock' + (collapsed ? ' folded' : '')}
        style={{ height: collapsed ? 34 : (focused ? Math.max(52, dockSize) : dockSize) + '%' }}
      >
        <div
          className="dock-grip"
          title="拖动调整面板高度，双击还原"
          onDoubleClick={() => setSize(undefined)}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            if (!e.currentTarget.hasPointerCapture(e.pointerId) || !dock.current) return;
            const box = dock.current.getBoundingClientRect();
            setCollapsed(false);
            setSize(Math.max(22, Math.min(76, (100 * (box.bottom - e.clientY)) / box.height)));
          }}
        />
        <div className="dock-header" title="⌘/Ctrl 点击多选 · Shift 连选 · Alt 点眼睛独显 · 双击重命名">
          <button
            className="quiet"
            aria-expanded={!collapsed}
            aria-label={collapsed ? '展开图层面板' : '收起图层面板'}
            onClick={() => setCollapsed(!collapsed)}
          >
            <Layers size={13} /> 图层 <span>{present.elements.length}</span>
            {collapsed ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
          </button>
          <small className="dock-shortcut-hint">⌘多选 · ⇧连选</small>
        </div>
        <LayersPanel
          onProgram={onProgram}
          onAction={onGroupAction}
          docked
          showBlend={blendInDock}
          activeLayer={layer}
          activeDisabled={disabled}
          onTone={() => setTab('adjust')}
          onEffects={() => setTab('effects')}
        />
      </section>
    </aside>
  );
}
