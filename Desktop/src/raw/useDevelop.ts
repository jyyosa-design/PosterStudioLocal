import { useEffect, useRef, useState } from 'react';
import type { RawParams } from '@poster/design-schema';
import { message } from '../services/api';
import {
  browserEngine,
  type EngineFactory,
  type RenderInput,
  type DisplayResult,
  type PreviewRegion,
} from './engine';

type Job = Pick<RenderInput, 'params' | 'overlay' | 'compare' | 'draft' | 'region'> & {
  refreshBase?: boolean;
};
type Output = { request: RenderInput; result: DisplayResult };

// One interactive renderer per photo and at most one queued job. Interactive
// frames can paint while dragging but are never used for export, MCP or thumbnails.
export function useDevelop(
  id: string,
  params: RawParams,
  mode: 'auto' | 'cpu' | 'webgl',
  file: (id: string) => Promise<File>,
  engine: EngineFactory = browserEngine,
  region?: PreviewRegion,
  overlay?: number,
  compare?: RawParams,
) {
  const [output, set] = useState<Output>();
  const [detail, setDetail] = useState<Output>();
  const [progress, report] = useState<number>();
  const [restart, reset] = useState(0);
  const [detailError, warn] = useState('');
  const [error, fail] = useState('');
  const send = useRef<(a: Job) => void>(() => {});
  const last = useRef<Job | undefined>(undefined);
  useEffect(() => {
    set(undefined);
    setDetail(undefined);
    last.current = undefined;
    report(undefined);
    fail('');
    if (!id) return;
    const renderer = engine();
    let live = true,
      running = false,
      pending: Job | undefined;
    const original = file(id);
    async function pump() {
      if (running || !pending || !live) return;
      running = true;
      const { refreshBase, ...next } = pending;
      pending = undefined;
      fail('');
      try {
        const request: RenderInput = {
          sourceId: id,
          file: await original,
          ...next,
          full: !!next.region,
          cpu: mode === 'cpu',
          webgl: mode === 'webgl',
          format: 'preview',
        };
        if (!live || (pending && !next.draft)) return;
        const onProgress = (v: number) => {
          if (live) report(v);
        };
        const result = renderer.renderPreview
          ? await renderer.renderPreview(request, onProgress)
          : await renderer.render(request, onProgress);
        if (live && (!pending || next.draft)) {
          if (next.region) setDetail({ request, result });
          else set({ request, result });
        }
      } catch (e) {
        if (live && !pending && !next.draft) {
          if (next.region) warn('原尺寸细节暂时不可用 · ' + message(e));
          else fail(message(e));
        }
      } finally {
        if (live) report(undefined);
        if (live && !pending && refreshBase) pending = { ...next, region: undefined };
        running = false;
        void pump();
      }
    }
    send.current = (a) => {
      if (running && !pending) renderer.supersedePreview?.();
      pending = a;
      void pump();
    };
    return () => {
      live = false;
      renderer.close();
      send.current = () => {};
    };
  }, [id, mode, file, engine, restart]);
  const current = output?.request.sourceId === id ? output : undefined;
  const matches = (r: RenderInput) =>
    r.sourceId === id &&
    r.params === params &&
    r.overlay === overlay &&
    r.compare === compare &&
    r.cpu === (mode === 'cpu') && r.webgl === (mode === 'webgl') &&
    !r.draft;
  const ready = current && matches(current.request) && !error ? current.result : undefined;
  const baseReady = useRef(false);
  baseReady.current = !!ready;
  useEffect(() => {
    if (!id) return;
    const previous = last.current;
    const sameGeometry =
      previous &&
      previous.params.turns === params.turns &&
      previous.params.crop.every((n, i) => n === params.crop[i]);
    const focus = sameGeometry ? region : undefined;
    const next = { params, overlay, compare, region: focus, refreshBase: !!focus && !baseReady.current };
    last.current = next;
    warn('');
    if (!focus) setDetail(undefined);
    if (
      previous &&
      previous.params !== params &&
      !compare &&
      params.aiDenoise === previous.params.aiDenoise
    ) {
      send.current({ ...next, draft: true, refreshBase: false });
      const timer = setTimeout(() => send.current(next), 90);
      return () => clearTimeout(timer);
    }
    if (!previous || focus || !baseReady.current) send.current(next);
  }, [id, mode, file, params, engine, overlay, compare, region, restart]);
  const tile =
    detail &&
    region &&
    detail.request.region === region &&
    detail.request.compare === compare &&
    detail.request.overlay === overlay &&
    detail.request.sourceId === id
      ? detail.result
      : undefined;
  const refined = !!tile && !!detail && matches(detail.request);
  return {
    progress,
    cancel: () => reset((v) => v + 1),
    error: error || detailError,
    result: current?.result,
    ready,
    tile,
    refined,
  };
}
