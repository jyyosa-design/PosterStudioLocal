import { useState, useMemo, useEffect } from 'react';
import {
  duplicateBoard,
  switchBoard,
  currentBoard,
  walkElements,
  type DesignDocument,
  type Guide,
} from '@poster/design-schema';
import { Link2, CopyPlus, Trash2, ScanLine } from 'lucide-react';
import { useEditor, elementBounds } from '../stores/editorStore';
import { pathTo } from '../stores/layerTree';
import { selectRow } from './LayerMenu';
import { TemplatePreview } from '../components/TemplatePreview';
import { ensureFonts } from '../canvas/PosterCanvas';
import { fitTextBox } from '../canvas/textFit';
import { message } from '../services/api';

export function BoardsPanel({ rulers, toggle }: { rulers: boolean; toggle: () => void }) {
  const store = useEditor(),
    d = store.present;
  const [axis, setAxis] = useState<Guide['axis']>('x'),
    [position, setPosition] = useState('');
  const boards = useMemo(
    () => [currentBoard(d), ...(d.boards ?? [])].map((b) => ({ ...b, version: 1 as const })),
    [d],
  );
  function change(fn: (draft: DesignDocument) => void) {
    store.update(fn);
    store.select([]);
    useEditor.setState({ solo: undefined });
  }
  const max = axis === 'x' ? d.canvas.width : d.canvas.height;
  return (
    <>
      <div className="panel-title">
        画板 <span>{boards.length} / 8</span>
      </div>
      <section className="panel-section board-panel">
        {boards.map((b, i) => (
          <div className="board-row" key={i}>
            <button
              aria-pressed={i === 0}
              onClick={() => {
                if (i) change((doc) => switchBoard(doc, i - 1));
              }}
            >
              <TemplatePreview design={b} />
              <span>
                {b.name}
                <small>
                  {b.canvas.width} × {b.canvas.height}
                </small>
              </span>
            </button>
            {i > 0 && (
              <button
                className="icon"
                aria-label={'删除画板 ' + b.name}
                onClick={() => {
                  if (confirm('删除画板「' + b.name + '」？可撤销。'))
                    store.update((doc) => doc.boards!.splice(i - 1, 1));
                }}
              >
                <Trash2 size={14} />
              </button>
            )}
          </div>
        ))}
        <input
          key={d.boardName}
          aria-label="当前画板名称"
          defaultValue={d.boardName ?? '画板 1'}
          maxLength={60}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
          }}
          onBlur={(e) => {
            const name = e.target.value.trim();
            if (boards.slice(1).some((b) => b.name === name)) {
              e.target.value = boards[0].name;
              alert('画板名称已存在，请换一个名称');
              return;
            }
            if (name && name !== boards[0].name)
              store.update((doc) => {
                doc.boardName = name;
              });
            else e.target.value = boards[0].name;
          }}
        />
        <button
          className="full"
          disabled={boards.length >= 8}
          onClick={() => change((doc) => duplicateBoard(doc, true))}
        >
          <Link2 size={14} />
          复制为关联画板
        </button>
        <button
          className="full"
          disabled={boards.length >= 8}
          onClick={() => change((doc) => duplicateBoard(doc, false))}
        >
          <CopyPlus size={14} />
          复制为独立画板
        </button>
        <p className="hint">
          关联画板同步可编辑文字、图片源和图形填色。右键图层可解除关联。在「背景」中调整画幅，导出仅包含当前画板。
        </p>
      </section>
      <section className="panel-section board-panel">
        <label className="checkbox">
          <input type="checkbox" checked={rulers} onChange={toggle} />
          显示标尺
        </label>
        <div className="row">
          <select
            value={axis}
            aria-label="参考线方向"
            onChange={(e) => setAxis(e.target.value as Guide['axis'])}
          >
            <option value="x">垂直</option>
            <option value="y">水平</option>
          </select>
          <input
            type="number"
            aria-label="参考线位置"
            placeholder="px"
            value={position}
            min={0}
            max={max}
            onChange={(e) => setPosition(e.target.value)}
          />
        </div>
        <button
          className="full"
          disabled={
            !position ||
            +position < 0 ||
            +position > max ||
            (d.guides?.length ?? 0) >= 100 ||
            d.guides?.some((g) => g.axis === axis && g.value === +position)
          }
          onClick={() => {
            store.update((doc) => (doc.guides ??= []).push({ axis, value: +position }));
            setPosition('');
          }}
        >
          添加参考线
        </button>
        {d.guides?.map((g, i) => (
          <button key={i} onClick={() => store.update((doc) => doc.guides!.splice(i, 1))}>
            {g.axis.toUpperCase()} {g.value} px ×
          </button>
        ))}
        <p className="hint">拖动图层可吸附并显示间距，按住 Alt 暂停吸附。标尺和参考线不会导出。</p>
      </section>
      <Inspection design={d} />
    </>
  );
}
function Inspection({ design: d }: { design: DesignDocument }) {
  const [issues, setIssues] = useState<{ id: string; label: string }[]>(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const [run, setRun] = useState(0);
  useEffect(() => {
    setIssues(undefined);
    setError('');
    setBusy(false);
    if (!run) return;
    const controller = new AbortController(),
      { signal } = controller;
    const check = async () => {
      setBusy(true);
      const results: { id: string; label: string }[] = [];
      await ensureFonts(d);
      for (const e of walkElements(d.elements)) {
        if (pathTo(d.elements, e.id).some((parent) => !parent.visible)) continue;
        const b = elementBounds(e);
        const report = (label: string) => results.push({ id: e.id, label: e.name + ' · ' + label });
        if (
          d.elements.includes(e) &&
          (b.left < -0.5 ||
            b.top < -0.5 ||
            b.right > d.canvas.width + 0.5 ||
            b.bottom > d.canvas.height + 0.5)
        )
          report('超出画布');
        if (
          e.type === 'image' &&
          e.intrinsicWidth &&
          e.intrinsicHeight &&
          (e.fit === 'cover' ? Math.max : Math.min)(
            e.width / e.intrinsicWidth,
            e.height / e.intrinsicHeight,
          ) > 1
        )
          report('图片已放大');
        if (e.type === 'text' && !(await fitTextBox(e, e.fontSize ?? 48, Infinity, signal)).fits)
          report('文字可能溢出');
      }
      if (!signal.aborted) setIssues(results);
    };
    const timer = setTimeout(
      () =>
        void check()
          .catch((e) => {
            if (!signal.aborted) setError(message(e));
          })
          .finally(() => {
            if (!signal.aborted) setBusy(false);
          }),
      250,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [d, run]);
  return (
    <section className="panel-section board-panel">
      <button className="full" disabled={busy} onClick={() => setRun(run + 1)}>
        <ScanLine size={15} />
        {busy ? '检查中…' : '检查当前画板'}
      </button>
      {issues?.map((issue, i) => (
        <button className="issue" key={i} onClick={() => selectRow(issue.id)}>
          {issue.label}
        </button>
      ))}
      {issues?.length === 0 && <p className="hint">未发现顶层越界、文字溢出或已知图片放大。</p>}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
