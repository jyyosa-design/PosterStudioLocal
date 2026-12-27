import { SaveTemplateDialog } from './EditorDialogs';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useEditor, linkedCopy } from '../stores/editorStore';
import { createDefaultLayer, pathTo, standalone } from '../stores/layerTree';
import { walkElements } from '@poster/design-schema';
export const markers = {
  red: '#e54542',
  orange: '#ed9425',
  green: '#2da372',
  blue: '#337eee',
  violet: '#9763d8',
};
const names = ['红', '橙', '绿', '蓝', '紫'];
export function selectRow(id: string) {
  const s = useEditor.getState(),
    root = pathTo(s.present.elements, id)[0];
  if (root) s.select([root.id], root.id === id ? undefined : id);
}
export function openLayerMenu(id: string, x: number, y: number) {
  if (id) selectRow(id);
  useEditor.setState({ menu: { id, x, y } });
}
export function toggleSolo(id: string) {
  const s = useEditor.getState();
  if (s.solo !== id) selectRow(id);
  useEditor.setState({ solo: s.solo === id ? undefined : id });
}
export function LayerMenu({
  review,
  copy,
  paste,
}: {
  review: () => void;
  copy: () => void;
  paste: () => void;
}) {
  const [template, setTemplate] = useState<ReturnType<typeof useEditor.getState>['present']>();
  const s = useEditor(),
    { menu } = s,
    ref = useRef<HTMLDivElement>(null),
    [box, setBox] = useState({ w: 204, h: 500 });
  useLayoutEffect(() => {
    if (!menu || !ref.current) return;
    const { offsetWidth: w, offsetHeight: h } = ref.current;
    setBox((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
  }, [menu]);
  function close() {
    useEditor.setState({ menu: undefined });
  }
  useEffect(() => {
    if (!menu) return;
    function click(e: Event) {
      if (!ref.current?.contains(e.target as Node)) close();
    }
    function key(e: KeyboardEvent) {
      if (e.key === 'Escape') close();
    }
    window.addEventListener('pointerdown', click, true);
    window.addEventListener('keydown', key);
    window.addEventListener('blur', close);
    return () => {
      window.removeEventListener('pointerdown', click, true);
      window.removeEventListener('keydown', key);
      window.removeEventListener('blur', close);
    };
  }, [menu]);
  if (template) return <SaveTemplateDialog design={template} onClose={() => setTemplate(undefined)} />;
  if (!menu) return null;
  function withCopy(run: (layer: ReturnType<typeof standalone>) => void) {
    try {
      run(standalone(s.present.elements, menu!.id));
    } catch (err) {
      window.alert((err as Error).message);
    }
  }
  const path = pathTo(s.present.elements, menu.id),
    e = path.at(-1),
    locked = path.some((x) => x.locked);
  return (
    <div
      role="menu"
      className="layer-menu"
      ref={ref}
      style={{
        left: Math.max(4, Math.min(menu.x, innerWidth - box.w - 8)),
        top: Math.max(4, Math.min(menu.y, innerHeight - box.h - 8)),
      }}
      onClick={close}
      onContextMenu={(ev) => ev.preventDefault()}
    >
      {e ? (
        <>
          <strong>{e.name}</strong>
          <button onClick={review}>AI 局部编辑</button>
          <button
            onClick={() => {
              const doc = useEditor.getState().present;
              s.insert(createDefaultLayer(doc, 'text'));
            }}
          >
            在此上方新建文字层
          </button>
          <button onClick={() => s.createGroup()}>新建空白图层组</button>
          <button disabled={path.some((x) => !x.visible) && s.solo !== e.id} onClick={() => toggleSolo(e.id)}>
            {s.solo === e.id ? '退出独显' : '独立显示'}
          </button>
          <button onClick={() => s.patch(e.id, { visible: !e.visible })}>
            {e.visible ? '隐藏' : '显示'}
          </button>
          <button onClick={() => s.patch(e.id, { locked: !e.locked })}>{e.locked ? '解锁' : '锁定'}</button>
          <button disabled={locked} onClick={copy}>
            复制到其他设计
          </button>
          {!!s.clipboard.length && <button onClick={paste}>粘贴图层</button>}
          {path.length > 1 && (
            <>
              <button disabled={locked} onClick={s.duplicate}>
                复制子图层
              </button>
              <button disabled={locked} onClick={s.remove}>
                删除子图层
              </button>
            </>
          )}
          {(s.present.boards ?? []).map((board, i) => (
            <button
              key={i}
              disabled={locked}
              onClick={() =>
                withCopy((layer) =>
                  s.update((d) => {
                    d.boards![i].elements.push(layer);
                  }),
                )
              }
            >
              复制到画板 · {board.name}
            </button>
          ))}
          <button
            disabled={locked}
            onClick={() =>
              withCopy((layer) =>
                setTemplate({
                  version: 1,
                  theme: s.present.theme,
                  canvas: s.present.canvas,
                  elements: [layer],
                }),
              )
            }
          >
            将所选图层另存为模板
          </button>
          {path.length === 1 && (
            <>
              <button onClick={s.duplicate}>复制图层</button>
              <button
                disabled={
                  walkElements([e]).some((x) => x.locked || !x.editable) ||
                  walkElements([...s.present.elements, e]).length > 500
                }
                onClick={() => {
                  let id = '';
                  s.update((d) => {
                    const copy = linkedCopy(d.elements.find((item) => item.id === e.id)!);
                    d.elements.push(copy);
                    id = copy.id;
                  });
                  s.select([id]);
                }}
              >
                创建关联副本
              </button>
              <button disabled={locked} onClick={() => s.reorder(e.id, 'top')}>
                置于顶层
              </button>
              <button disabled={locked} onClick={() => s.reorder(e.id, 'bottom')}>
                置于底层
              </button>
              <button disabled={locked} onClick={s.remove}>
                删除图层
              </button>
            </>
          )}
          {!locked && walkElements([e]).some((x) => x.linkId) && (
            <button
              onClick={() =>
                s.update((d) => {
                  const item = pathTo(d.elements, e.id).at(-1)!;
                  for (const l of walkElements([item])) delete l.linkId;
                })
              }
            >
              解除内容关联
            </button>
          )}
          <div>
            {(Object.keys(markers) as (keyof typeof markers)[]).map((k, i) => (
              <button
                aria-label={names[i] + '色标记'}
                key={k}
                style={{ background: markers[k] }}
                onClick={() => s.patch(e.id, { marker: k })}
              />
            ))}
            <button aria-label="清除标记" onClick={() => s.patch(e.id, { marker: undefined })}>
              ×
            </button>
          </div>
        </>
      ) : (
        <>
          <button
            onClick={() => {
              const doc = useEditor.getState().present;
              s.insert(createDefaultLayer(doc, 'text'));
            }}
          >
            新建文字图层
          </button>
          <button
            onClick={() => {
              const doc = useEditor.getState().present;
              s.insert(createDefaultLayer(doc, 'rect'));
            }}
          >
            新建矩形图层
          </button>
          <button onClick={() => s.createGroup()}>新建空白图层组</button>
          <button disabled={!s.clipboard.length} onClick={paste}>
            粘贴图层
          </button>
          <button disabled={!s.past.length} onClick={s.undo}>
            撤销
          </button>
          <button
            onClick={() =>
              s.select(s.present.elements.filter((x) => !x.locked && x.visible).map((x) => x.id))
            }
          >
            全选可见图层
          </button>
        </>
      )}
    </div>
  );
}
