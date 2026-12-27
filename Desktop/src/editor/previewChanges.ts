import { imagePlacement } from '../creation/imagePlacement';
import { walkElements, type DesignDocument } from '@poster/design-schema';
import { ensureFonts } from '../canvas/PosterCanvas';
import { fitTextBox } from '../canvas/textFit';

// Geometry is reported separately from visual review. Bleed may be intentional.
export async function checkLayout(design: DesignDocument, changed: string[]) {
  const ids = new Set(changed);
  const { width, height } = design.canvas;
  const outsideCanvas = design.elements.filter(e => ids.has(e.id) && !e.rotation &&
    (e.x < 0 || e.y < 0 || e.x + e.width > width || e.y + e.height > height)).map(e => e.id);
  const text = walkElements(design.elements).filter(e => ids.has(e.id) && e.visible && e.type === 'text');
  const checked = text.slice(0, 20);
  if (checked.length) await ensureFonts({elements: checked});
  const overflow = [];
  for (const e of checked) {
    if (!(await fitTextBox(e, e.fontSize ?? 48)).fits) overflow.push(e.id);
  }
  return {
    ...imagePlacement(design.elements, ids),
    outsideCanvas, overflow, textChecked: checked.length, textSkipped: text.length - checked.length,
    scope: '仅检查变更的未旋转顶层边界、图片框内留白和裁边与最多 20 个变更文字框。出血可能有意，遮挡、裁切和可读性请另看预览。',
  };
}
