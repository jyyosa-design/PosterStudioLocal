import { amdRenderer, glRenderer, releaseGl } from './webgl';
import { initWLibraw } from '@wasmedia/wlibraw';
import { computeAdapter, windows, kernel, releaseGpuScratch, tilePixels } from '../gpu/compute';
import { previewParameters, previewShader } from './previewGpu';
import { parameters, cpuTransfer, developCpu, developShader } from './lumen';
import { layout, sampler, type SourcePixels } from './sampling';
import { png16 } from './png16';
import type { RenderInput, DisplayResult } from './engine';
import { localAdjust, detail } from './local';
import { denoise, segment, type Resources } from './inference';
import { rawParamsSchema } from '@poster/design-schema/raw';
const neutral = rawParamsSchema.parse({});
type Job = RenderInput & { wasm: string; resources: Resources; direct?: boolean; warmOnly?: boolean };
type Sample = { key: string; pixels: Uint16Array<ArrayBuffer> };
type Source = SourcePixels & {
  sourceId: string;
  originalWidth: number;
  originalHeight: number;
  info: string;
  sensorTurns?: number;
  subject?: Uint8Array;
  sky?: Uint8Array;
  filtered?: Uint16Array;
  full?: boolean;
  draft?: Sample;
  sample?: Sample;
  visible?: Sample;
};
let cache: Source | undefined;
let warmed: Source | undefined;
let expiry: ReturnType<typeof setTimeout> | undefined;
function expireWarm() {
  warmed = undefined;
}
function keepWarm() {
  clearTimeout(expiry);
  // Discard the speculative copy after two minutes without preview activity.
  expiry = setTimeout(expireWarm, 120_000);
}
// Only the preview worker receives supersession messages. Finish small draft
// frames for smooth feedback, but yield between costly settled strips.
let superseded = false;
function checkPreview(job: Job) {
  if (superseded && job.format === 'preview' && !job.draft) throw Error('预览参数已更新');
}
const limit = (w: number, h: number) => {
  if (!w || !h || w * h > 65_000_000 || Math.max(w, h) > 16384)
    throw Error('目前支持 6500 万像素以内、单边不超过 16384 px 的照片');
};
function sensorRotation(flip: number) {
  return flip === 5 ? 3 : flip === 6 ? 1 : flip === 3 ? 2 : 0;
}
async function decode({ file, sourceId, format, wasm, full, params, metadataOnly }: Job): Promise<Source> {
  const exact = full || (!!params.aiDenoise && format !== 'thumbnail');
  if (format === 'preview' && cache?.sourceId === sourceId && (!exact || cache.full)) {
    if (warmed) keepWarm();
    return cache;
  }
  cache = undefined;
  clearTimeout(expiry);
  const available = warmed;
  warmed = undefined;
  if (format === 'preview' && exact && available?.sourceId === sourceId) return available;
  if (/\.(png|webp|jpe?g)$/i.test(file.name)) {
    const bitmap = await createImageBitmap(file);
    try {
      const { width: originalWidth, height: originalHeight } = bitmap;
      limit(originalWidth, originalHeight);
      const scale =
        format === 'thumbnail'
          ? Math.min(1, 512 / Math.max(originalWidth, originalHeight))
          : format === 'preview' && !exact
            ? Math.min(1, 2400 / Math.max(originalWidth, originalHeight))
            : 1;
      const width = Math.max(1, Math.round(originalWidth * scale)),
        height = Math.max(1, Math.round(originalHeight * scale));
      const ctx = new OffscreenCanvas(width, height).getContext('2d')!;
      ctx.drawImage(bitmap, 0, 0, width, height);
      return {
        sourceId,
        full: scale === 1,
        width,
        height,
        originalWidth,
        originalHeight,
        info: 'sRGB · 8 bit',
        channels: 4,
        data: ctx.getImageData(0, 0, width, height).data,
      };
    } finally {
      bitmap.close();
    }
  }
  const lib = await initWLibraw({ locateFile: () => wasm });
  const raw = lib.open(await file.arrayBuffer());
  try {
    const m = raw.metadata;
    limit(m.width, m.height);
    if (metadataOnly) {
      return {
        sourceId,
        info: '',
        width: m.width,
        height: m.height,
        originalWidth: m.width,
        originalHeight: m.height,
        sensorTurns: sensorRotation(m.flip),
        channels: 3,
        data: new Uint16Array(),
      };
    }
    const halfSize =
      !exact && (format === 'preview' || format === 'thumbnail') && Math.max(m.width, m.height) > 3200;
    const image = raw.decode({
      outputBps: 16,
      outputColor: 1,
      linear: true,
      useCameraWb: true,
      noAutoBright: true,
      halfSize,
    });
    try {
      const { width, height, colors } = image;
      if (image.bits !== 16 || ![1, 3, 4].includes(colors)) throw Error('不支持该 RAW 颜色格式');
      const info = [
        m.model,
        m.isoSpeed && 'ISO ' + m.isoSpeed,
        m.aperture && 'ƒ/' + m.aperture.toFixed(1),
        m.focalLength && Math.round(m.focalLength) + ' mm',
        'RAW 16 bit',
      ]
        .filter(Boolean)
        .join(' · ');
      const flipped = (m.flip & 4) !== 0;
      return {
        sourceId,
        width,
        height,
        sensorTurns: sensorRotation(m.flip),
        full: !halfSize,
        originalWidth: halfSize ? (flipped ? m.height : m.width) : width,
        originalHeight: halfSize ? (flipped ? m.width : m.height) : height,
        info,
        channels: colors,
        data: image.toUint16Array(),
      };
    } finally {
      image.free();
    }
  } finally {
    raw.close();
  }
}
const littleEndian = new Uint8Array(Uint32Array.of(1).buffer)[0] === 1;

