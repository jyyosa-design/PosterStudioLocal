import type { DesignElement } from '@poster/design-schema';
import { imageRect } from '../canvas/imageRect';

type FrameReport = {
  elementId: string;
  source: number[];
  frame: number[];
};
type Edges = {left: number; right: number; top: number; bottom: number};

// Frame geometry only. Transparent pixels in the file still require visual inspection.
export function imagePlacement(elements: DesignElement[], changed: Set<string>) {
  const imageGaps: (FrameReport & {gaps: Edges; hint: string})[] = [];
  const imageCrops: (FrameReport & {cropped: Edges; hint: string})[] = [];
  for (const e of elements) {
    if (!changed.has(e.id) || e.type !== 'image' || !e.visible || e.rotation ||
        !e.intrinsicWidth || !e.intrinsicHeight) continue;
    const rect = imageRect(e, {naturalWidth: e.intrinsicWidth, naturalHeight: e.intrinsicHeight});
    const cover = e.fit === 'cover';
    const pixels = (n: number) => Math.max(0, Math.round(cover ? -n : n));
    const edges = {
      left: pixels(rect.x), right: pixels(e.width - rect.width - rect.x),
      top: pixels(rect.y), bottom: pixels(e.height - rect.height - rect.y),
    };
    if (!Object.values(edges).some(Boolean)) continue;
    const frame = {elementId: e.id, source: [e.intrinsicWidth, e.intrinsicHeight], frame: [e.width, e.height]};
    if (cover) {
      imageCrops.push({...frame, cropped: edges,
        hint: '裁切量为画板像素。检查主体边缘，必要时调整 add_image 或 set_style.style 中的 ' +
          (edges.top || edges.bottom ? 'cropY（0 保留顶部，1 保留底部）' : 'cropX（0 保留左侧，1 保留右侧）')});
    } else {
      imageGaps.push({...frame, gaps: edges,
        hint: '若要铺满，在 add_image 或 set_style.style 中设置 fit:"cover"（会裁边）。需完整显示时保留 contain。'});
    }
  }
  return {imageGaps, imageCrops};
}
