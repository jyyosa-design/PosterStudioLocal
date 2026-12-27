import type { PortraitFace } from '@poster/design-schema';
import { faceResources } from '../services/offline';
const clamp = (n: number) => Math.min(1, Math.max(0, Math.round(n * 1e6) / 1e6));

// Center-first search. A head in a full-length environmental portrait can occupy
// less than 5% of the image width, too small for the detector's input tensor.
function windows(span: number, side: number) {
  const n = Math.ceil((span - side) / (0.62 * side));
  return Array.from({ length: n + 1 }, (_, i) => Math.round(((span - side) * i) / (n || 1))).sort(
    (a, b) => Math.abs(a - (span - side) / 2) - Math.abs(b - (span - side) / 2),
  );
}
export async function detectFace(
  image: HTMLImageElement,
  signal: AbortSignal,
): Promise<PortraitFace | undefined> {
  const { FaceLandmarker } = await import('@mediapipe/tasks-vision');
  const { model, ...files } = faceResources;
  const res = await fetch(model, { signal });
  if (!res.ok) throw Error('人脸模型不可用');
  const task = await FaceLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetBuffer: new Uint8Array(await res.arrayBuffer()) },
    runningMode: 'IMAGE',
    numFaces: 1,
    minFaceDetectionConfidence: 0.48,
    minFacePresenceConfidence: 0.5,
  });
  const w = image.naturalWidth,
    h = image.naturalHeight,
    c = document.createElement('canvas');
  const ctx = c.getContext('2d')!;
  try {
    let count = 0;
    for (const size of [Math.max(w, h), Math.min(w, h) * 0.57, Math.min(w, h) * 0.3]) {
      const sw = Math.min(w, size),
        sh = Math.min(h, size);
      c.width = Math.max(1, Math.round((720 * sw) / size));
      c.height = Math.max(1, Math.round((720 * sh) / size));
      for (const y of windows(h, sh))
        for (const x of windows(w, sw)) {
          if (++count > 70) return;
          await new Promise((resolve) => setTimeout(resolve, 0));
          signal.throwIfAborted();
          ctx.drawImage(image, x, y, sw, sh, 0, 0, c.width, c.height);
          const f = task.detect(c).faceLandmarks[0];
          if (!f || f.length < 478) continue;
          const poly = (...ids: number[]) =>
            ids.map((i): [number, number] => [clamp((x + f[i].x * sw) / w), clamp((y + f[i].y * sh) / h)]);
          const oval = poly(
            10,
            338,
            297,
            332,
            284,
            251,
            389,
            356,
            454,
            323,
            361,
            288,
            397,
            365,
            379,
            378,
            400,
            377,
            152,
            148,
            176,
            149,
            150,
            136,
            172,
            58,
            132,
            93,
            234,
            127,
            162,
            21,
            54,
            103,
            67,
            109,
          );
          const xs = oval.map((p) => p[0]),
            ys = oval.map((p) => p[1]),
            l = Math.min(...xs),
            t = Math.min(...ys);
          const width = Math.max(...xs) - l,
            height = Math.max(...ys) - t;
          if (width < 0.001 || height < 0.001) continue;
          return {
            box: [l, t, width, height],
            regions: {
              oval,
              eyes: [
                poly(33, 246, 161, 160, 159, 158, 157, 173, 133, 155, 154, 153, 145, 144, 163, 7),
                poly(362, 398, 384, 385, 386, 387, 388, 466, 263, 249, 390, 373, 374, 380, 381, 382),
              ],
              brows: [
                poly(70, 63, 105, 66, 107, 55, 65, 52, 53, 46),
                poly(336, 296, 334, 293, 300, 276, 283, 282, 295, 285),
              ],
              irises: [poly(469, 470, 471, 472), poly(474, 475, 476, 477)],
              lips: poly(
                61,
                185,
                40,
                39,
                37,
                0,
                267,
                269,
                270,
                409,
                291,
                375,
                321,
                405,
                314,
                17,
                84,
                181,
                91,
                146,
              ),
            },
          };
        }
    }
  } finally {
    task.close();
  }
}