// Read-only subarray views let CPU statistics overlap the next GPU transfer.
// Hold at most one strip, always from this frame, and flush before posting it.
function photoStats() {
  const bins = Array.from({ length: 3 }, () => new Uint32Array(128));
  const [red, green, blue] = bins;
  let visible = 0, blown = 0, black = 0;
  let pending: Uint8ClampedArray | undefined;
  function flush() {
    const data = pending;
    if (!data) return;
    pending = undefined;
    let count = 0, high = 0, low = 0;
    // Strips start at whole RGBA rows. Reuse their storage and normalize byte
    // order only on big-endian hosts.
    const pixels = new Uint32Array(data.buffer, data.byteOffset, data.byteLength / 4);
    const view = littleEndian ? undefined : new DataView(data.buffer, data.byteOffset, data.byteLength);
    for (let j = 0; j < pixels.length; j++) {
      const rgba = view ? view.getUint32(j * 4, true) : pixels[j];
      if (!(rgba >>> 24)) continue;
      const r = rgba & 255, g = (rgba >>> 8) & 255, b = (rgba >>> 16) & 255;
      count++;
      high += +(r === 255 || g === 255 || b === 255);
      low += +((rgba & 0xffffff) === 0);
      red[r >> 1]++;
      green[g >> 1]++;
      blue[b >> 1]++;
    }
    visible += count;
    blown += high;
    black += low;
  }
  return {
    flush,
    addStrip(counts: Uint32Array) {
      for (let i = 0; i < 128; i++) {
        visible += counts[i];
        red[i] += counts[i];
        green[i] += counts[128 + i];
        blue[i] += counts[256 + i];
      }
      blown += counts[384];
      black += counts[385];
    },
    push(data: Uint8ClampedArray) {
      flush();
      pending = data;
    },
    result(overlay?: number) {
      flush();
      const clipping = visible && overlay === undefined ? {
        shadowPercent: +((black / visible) * 100).toFixed(2),
        highlightPercent: +((blown / visible) * 100).toFixed(2),
      } : undefined;
      return { histogram: bins.map(bin => Array.from(bin)), clipping };
    },
  };
}

