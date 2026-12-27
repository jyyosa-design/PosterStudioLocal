import { StaticCanvas } from 'fabric';
import type { DesignElement } from '@poster/design-schema';
import { ensureFonts, objectFor } from './PosterCanvas';

export type Region = { x: number; y: number; width: number; height: number };
export async function sampleLayer(e: DesignElement, limit = 360, region?: Region, preserveOpacity = false) {
  const { x, y, width, height } = region ?? { x: 0, y: 0, width: 1, height: 1 };
  const scale = Math.min(1, limit / Math.max(e.width * width, e.height * height));
  const canvas = document.createElement('canvas');
  const stage = new StaticCanvas(canvas, {
    width: Math.max(1, Math.round(e.width * width * scale)),
    height: Math.max(1, Math.round(e.height * height * scale)),
    enableRetinaScaling: false,
    renderOnAddRemove: false,
  });
  try {
    await ensureFonts({ elements: [e] });
    const o = await objectFor(
      { ...e, x: 0, y: 0, rotation: 0, blendMode: 'normal', opacity: preserveOpacity ? e.opacity : 1, visible: true },
      scale,
      undefined,
      12_000_000,
      region ? {
        x: Math.floor(x*e.width), y: Math.floor(y*e.height),
        width: Math.ceil(width*e.width)+1, height: Math.ceil(height*e.height)+1,
      } : undefined,
    );
    stage.setViewportTransform([scale, 0, 0, scale, -x * e.width * scale, -y * e.height * scale]);
    stage.add(o);
    stage.renderAll();
    const result = document.createElement('canvas');
    result.width = canvas.width;
    result.height = canvas.height;
    result.getContext('2d', { willReadFrequently: true })!.drawImage(canvas, 0, 0);
    return result;
  } finally {
    await stage.dispose();
  }
}

export function statistics(data: Uint8ClampedArray) {
  const hist = Array.from({ length: 4 }, () => Array<number>(256).fill(0));
  const sum = [0, 0, 0, 0];
  let count = 0;
  for (let i = 0; i < data.length; i += 4) {
    const alpha = data[i + 3] / 255;
    if (!alpha) continue;
    const lum = Math.round(0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]);
    count += alpha;
    for (let k = 0; k < 4; k++) {
      const v = k === 3 ? lum : data[i + k];
      hist[k][v] += alpha;
      sum[k] += alpha * v;
    }
  }
  function percentile(p: number) {
    let n = 0;
    return count ? hist[3].findIndex((v) => (n += v) >= count * p) : null;
  }
  return {
    hist,
    coverage: (count * 4) / data.length,
    mean: sum.map((v) => (count ? Math.round(v / count) : null)),
    blackClip: count ? hist[3][0] / count : 0,
    whiteClip: count ? hist[3][255] / count : 0,
    percentiles: [percentile(0.05), percentile(0.5), percentile(0.95)],
  };
}
export function analyze(canvas: HTMLCanvasElement) {
  return statistics(canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data);
}
