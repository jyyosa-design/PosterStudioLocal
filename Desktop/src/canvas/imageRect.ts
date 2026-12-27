import type { DesignElement } from '@poster/design-schema';

export function imageRect(e: DesignElement, image: Pick<HTMLImageElement, 'naturalWidth' | 'naturalHeight'>) {
  const sx = e.width / image.naturalWidth,
    sy = e.height / image.naturalHeight;
  const scale = e.fit === 'cover' ? Math.max(sx, sy) : Math.min(sx, sy);
  const width = image.naturalWidth * scale,
    height = image.naturalHeight * scale;
  return {
    width,
    height,
    x: (e.width - width) * (e.cropX ?? 0.5),
    y: (e.height - height) * (e.cropY ?? 0.5),
  };
}