async function processPhoto(job: Job, source: Source, fallback?: string): Promise<DisplayResult> {
  const { originalWidth, originalHeight, data, info } = source;
  const { params: a, format } = job;
  if (format === 'preview') cache = source;
  checkPreview(job);
  // Scale only the visible area during interaction, keeping mask coordinates
  // in the full cropped frame. Never use this proxy for settled tiles or exports.
  const shape = layout(source, a, job.full ? 'png16' : format, job.draft ? 576 : undefined);
  let region = job.region;
  if (region && job.draft) {
    const scale = Math.min(1, 576 / Math.max(region.width, region.height));
    const fullWidth = shape.width,
      fullHeight = shape.height;
    Object.assign(shape, layout(source, a, 'preview', Math.max(fullWidth, fullHeight) * scale));
    const x = Math.floor((region.x * shape.width) / fullWidth);
    const y = Math.floor((region.y * shape.height) / fullHeight);
    region = {
      x,
      y,
      width: Math.min(shape.width - x, Math.max(1, Math.round((region.width * shape.width) / fullWidth))),
      height: Math.min(
        shape.height - y,
        Math.max(1, Math.round((region.height * shape.height) / fullHeight)),
      ),
    };
  }
  if (job.metadataOnly)
    return {
      width: 0,
      height: 0,
      originalWidth,
      originalHeight,
      info,
      blob: new Blob(),
      backend: 'CPU',
      sensorTurns: source.sensorTurns,
    };
  let subjectBox: DisplayResult['subjectBox'];
  for (const key of ['subject', 'sky'] as const) {
    if (!a.masks.some((m) => m.enabled && m.geometry.kind === key)) continue;
    const map = (source[key] ??= await segment(source, job.resources, key === 'sky', neutral));
    if (key === 'subject') {
      let x = 320,
        y = 320,
        r = 0,
        b = 0;
      for (let i = 0; i < map.length; i++)
        if (map[i] > 64) {
          const u = i % 320,
            v = Math.floor(i / 320);
          x = Math.min(x, u);
          r = Math.max(r, u + 1);
          y = Math.min(y, v);
          b = Math.max(b, v + 1);
        }
      subjectBox = [x / 320, y / 320, (r - x) / 320, (b - y) / 320];
    }
  }
  if (
    region &&
    (!job.full ||
      region.x < 0 ||
      region.y < 0 ||
      region.x + region.width > shape.width ||
      region.y + region.height > shape.height)
  )
    throw Error('细节区域超出照片范围');
  const denoised =
    a.aiDenoise && format !== 'thumbnail'
      ? (source.filtered ??= await denoise(source, job.resources, !!job.cpu))
      : undefined;
  checkPreview(job);
  // Axis overlap tables can span the entire sensor. Build them only on a cache miss.
  let sample: ReturnType<typeof sampler> | undefined;
  let filtered: ReturnType<typeof sampler> | undefined;
  function read(y: number, rows: number) {
    sample ??= sampler(source, shape, region, job.draft);
    const values = sample(y, rows);
    if (denoised) filtered ??= sampler({ ...source, data: denoised }, shape, region, job.draft);
    if (filtered) {
      const reduced = filtered(y, rows),
        mix = a.aiDenoise / 100;
      for (let i = 0; i < values.length; i++)
        values[i] = Math.round(values[i] * (1 - mix) + reduced[i] * mix);
    }
    return values;
  }
  const { width, height } = region ?? shape;
  const encoder = format === 'png16' ? png16(width, height) : null;
  const frame = job.direct && format === 'preview' ? new ImageData(width, height) : undefined;
  const canvas = encoder || frame ? undefined : new OffscreenCanvas(width, height),
    ctx = canvas?.getContext('2d');
  if (!encoder && !frame && !ctx) throw Error('画布过大，请使用 16 位 PNG');
  const table = parameters(a);
  const analysis = format === 'preview' && !region ? photoStats() : undefined;
  const border = a.denoise || a.colorNoise || a.sharpness ? 1 : 0;
  let local: ReturnType<typeof previewParameters>;
  let counters: Uint32Array<ArrayBuffer> | undefined;
  let gl: ReturnType<typeof glRenderer> | undefined;
  let gpu: Awaited<ReturnType<typeof kernel>> | undefined;
  if (!job.cpu && format !== 'thumbnail')
    try {
      const adapter = job.webgl ? undefined : await computeAdapter().catch(() => null);
      const vendor = adapter?.info?.vendor;
      const useGL = job.webgl || (windows && (vendor === 'amd' || (!vendor && amdRenderer())));
      if (!adapter && !useGL) throw Error('当前环境未提供 WebGPU');
      const histogram = !!analysis && windows && vendor === 'nvidia';
      if (!encoder) local = previewParameters(a, shape, width, region?.x ?? 0,
        originalWidth / originalHeight, job.overlay, histogram);
      if (histogram && local) counters = new Uint32Array(386);
      if (useGL) gl = glRenderer();
      else gpu = await kernel(developShader, local ? previewShader(histogram) : undefined);
    } catch (e) {
      fallback = String(e);
    }
  // Device acquisition and compilation can outlive a slider change. Avoid
  // sampling the entire obsolete frame before the first strip checks again.
  checkPreview(job);
  const accelerated = !!(gpu || gl) && !!local;
  const transfer = gpu || gl ? undefined : cpuTransfer(table, width * height);
  const interruptible = format === 'preview' && !job.draft;
  const lines = Math.floor((interruptible && !accelerated ? 262144 : tilePixels) / width) - 2 * border;
  const is8 = data instanceof Uint8ClampedArray;
  // Keep one ungraded sample per view. A small visible tile costs at most
  // 8 MiB. Large views and exports always sample the original strip by strip.
  let tile: (row: number, count: number) => Uint16Array<ArrayBuffer>;
  const cacheVisible = region && width * height <= tilePixels;
  if (format === 'preview' && (!job.full || job.draft || cacheVisible)) {
    const slot = job.draft ? 'draft' : job.full ? 'visible' : 'sample';
    // Keep the original fit proxy when the first zoom promotes the sensor
    // decode to full size. Its pixels precede every adjustment except AI NR.
    const key =
      slot === 'sample' && !is8 && !a.aiDenoise
        ? JSON.stringify([a.crop, a.turns, width, height])
        : JSON.stringify([shape, region, a.aiDenoise]);
    if (source[slot]?.key !== key) source[slot] = { key, pixels: read(0, height) };
    const pixels = source[slot].pixels;
    tile = (row, count) =>
      gpu || gl
        ? pixels.subarray(row * width * 4, (row + count) * width * 4)
        : pixels.slice(row * width * 4, (row + count) * width * 4);
  } else tile = read;
  for (let y = 0; y < height; y += lines) {
    if (interruptible && !gpu && y) await new Promise((resolve) => setTimeout(resolve, 0));
    checkPreview(job);
    const rows = Math.min(lines, height - y);
    const start = Math.max(0, y - border),
      count = Math.min(y + rows + border, height) - start;
    let pixels = tile(start, count);
    const offset = y * width * 4;
    const target = frame?.data.subarray(offset, offset + rows * width * 4);
    let rgba: Uint8ClampedArray<ArrayBuffer> | undefined;
    if (gpu || gl) {
      try {
        if (gl) {
          if (local) rgba = target ?? new Uint8ClampedArray(rows * width * 4);
          pixels = gl(pixels, table, width, local?.(start + (region?.y ?? 0)), rgba, y - start) ?? pixels;
        } else if (gpu && local) {
          rgba = target ?? new Uint8ClampedArray(rows * width * 4);
          const pending = gpu(pixels, table, width * count, local(start + (region?.y ?? 0), (y - start) * width, rows * width),
            rgba, (y - start) * width * 4, job.draft, counters);
          analysis?.flush();
          await pending;
        } else if (gpu) {
          pixels = new Uint16Array((await gpu(pixels, table, width * count)).buffer);
        }
      } catch (e) {
        // A single image must use one backend throughout, including after device loss.
        if (gl) releaseGl();
        if (encoder) await encoder.cancel();
        if (canvas) canvas.height = 1;
        return processPhoto({ ...job, cpu: true }, source, String(e));
      }
    }
    checkPreview(job);
    if (!rgba) {
      if (!gpu && !gl) developCpu(pixels, table, transfer);
      if (border)
        pixels = detail(pixels, width, a).subarray((y - start) * width * 4, (y - start + rows) * width * 4);
      if (a.masks.length)
        localAdjust(pixels, a, {
          width,
          height: shape.height,
          fullWidth: shape.width,
          left: region?.x,
          row: y + (region?.y ?? 0),
          aspect: originalWidth / originalHeight,
          subject: source.subject,
          sky: source.sky,
          overlay: job.overlay,
        });
      if (encoder) {
        await encoder.rows(pixels);
        continue;
      }
      rgba = target ?? new Uint8ClampedArray(pixels.length);
      for (let j = 0; j < pixels.length; j++) rgba[j] = pixels[j] / 257;
    }
    if (gpu && counters) analysis?.addStrip(counters);
    else analysis?.push(rgba);
    if (!frame) ctx!.putImageData(new ImageData(rgba, width, rows), 0, y);
  }
  let thumbnail: ArrayBuffer | undefined;
  if (analysis && !job.draft && job.overlay === undefined && !job.compare) {
    const scale = Math.min(1, 480 / Math.max(width, height));
    const t = new OffscreenCanvas(
      Math.max(1, Math.round(width * scale)),
      Math.max(1, Math.round(height * scale)),
    );
    const c = t.getContext('2d', { willReadFrequently: true })!;
    c.imageSmoothingQuality = 'high';
    const copying = frame && createImageBitmap(frame);
    analysis.flush();
    const bitmap = await copying;
    try {
      checkPreview(job);
      c.drawImage(bitmap ?? canvas!, 0, 0, t.width, t.height);
    } finally {
      bitmap?.close();
    }
    thumbnail = await (await t.convertToBlob({ type: 'image/jpeg', quality: 0.8 })).arrayBuffer();
    // The JPEG owns its bytes. Drop the temporary canvas backing store now.
    t.width = 0;
  }
  const stats = {
    width, height, originalWidth, originalHeight, info,
    ...analysis?.result(job.overlay),
    halfSize: !is8 && !source.full,
    acceleratedDetail: accelerated,
    sensorTurns: source.sensorTurns,
    subjectBox,
    thumbnail,
    gpuHistogram: !!gpu && !!counters,
    backend: gl ? ('WebGL 2' as const) : gpu ? ('WebGPU' as const) : ('CPU' as const),
    fallback,
  };
  if (frame) return { ...stats, frame };
  let blob = encoder
    ? await encoder.finish()
    : await canvas!.convertToBlob({
        type:
          format === 'jpeg' ||
          format === 'thumbnail' ||
          (format === 'preview' && !is8 && (!job.full || job.draft))
            ? 'image/jpeg'
            : 'image/png',
        quality: job.draft ? 0.9 : 0.97,
      });
  if (format === 'design' && blob.size > 19_900_000) {
    blob = await canvas!.convertToBlob({ type: 'image/webp', quality: 0.96 });
    if (blob.size > 19_900_000) throw Error('设计图超过素材限制，请缩小裁切范围或单独导出');
  }
  return { ...stats, blob };
}
self.onmessage = async ({ data }: MessageEvent<Job | { idle: true } | { supersede: true } | { warmed: Source }>) => {
  // The engine serializes idle notifications with render requests.
  if ('idle' in data) {
    releaseGl();
    return releaseGpuScratch();
  }
  if ('supersede' in data) {
    superseded = true;
    return;
  }
  if ('warmed' in data) {
    if (cache?.sourceId === data.warmed.sourceId && !cache.full && data.warmed.full) {
      warmed = data.warmed;
      keepWarm();
    }
    return;
  }
  superseded = false;
  try {
    const fit = data.format === 'preview' && cache?.sourceId === data.sourceId ? cache.sample : undefined;
    const source = await decode(data);
    source.sample ??= fit;
    if (data.warmOnly) {
      self.postMessage({ warmed: source }, { transfer: [source.data.buffer] });
      return;
    }
    const result = await processPhoto(data, source);
    if (data.compare) {
      const before = await processPhoto(
        {
          ...data,
          params: { ...data.compare, crop: data.params.crop, turns: data.params.turns },
          overlay: undefined,
        },
        source,
      );
      if ('frame' in result && 'frame' in before) result.before = before.frame;
      else if ('blob' in result && 'blob' in before) result.before = before.blob;
    }
    if (!data.params.aiDenoise && !data.compare?.aiDenoise) source.filtered = undefined;
    const transfer: Transferable[] = [];
    if ('frame' in result) {
      transfer.push(result.frame.data.buffer);
      if (result.before) transfer.push(result.before.data.buffer);
    }
    if (result.thumbnail) transfer.push(result.thumbnail);
    self.postMessage(result, { transfer });
  } catch (e) {
    self.postMessage({ error: '照片处理失败 · ' + (e instanceof Error ? e.message : '请检查文件格式') });
  }
};
