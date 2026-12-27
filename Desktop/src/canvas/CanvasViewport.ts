import type { WorkspaceCanvas } from './zoomRendering';
import { attachTrackpadGestures } from './trackpadGestures';
import {
  clampZoom,
  fitTransform,
  panTransform,
  zoomTransformAt,
  type ViewPoint,
  type ViewTransform,
} from './view-math';
/** Fabric viewportTransform is the single source of view scale/translation, never design data. */
export class CanvasViewport {
  private cleanup?: () => void;
  private notification = 0;
  private fitted?: { width: number; height: number };
  attached = false;
  constructor(
    private canvas: WorkspaceCanvas,
    private changed: (zoom: number) => void,
  ) {}
  get zoom() {
    return this.canvas.getZoom();
  }
  private apply(transform: ViewTransform) {
    if (transform.every((value, i) => value === this.canvas.viewportTransform[i])) return;
    this.canvas.setViewportTransform(transform);
    this.canvas.requestRenderAll();
    if (!this.notification)
      this.notification = requestAnimationFrame(() => {
        this.notification = 0;
        this.changed(this.zoom);
      });
  }
  zoomAt(
    value: number,
    point: ViewPoint = { x: this.canvas.width / 2, y: this.canvas.height / 2 },
    gesture = false,
  ) {
    const zoom = clampZoom(value, this.zoom);
    if (!gesture) this.canvas.endPreview();
    if (zoom !== this.zoom) {
      this.fitted = undefined;
      if (gesture) this.canvas.previewZoom();
    }
    this.apply(zoomTransformAt(this.canvas.viewportTransform, zoom, point));
  }
  pan(dx: number, dy: number) {
    this.fitted = undefined;
    this.apply(panTransform(this.canvas.viewportTransform, dx, dy));
  }
  resize(width: number, height: number) {
    width = Math.max(1, Math.round(width));
    height = Math.max(1, Math.round(height));
    if (width === this.canvas.width && height === this.canvas.height) return;
    this.canvas.endPreview();
    const dx = (width - this.canvas.width) / 2,
      dy = (height - this.canvas.height) / 2;
    this.canvas.setDimensions({ width, height });
    if (this.fitted) this.apply(fitTransform(width, height, this.fitted.width, this.fitted.height));
    else this.pan(dx, dy);
    this.canvas.calcOffset();
  }
  fit(width: number, height: number, docWidth: number, docHeight: number) {
    this.canvas.endPreview();
    if (this.attached) this.resize(width, height);
    this.fitted = { width: docWidth, height: docHeight };
    this.apply(fitTransform(width, height, docWidth, docHeight));
    return this.zoom;
  }
  attach(host: HTMLElement) {
    this.cleanup?.();
    this.attached = true;
    this.resize(host.clientWidth, host.clientHeight);
    const observer = new ResizeObserver(() => this.resize(host.clientWidth, host.clientHeight));
    observer.observe(host);
    const removeGestures = attachTrackpadGestures(host, {
      frameBatched: true,
      getZoom: () => this.zoom,
      zoomAt: (z, p) => this.zoomAt(z, p, true),
      pan: (x, y) => this.pan(x, y),
      isTextEditing: () => !!(this.canvas.getActiveObject() as unknown as { isEditing?: boolean })?.isEditing,
    });
    this.cleanup = () => {
      observer.disconnect();
      removeGestures();
      this.attached = false;
    };
  }
  dispose() {
    this.canvas.endPreview(false);
    this.cleanup?.();
    this.cleanup = undefined;
    if (this.notification) cancelAnimationFrame(this.notification);
    this.notification = 0;
  }
}
