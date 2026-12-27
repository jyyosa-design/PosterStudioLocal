import { useEffect, useRef, useState } from 'react';
import type { RawParams } from '@poster/design-schema';
import type { Photo } from './catalog';
import type { EngineFactory } from './engine';
import { PhotoImage } from './LibraryView';
import { labels } from './Develop';

export type BatchPlan = { title: string; rows: Photo[] };
export function BatchReview({
  plan,
  originals,
  file,
  engine,
  apply,
  close,
  busy,
}: {
  plan: BatchPlan;
  originals: Photo[];
  file: (id: string) => Promise<File>;
  engine: EngineFactory;
  apply: (rows: Photo[]) => void;
  close: () => void;
  busy: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [items, set] = useState<Record<string, { before: Blob; after: Blob } | null>>({});
  const [excluded, toggle] = useState<string[]>([]);
  const accepted = plan.rows.filter((p) => items[p.id] && !excluded.includes(p.id));
  const complete = Object.keys(items).length === plan.rows.length;
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    let stopped = false;
    const renderer = engine();
    async function previews() {
      for (const p of plan.rows) {
        if (stopped) return;
        const original = originals.find((o) => o.id === p.id)!;
        try {
          const source = await file(p.id);
          const render = (params: RawParams) =>
            renderer.render({ sourceId: p.id, params, format: 'thumbnail', file: source });
          const before = original.thumbnail
            ? new Blob([original.thumbnail])
            : (await render(original.params)).blob;
          if (stopped) return;
          const after = (await render(p.params)).blob;
          if (!stopped) set((old) => ({ ...old, [p.id]: { before, after } }));
        } catch {
          if (!stopped) set((old) => ({ ...old, [p.id]: null }));
        }
      }
    }
    void previews();
    return () => {
      stopped = true;
      renderer.close();
      el.close();
    };
  }, [plan, engine, file]);
  return (
    <dialog
      ref={dialog}
      className="raw-review"
      aria-label="批量调色审阅"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <h2>{plan.title}</h2>
      <p>左侧为当前调色，右侧为方案预览。保留各自的裁切、旋转、局部蒙版和 AI 降噪。缩略图不运行 AI 降噪。</p>
      <div>
        {plan.rows.map((p) => {
          const preview = items[p.id],
            source = originals.find((x) => x.id === p.id)!;
          const diff = (Object.keys(p.params) as (keyof RawParams)[]).filter(
            (k) => JSON.stringify(p.params[k]) !== JSON.stringify(source.params[k]),
          );
          return (
            <label key={p.id}>
              <span>
                <input
                  type="checkbox"
                  disabled={busy || !preview}
                  checked={!!preview && !excluded.includes(p.id)}
                  onChange={(e) =>
                    toggle(e.target.checked ? excluded.filter((x) => x !== p.id) : [...excluded, p.id])
                  }
                />
                {p.name}
              </span>
              {preview ? (
                <section>
                  <PhotoImage name="调整前" blob={preview.before} />
                  <PhotoImage name="调整后" blob={preview.after} />
                </section>
              ) : (
                <small>{preview === null ? '原片不可用，已跳过' : '正在渲染…'}</small>
              )}
              <small>
                {diff
                  .map((k) => labels[k] + (typeof p.params[k] === 'number' ? ' ' + p.params[k] : ''))
                  .join(' · ')}
              </small>
            </label>
          );
        })}
      </div>
      <footer>
        <button disabled={busy} onClick={close}>
          放弃
        </button>
        <button
          className="raw-primary"
          disabled={busy || !complete || !accepted.length}
          onClick={() => apply(accepted)}
        >
          接受 {accepted.length} 张调色
        </button>
      </footer>
    </dialog>
  );
}
