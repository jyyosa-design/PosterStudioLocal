import { useLayoutEffect, useRef, useState, type MouseEvent } from 'react';
import type { RawParams } from '@poster/design-schema';
import { attachTrackpadGestures } from '../canvas/trackpadGestures';
import { layout } from './sampling';
import type { PreviewRegion, DisplayResult } from './engine';

// All overlay geometry lives in the rotated, cropped original's pixel space.
// Panning and zooming update one compositor transform; no React work per wheel event.
export function useRawViewport(
  id: string,
  params: RawParams,
  result: DisplayResult | undefined,
  setRegion: (r?: PreviewRegion) => void,
) {
  const frame = useRef<HTMLDivElement>(null);
  const meter = useRef<HTMLOutputElement>(null);
  const [zoomed, markZoomed] = useState(false);
  const toggle = useRef<(event?: MouseEvent) => void>(() => {});
  const { width, height } = result
    ? layout({ width: result.originalWidth, height: result.originalHeight }, params, 'png16')
    : { width: 0, height: 0 };
  useLayoutEffect(() => {
    markZoomed(false);
    setRegion(undefined);
    if (!frame.current?.parentElement || !width || !height) return;
    const el = frame.current;
    const host = el.parentElement!;
    let fit = 1,
      scale = 1,
      x = 0,
      y = 0,
      w = 0,
      h = 0,
      fitted = true,
      raf = 0,
      timer = 0;
    const constrain = (pos: number, size: number, viewport: number) =>
      size <= viewport ? (viewport - size) / 2 : Math.max(viewport - size, Math.min(0, pos));
    function refine() {
      // Request a little beyond the screen so the detail filter sees its neighbours.
      const left = Math.max(0, Math.floor(-x / scale) - 48),
        top = Math.max(0, Math.floor(-y / scale) - 48);
      const rw = Math.min(width, Math.ceil((w - x) / scale) + 48) - left;
      const rh = Math.min(height, Math.ceil((h - y) / scale) + 48) - top;
      if (fitted || (scale < 1 && (Math.max(width, height) * scale <= 1920 || rw * rh > 4000000)))
        setRegion(undefined);
      else setRegion({ x: left, y: top, width: rw, height: rh });
    }
    function paint() {
      raf = 0;
      el.style.setProperty('--raw-inverse', String(1 / scale));
      el.style.transform = 'translate3d(' + x + 'px,' + y + 'px,0) scale(' + scale + ')';
      if (meter.current) meter.current.value = +(scale * 100).toFixed(1) + '%';
    }
    function update() {
      x = constrain(x, width * scale, w);
      y = constrain(y, height * scale, h);
      if (!raf) raf = requestAnimationFrame(paint);
      clearTimeout(timer);
      timer = window.setTimeout(refine, 90);
    }
    function resize() {
      const nw = host.clientWidth,
        nh = host.clientHeight;
      fit = Math.min(1, Math.max(1, nw - 36) / width, Math.max(1, nh - 36) / height);
      x += (nw - w) / 2;
      y += (nh - h) / 2;
      w = nw;
      h = nh;
      if (fitted) scale = fit;
      else scale = Math.max(fit, scale);
      update();
    }
    function zoomAt(value: number, point: { x: number; y: number }, forceActual = false) {
      const next = Math.min(3, Math.max(fit, value));
      if (next === scale && !forceActual && fitted) return;
      const ratio = next / scale;
      x = point.x - (point.x - x) * ratio;
      y = point.y - (point.y - y) * ratio;
      scale = next;
      const reset = scale === fit && !forceActual;
      if (reset !== fitted) {
        fitted = reset;
        markZoomed(!reset);
      }
      if (reset) setRegion(undefined);
      update();
    }
    resize();
    cancelAnimationFrame(raf);
    paint();
    const observer = new ResizeObserver(resize);
    observer.observe(host);
    const detach = attachTrackpadGestures(host, {
      getZoom: () => scale,
      zoomAt,
      pan: (dx, dy) => {
        if (!fitted) {
          x += dx;
          y += dy;
          update();
        }
      },
      isTextEditing: () => false,
    });
    toggle.current = (event) => {
      const box = host.getBoundingClientRect();
      zoomAt(
        fitted ? 1 : fit,
        event ? { x: event.clientX - box.left, y: event.clientY - box.top } : { x: w / 2, y: h / 2 },
        fitted,
      );
      // A fixed zoom button or double-click has no gesture stream to debounce.
      clearTimeout(timer);
      refine();
    };
    return () => {
      detach();
      observer.disconnect();
      clearTimeout(timer);
      cancelAnimationFrame(raf);
      toggle.current = () => {};
    };
  }, [id, width, height, params.turns, setRegion]);
  return { frame, meter, zoomed, toggle, width, height };
}
