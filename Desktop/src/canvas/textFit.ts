import { Textbox } from 'fabric';
import type { DesignElement } from '@poster/design-schema';
import { objectFor } from './PosterCanvas';

// Measure against the saved text box, without changing the source layer or
// discarding line breaks. Callers load their document fonts before measuring.
export async function fitTextBox(
  element: DesignElement,
  minimum: number,
  maxLines = Infinity,
  signal?: AbortSignal,
) {
  async function fits(size: number) {
    if (signal?.aborted) throw new DOMException('操作已取消', 'AbortError');
    const object = await objectFor({ ...element, fontSize: size });
    try {
      return (
        object instanceof Textbox &&
        object.width <= element.width + 0.5 &&
        object.height <= element.height + 0.5 &&
        object.textLines.length <= maxLines
      );
    } finally {
      object.dispose();
    }
  }
  const current = element.fontSize ?? 48;
  if (await fits(current)) return { fits: true, size: current };
  if (minimum >= current || !(await fits(minimum))) return { fits: false, size: Math.min(current, minimum) };
  let lo = minimum,
    hi = current;
  for (let i = 0; i < 12; i++) {
    const mid = (lo + hi) / 2;
    if (await fits(mid)) lo = mid;
    else hi = mid;
  }
  const size = Math.max(minimum, Math.floor(lo * 100) / 100);
  return { size, fits: await fits(size) };
}
