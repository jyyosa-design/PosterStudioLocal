import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { type DesignDocument, type DesignElement } from '@poster/design-schema';
import { Scan, ZoomIn, ZoomOut } from 'lucide-react';
import { exportPoster } from '../canvas/PosterCanvas';
import { message } from '../services/api';
import { ErrorBox, Spinner } from '../components/ui';

function Raster({
  design,
  caption,
  ready,
}: {
  design: DesignDocument;
  caption: string;
  ready?: (d: DesignDocument) => void;
}) {
  const [url, setUrl] = useState<{ doc: DesignDocument; src: string }>();
  const [err, setErr] = useState('');
  useEffect(
    () => () => {
      if (url) URL.revokeObjectURL(url.src);
    },
    [url],
  );
  useEffect(() => {
    let live = true;
    setErr('');
    const timer = setTimeout(async () => {
      try {
        const blob = await exportPoster(
          design,
          'png',
          Math.min(1, 1800 / Math.max(design.canvas.width, design.canvas.height)),
        );
        if (live) {
          setUrl({ doc: design, src: URL.createObjectURL(blob) });
        }
      } catch (e) {
        if (live) setErr(message(e));
      }
    }, 90);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [design]);
  if (err) return <ErrorBox error={err} />;
  if (!url) return <Spinner />;
  return (
    <img
      draggable={false}
      alt={caption}
      src={url.src}
      onLoad={() => ready?.(url.doc)}
      onError={() => setErr('预览加载失败，请重试')}
    />
  );
}
function Bounds({
  elements,
  ids,
  width,
  height,
}: {
  elements: DesignElement[];
  ids: string[];
  width: number;
  height: number;
}) {
  return (
    <>
      {elements.map((e) => (
        <div
          key={e.id}
          className={'preview-bounds' + (ids.includes(e.id) ? ' changed' : '')}
          style={{
            left: (e.x / width) * 100 + '%',
            top: (e.y / height) * 100 + '%',
            width: (e.width / width) * 100 + '%',
            height: (e.height / height) * 100 + '%',
            transform: 'rotate(' + e.rotation + 'deg)',
          }}
        >
          {e.children && (
            <Bounds
              elements={e.children}
              ids={ids}
              width={e.intrinsicWidth ?? e.width}
              height={e.intrinsicHeight ?? e.height}
            />
          )}
        </div>
      ))}
    </>
  );
}
export function ProposalPreview({
  host,
  base,
  design,
  ids,
  ready,
}: {
  host: HTMLElement;
  base: DesignDocument;
  design: DesignDocument;
  ids: string[];
  ready: (d: DesignDocument) => void;
}) {
  const [view, setView] = useState<'before' | 'after' | 'compare'>('after'),
    [split, setSplit] = useState(50),
    [marks, setMarks] = useState(false),
    [zoom, setZoom] = useState(1);
  const [size, setSize] = useState({ w: host.clientWidth, h: host.clientHeight });
  useEffect(() => {
    const resize = new ResizeObserver(() => setSize({ w: host.clientWidth, h: host.clientHeight }));
    resize.observe(host);
    return () => resize.disconnect();
  }, [host]);
  const before = view==='before', compare=view==='compare';
  useEffect(() => setView(v=>v==='before' && design!==base ? 'after' : v), [base,design]);
  const { width, height } = base.canvas;
  const z = Math.min((size.w - 32) / width, (size.h - 72) / height) * zoom;
  return createPortal(
    <section
      className="proposal-preview"
      aria-label="画布方案预览"
      onContextMenu={(e) => e.stopPropagation()}
    >
      <div className="preview-bar">
        <button aria-pressed={before} onClick={() => setView('before')}>
          原稿
        </button>
        <button aria-pressed={view==='after'} onClick={() => setView('after')}>
          修改后
        </button>
        <button aria-pressed={compare} onClick={() => setView('compare')}>滑动对比</button>
        <button
          aria-label="标出修改图层"
          title="标出修改图层"
          aria-pressed={marks}
          onClick={() => setMarks(!marks)}
        >
          <Scan size={15} />
        </button>
        <button aria-label="缩小预览" disabled={zoom === 1} onClick={() => setZoom(zoom - 1)}>
          <ZoomOut size={15} />
        </button>
        <button aria-label="放大预览" disabled={zoom >= 4} onClick={() => setZoom(zoom + 1)}>
          <ZoomIn size={15} />
        </button>
      </div>
      <div className="proposal-scroll">
        <div
          style={{ width: Math.max(1, Math.round(width * z)), height: Math.max(1, Math.round(height * z)) }}
          className="preview-paper"
        >
          <div hidden={view==='after' && design!==base} style={{clipPath:compare && design!==base?'inset(0 '+(100-split)+'% 0 0)':undefined}}>
            <Raster design={base} caption="原稿" />
          </div>
          <div hidden={before || design===base} style={{clipPath:compare?'inset(0 0 0 '+split+'%)':undefined}}>
            {base!==design &&
              <Raster design={design} caption="选中修改" ready={ready} />}
          </div>
          {compare && <>
            <i className="comparison-divider" style={{left:split+'%'}} />
            <input className="comparison-slider" type="range" min="0" max="100" value={split}
              aria-label="原稿与修改后分界" aria-valuetext={'左侧原稿 '+split+'%，右侧修改后 '+(100-split)+'%'}
              onChange={event=>setSplit(Number(event.target.value))} />
          </>}
          {marks && (
            <Bounds elements={(before ? base : design).elements} width={width} height={height} ids={ids} />
          )}
        </div>
      </div>
    </section>,
    host,
  );
}
