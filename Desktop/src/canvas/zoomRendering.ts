import { Canvas, Group } from 'fabric';

// Share a megapixel between small groups. A larger cache gets its own frame.
const refreshPixels = 1_000_000;
const settleDelay = 100;

class ZoomFrame {
  pixels = 0;
  pending = false;

  constructor(readonly moving: boolean) {}

  defer(pixels: number, ratio: number) {
    const close = ratio > 0.5 && ratio < 1.5;
    if ((this.moving && close) || (this.pixels > 0 && this.pixels + pixels > refreshPixels)) {
      this.pending = true;
      return true;
    }
    return false;
  }
}

/** Only the editor's main render pass can borrow an existing image group cache.
 * Fabric still draws the scene, controls, guides and newly exposed edges each frame. */
export class WorkspaceCanvas extends Canvas {
  private timer = 0;
  private pending = false;
  zoomFrame?: ZoomFrame;

  private prepared = new WeakSet<ImageBitmap>();
  private previews = new Set<ImageBitmap>();
  private idle = 0;

  // Chromium can defer preparing the next sampling level until the first
  // draw above quarter scale. Visit it once while idle on low-DPI displays.
  // The editor still draws the original bitmap at the exact Fabric transform.
  prepareZoom(bitmap: ImageBitmap, ctx: CanvasRenderingContext2D, width: number) {
    if (this.disposed || this.getRetinaScaling() > 1 || this.zoomFrame || this.prepared.has(bitmap) ||
        typeof requestIdleCallback !== 'function' || typeof OffscreenCanvas === 'undefined') return;
    const { a, b } = ctx.getTransform();
    if (Math.hypot(a, b) * width > bitmap.width / 4) return;
    this.prepared.add(bitmap);
    this.previews.add(bitmap);
    if (!this.idle) this.idle = requestIdleCallback(this.prepareNext);
  }

  private prepareNext = (deadline: IdleDeadline) => {
    // A gesture can start immediately after opening the document. Only use
    // spare time between input frames, one source per idle callback.
    if (this.timer && deadline.timeRemaining() < 12) {
      this.idle = requestIdleCallback(this.prepareNext);
      return;
    }
    this.idle = 0;
    const bitmap = this.previews.values().next().value;
    if (!bitmap) return;
    this.previews.delete(bitmap);
    // A newer document may already have released this source.
    if (bitmap.width) {
      try {
        const sample = new OffscreenCanvas(1, 1);
        const ctx = sample.getContext('2d');
        if (ctx) {
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(bitmap, 0, 0, bitmap.width / 2, bitmap.height / 2);
          sample.transferToImageBitmap().close();
        }
      } catch {
        // Optional optimization. A failed sample must not affect the original.
      }
    }
    if (this.previews.size) this.idle = requestIdleCallback(this.prepareNext);
  };

  override dispose() {
    if (this.idle) cancelIdleCallback(this.idle);
    this.previews.clear();
    return super.dispose();
  }

  previewZoom() {
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => {
      this.timer = 0;
      if (this.pending) this.requestRenderAll();
    }, settleDelay);
  }

  endPreview(redraw = true) {
    clearTimeout(this.timer);
    this.timer = 0;
    if (redraw && this.pending) this.requestRenderAll();
    this.pending = false;
  }

  override renderAll() {
    if (!this.timer && !this.pending) return super.renderAll();
    const frame = new ZoomFrame(!!this.timer);
    this.zoomFrame = frame;
    try {
      super.renderAll();
    } finally {
      this.zoomFrame = undefined;
    }
    this.pending = frame.pending;
    if (this.pending && !this.timer) this.requestRenderAll();
  }
}

export class ZoomImageGroup extends Group {
  override isCacheDirty(skipCanvas = false): boolean {
    const frame = this.canvas instanceof WorkspaceCanvas && this.canvas.zoomFrame;
    if (!frame || skipCanvas || this.dirty || this.group || this.clipPath ||
        !this._cacheCanvas || !this.zoomX || !this.zoomY) {
      return super.isCacheDirty(skipCanvas);
    }

    // Compare the actual DPR- and size-limited scales. Once a group hits
    // Fabric's pixel ceiling, further zooming yields almost no extra detail.
    const target = this._limitCacheSize(this._getCacheCanvasDimensions());
    if (target.zoomX === this.zoomX && target.zoomY === this.zoomY) return super.isCacheDirty();
    const ratio = Math.max(target.zoomX / this.zoomX, target.zoomY / this.zoomY);
    const pixels = target.width * target.height;
    if (frame.defer(pixels, ratio)) return false;

    // Fabric may keep the current cache during a handle drag (noScaleCache).
    // Only charge work it actually performs or the next group could starve.
    const redraw = super.isCacheDirty();
    if (redraw) frame.pixels += pixels;
    return redraw;
  }
}
