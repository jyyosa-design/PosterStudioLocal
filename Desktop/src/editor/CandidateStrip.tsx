import { useEffect, useMemo, useState } from 'react';
import type { DesignDocument } from '@poster/design-schema';
import { exportPoster } from '../canvas/PosterCanvas';
import { boardTree, bounds } from './boardReview';

type Item = { title: string; design: DesignDocument; ids: string[] };

// Use the union of old and new locations across all candidates. A single
// viewport keeps the artwork stationary when comparing small local changes.
export function previewArea(base: DesignDocument, items: Item[]) {
  const { width: w, height: h } = base.canvas;
  const first = boardTree(base.elements);
  let left = w,
    top = h,
    right = 0,
    bottom = 0;
  for (const item of items) {
    if (JSON.stringify(item.design.canvas) !== JSON.stringify(base.canvas)) return;
    const next = boardTree(item.design.elements);
    for (const id of item.ids) {
      for (const node of [first.get(id), next.get(id)]) {
        if (!node?.visible) continue;
        const [x, y, width, height] = bounds(node.matrix, node.el);
        left = Math.min(left, x);
        right = Math.max(right, x + width);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y + height);
      }
    }
  }
  if (right <= left || bottom <= top || right <= 0 || bottom <= 0 || left >= w || top >= h) return;
  const pad = Math.max(12, Math.max(right - left, bottom - top) * 0.24);
  const x = Math.max(0, Math.floor(left - pad)),
    y = Math.max(0, Math.floor(top - pad));
  const width = Math.min(w, Math.ceil(right + pad)) - x,
    height = Math.min(h, Math.ceil(bottom + pad)) - y;
  if (width * height < 0.42 * w * h) return { x, y, width, height };
}

export function CandidateStrip({
  base,
  items,
  index,
  choose,
}: {
  base: DesignDocument;
  items: Item[];
  index: number;
  choose: (i: number) => void;
}) {
  const area = useMemo(() => previewArea(base, items), [base, items]);
  const [images, setImages] = useState<string[]>([]);
  useEffect(() => {
    let live = true;
    const urls: string[] = [];
    setImages([]);
    const size = area ?? base.canvas;
    async function paint() {
      for (const [i, item] of items.entries()) {
        try {
          const blob = await exportPoster(
            item.design,
            'png',
            Math.min(1, 400 / Math.max(size.width, size.height)),
            false,
            1,
            area,
          );
          if (!live) return;
          urls[i] = URL.createObjectURL(blob);
          setImages([...urls]);
        } catch {
          if (!live) return;
        }
      }
    }
    const timer = setTimeout(() => void paint(), 90);
    return () => {
      clearTimeout(timer);
      live = false;
      urls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [items, area, base]);
  return (
    <>
      <h3 className="m3-results">
        <span>已收到 {items.length} 个方案</span>
        <small>{area ? '局部对比' : '整板预览'}</small>
      </h3>
      <div
        className="assistant-tabs m3-cards"
        role="group"
        aria-label="候选方案"
        onKeyDown={(event) => {
          if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
          event.preventDefault();
          const i = (index + (event.key === 'ArrowLeft' ? -1 : 1) + items.length) % items.length;
          choose(i);
          event.currentTarget.querySelectorAll('button')[i]?.focus();
        }}
      >
        {items.map((c, i) => (
          <button key={i} title={c.title} aria-pressed={index === i} onClick={() => choose(i)}>
            <span>{images[i] ? <img src={images[i]} alt="" /> : i + 1}</span>
            <b>{c.title}</b>
          </button>
        ))}
      </div>
    </>
  );
}
