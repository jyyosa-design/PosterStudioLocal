import { useState, useEffect, useRef, useMemo, type PointerEvent } from 'react';
import type { DesignElement } from '@poster/design-schema';
import { Dialog, ErrorBox } from '../components/ui';
import { useEditor } from '../stores/editorStore';
import { sampleLayer } from '../canvas/analysis';
import { CreationAssets } from '../creation/assets';
import { arrange, frames, splitLayer, sliceSource, type Slice, type Frame } from '../creation/slices';
import { isLocalWorkspace, upload } from '../services/api';

export function SliceDialog({ image, close }: { image: DesignElement; close: () => void }) {
  const [base] = useState(() => useEditor.getState().present);
  const [options, set] = useState<Slice>({
    elementId: image.id,
    mode: 'alpha',
    layout: 'original',
    columns: 4,
    rows: 1,
    gap: 0,
  });
  const [surface, paint] = useState<HTMLCanvasElement>(),
    [busy, lock] = useState(false),
    [error, fail] = useState('');
  const [boxes, change] = useState<Frame[]>([]),
    [drag, move] = useState<Frame>();
  const origin = useRef<[number, number] | undefined>(undefined);
  const arrangement = useRef<HTMLCanvasElement>(null);
  const ref = useRef<HTMLCanvasElement>(null);
  const patch = (delta: Partial<Slice>) => set({ ...options, ...delta });
  useEffect(() => {
    let live = true;
    (async () => {
      const canvas = await sampleLayer(sliceSource(base, image.id), 4096);
      if (live) paint(canvas);
    })().catch((e) => {
      if (live) fail(e.message);
    });
    return () => {
      live = false;
    };
  }, [base, image.id]);
  const input = useMemo(() => (options.mode === 'boxes' ? { ...options, boxes } : options), [options, boxes]);
  const result = useMemo(() => {
    if (!surface) return { list: [], warning: '' };
    if (input.mode === 'boxes' && boxes.length < 2) return { list: boxes, warning: '拖动鼠标，至少框选两块' };
    try {
      return { list: frames(surface, input), warning: '' };
    } catch (e) {
      return {
        list: [],
        warning: (e as Error).name === 'ZodError' ? '请检查数值范围' : (e as Error).message,
      };
    }
  }, [surface, input, boxes]);
  useEffect(() => {
    if (!surface) return;
    const canvas = ref.current!,
      ctx = canvas.getContext('2d')!;
    canvas.width = surface.width;
    canvas.height = surface.height;
    ctx.drawImage(surface, 0, 0);
    const scale = Math.max(1, canvas.width / 680, canvas.height / 340);
    ctx.strokeStyle = '#ff461b';
    ctx.lineWidth = 2 * scale;
    ctx.font = 'bold ' + 14 * scale + 'px sans-serif';
    for (const [i, b] of (drag ? [...result.list, drag] : result.list).entries()) {
      ctx.strokeRect(b.x, b.y, b.width, b.height);
      ctx.fillStyle = '#c62d05';
      ctx.fillRect(b.x, b.y, 24 * scale, 19 * scale);
      ctx.fillStyle = 'white';
      ctx.fillText(String(i + 1), b.x + 3 * scale, b.y + 15 * scale);
    }
  }, [surface, result, drag]);
  useEffect(() => {
    const target = arrangement.current;
    if (!surface || !target || !result.list.length) return;
    const positions = arrange(image, surface, result.list, input);
    const width = Math.max(...positions.map((p) => p.dx + p.width)),
      height = Math.max(...positions.map((p) => p.dy + p.height));
    const k = Math.min(300 / width, 680 / height);
    target.width = Math.max(1, Math.ceil(k * width));
    target.height = Math.max(1, Math.ceil(k * height));
    const ctx = target.getContext('2d')!;
    positions.forEach(({ dx, dy, width, height }, i) => {
      const b = result.list[i];
      ctx.drawImage(surface, b.x, b.y, b.width, b.height, k * dx, k * dy, k * width, k * height);
    });
  }, [surface, result, image, input]);
  function point(e: PointerEvent<HTMLCanvasElement>): [number, number] {
    const c = e.currentTarget,
      r = c.getBoundingClientRect();
    return [
      Math.round(c.width * Math.max(0, Math.min(1, (e.clientX - r.left) / r.width))),
      Math.round(c.height * Math.max(0, Math.min(1, (e.clientY - r.top) / r.height))),
    ];
  }
  function rect(e: PointerEvent<HTMLCanvasElement>) {
    const [x, y] = point(e),
      [u, v] = origin.current!;
    return { x: Math.min(x, u), y: Math.min(y, v), width: Math.abs(x - u), height: Math.abs(y - v) };
  }
  async function apply() {
    const doc = structuredClone(base),
      assets = new CreationAssets();
    const local = isLocalWorkspace();
    lock(true);
    fail('');
    try {
      const result = await splitLayer(
        doc,
        input,
        local
          ? assets
          : {
              stage: async (blob, name) => {
                const f = await upload(new File([blob], name, { type: 'image/png' }), '切片');
                return { assetId: f.id, url: f.url };
              },
            },
        surface,
      );
      const commit = (d: typeof doc) => {
        const store = useEditor.getState();
        if (!ref.current || store.present !== base) throw Error('画板已变化，请重新打开');
        store.commit(
          d,
          result.boxes.map((b) => b.elementId),
        );
      };
      if (local) await assets.accept(doc, commit);
      else commit(doc);
      close();
    } catch (e) {
      fail((e as Error).message);
      lock(false);
    } finally {
      assets.release();
    }
  }
  return (
    <Dialog
      title="拆分图片"
      wide
      onClose={() => {
        if (!busy) close();
      }}
    >
      <div className="mask-editor">
        <div className="retouch-row">
          {(['alpha', 'grid', 'boxes'] as const).map((mode, i) => (
            <button key={mode} aria-pressed={mode === input.mode} onClick={() => patch({ mode })}>
              {['透明分隔', '固定网格', '手动框选'][i]}
            </button>
          ))}
          {input.mode === 'grid' &&
            (['columns', 'rows'] as const).map((name, i) => (
              <label key={name}>
                {i ? '行' : '列'}
                <input
                  type="number"
                  value={input[name]}
                  min={1}
                  max={24}
                  onChange={(e) => patch({ [name]: +e.target.value })}
                />
              </label>
            ))}
          {input.mode === 'boxes' && <button onClick={() => change(boxes.slice(0, -1))}>撤回上个框</button>}
        </div>
        <div className="slice-comparison">
          <div className="mask-viewport">
            <canvas
              className="slice-preview"
              ref={ref}
              style={{
                width: surface ? 'min(98%, ' + (46 * surface.width) / surface.height + 'dvh)' : undefined,
                cursor: input.mode === 'boxes' ? 'crosshair' : 'default',
              }}
              onPointerDown={(e) => {
                if (!surface || input.mode !== 'boxes' || boxes.length >= 24 || !e.isPrimary) return;
                e.currentTarget.setPointerCapture(e.pointerId);
                origin.current = point(e);
              }}
              onPointerMove={(e) => {
                if (origin.current) move(rect(e));
              }}
              onPointerUp={(e) => {
                if (!origin.current) return;
                const b = rect(e);
                if (b.width && b.height) change([...boxes, b]);
                origin.current = undefined;
                move(undefined);
              }}
              onPointerCancel={() => {
                origin.current = undefined;
                move(undefined);
              }}
            />
          </div>
          {result.list.length > 0 && input.layout !== 'original' && (
            <aside>
              <small>排列预览</small>
              <canvas ref={arrangement} />
            </aside>
          )}
        </div>
        {surface && (
          <small>
            切片源 {surface.width} × {surface.height} px · 图层渲染，最长边 4096 · 原图将保留并隐藏
          </small>
        )}
        <div style={{ maxHeight: 68, overflow: 'auto', fontSize: 12 }}>
          {result.list.map((b, i) => (
            <span key={i}>
              #{i + 1} ({b.x}, {b.y}) {b.width} × {b.height}　
            </span>
          ))}
        </div>
        <ErrorBox error={error || result.warning} />
        <div className="retouch-row">
          <select
            aria-label="切片排列"
            value={input.layout}
            onChange={(e) => patch({ layout: e.target.value as Slice['layout'] })}
          >
            <option value="original">保持原位</option>
            <option value="vertical">竖排</option>
            <option value="horizontal">横排</option>
            <option value="sides">左右分置</option>
          </select>
          {input.layout !== 'original' && (
            <label>
              间距
              <input
                type="number"
                min={0}
                max={4096}
                value={input.gap}
                onChange={(e) => patch({ gap: +e.target.value })}
              />
            </label>
          )}
          <button disabled={busy} onClick={close}>
            取消
          </button>
          <button
            className="primary"
            disabled={!!result.warning || (!!error && !surface) || busy || !surface}
            onClick={apply}
          >
            {busy ? '生成中…' : '生成 ' + result.list.length + ' 个图层'}
          </button>
        </div>
      </div>
    </Dialog>
  );
}
