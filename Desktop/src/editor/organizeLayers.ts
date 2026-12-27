import { elementDefaults, walkElements, type DesignElement } from '@poster/design-schema';
import { rotatedBounds } from '../canvas/geometry';

function category(e: DesignElement) {
  const name = (e.role ?? '') + ' ' + e.name;
  if (/标识|徽标|图标|标志|logo|icon|brand/i.test(name)) return '标识';
  if (/人物|角色|人像|portrait|subject/i.test(name)) return '人物';
  if (/背景|底图|background/i.test(name)) return '背景';
  if (e.type === 'text') return '标题与信息';
  if (e.type === 'image') return '图片';
  return '装饰';
}

// An optional, separate edit after acceptance. Never re-stack layers to make
// a category contiguous or touch a pre-existing layer moved out of a group.
export function newLayerGroups(before: DesignElement[], after: DesignElement[]) {
  const existing = new Set(walkElements(before).map((e) => e.id));
  const runs: { name: string; ids: string[] }[] = [];
  let last: (typeof runs)[number] | undefined;
  after.forEach((e, i) => {
    if (
      existing.has(e.id) ||
      e.type === 'group' ||
      !e.visible ||
      !e.editable ||
      e.locked ||
      e.linkId ||
      e.clipToBelow ||
      after[i + 1]?.clipToBelow ||
      (e.blendMode && e.blendMode !== 'normal')
    ) {
      last = undefined;
      return;
    }
    const name = category(e);
    if (last?.name !== name) {
      last = { name, ids: [] };
      runs.push(last);
    }
    last.ids.push(e.id);
  });
  return runs.filter((r) => r.ids.length > 1);
}

export function organizeLayers(elements: DesignElement[], groups: ReturnType<typeof newLayerGroups>) {
  for (const { name, ids } of groups) {
    const i = elements.findIndex((e) => e.id === ids[0]);
    if (i < 0 || !ids.every((id, j) => elements[i + j]?.id === id)) throw Error('图层已变化，请重新选择');
    const items = elements.slice(i, i + ids.length);
    const bounds = items.map(rotatedBounds);
    const x = Math.min(...bounds.map((b) => b.left)),
      y = Math.min(...bounds.map((b) => b.top));
    const width = Math.max(...bounds.map((b) => b.right)) - x,
      height = Math.max(...bounds.map((b) => b.bottom)) - y;
    if (width > 16000 || height > 16000) throw Error('图层跨度过大，请分组整理');
    const group = elementDefaults('group', {
      name,
      x,
      y,
      width,
      height,
      intrinsicWidth: width,
      intrinsicHeight: height,
      fill: 'transparent',
      children: items.map((e) => ({ ...e, x: e.x - x, y: e.y - y })),
    });
    elements.splice(i, items.length, group);
  }
}
