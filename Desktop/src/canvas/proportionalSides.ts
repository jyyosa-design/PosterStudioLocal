import { Control, controlsUtils, type FabricObject } from 'fabric';

const unlocked = new WeakMap<FabricObject, FabricObject['controls']>();
const scaleSide = controlsUtils.wrapWithFireEvent(
  'scaling',
  controlsUtils.wrapWithFixedAnchor((_event, t, x, y) => {
    const o = t.target;
    if (o.lockScalingX || o.lockScalingY) return false;
    const horizontal = t.corner === 'ml' || t.corner === 'mr';
    const point = controlsUtils.getLocalPoint(t, t.originX, t.originY, x, y);
    const sign = t.corner === 'ml' || t.corner === 'mt' ? -1 : 1;
    const centered = t.originX === 'center' && t.originY === 'center';
    const size = (horizontal ? point.x : point.y) * sign * (centered ? 2 : 1);
    const width = o.getScaledWidth(),
      height = o.getScaledHeight();
    if (!width || !height) return false;
    const factor = size / (horizontal ? width : height);
    if (
      factor <= 0 ||
      factor === 1 ||
      Math.min(width, height) * factor < 1 ||
      Math.max(width, height) * factor > 16000
    )
      return false;
    o.set({ scaleX: o.scaleX * factor, scaleY: o.scaleY * factor });
    return true;
  }),
);

// Preserve native textbox width controls and modifier keys after unlocking.
export function proportionalSides(o: FabricObject, lock: boolean) {
  const original = unlocked.get(o);
  if (!lock) {
    if (original) {
      o.controls = original;
      unlocked.delete(o);
    }
    return;
  }
  if (original) return;
  unlocked.set(o, o.controls);
  o.controls = { ...o.controls };
  for (const [key, x, y] of [
    ['ml', -0.5, 0],
    ['mr', 0.5, 0],
    ['mt', 0, -0.5],
    ['mb', 0, 0.5],
  ] as const) {
    o.controls[key] = new Control({
      x,
      y,
      actionName: 'scale',
      actionHandler: scaleSide,
      cursorStyleHandler: controlsUtils.scaleCursorStyleHandler,
    });
  }
}
