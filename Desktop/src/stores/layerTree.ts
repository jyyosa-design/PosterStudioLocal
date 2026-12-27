import { elementDefaults, type DesignDocument, isCodeLayer, scaleLayerEffects, walkElements, type DesignElement } from '@poster/design-schema';
export function pathTo(es: DesignElement[], id: string): DesignElement[] {
  for (const e of es) {
    if (e.id === id) return [e];
    const path = e.children && pathTo(e.children, id);
    if (path?.length) return [e, ...path];
  }
  return [];
}
function convert(e: DesignElement, parent: DesignElement, inverse: boolean) {
  const scale = parent.width / (parent.intrinsicWidth ?? parent.width);
  if (Math.abs(scale - parent.height / (parent.intrinsicHeight ?? parent.height)) > 1e-6)
    throw Error('跨组移动前请先将图层组恢复为等比缩放');
  const k = inverse ? 1 / scale : scale,
    angle = (inverse ? -1 : 1) * parent.rotation,
    rad = (angle * Math.PI) / 180;
  const x = e.x - (inverse ? parent.x : 0),
    y = e.y - (inverse ? parent.y : 0);
  e.x = k * (x * Math.cos(rad) - y * Math.sin(rad)) + (inverse ? 0 : parent.x);
  e.y = k * (x * Math.sin(rad) + y * Math.cos(rad)) + (inverse ? 0 : parent.y);
  e.rotation = (e.rotation + angle) % 360;
  if (e.type === 'group') {
    e.intrinsicWidth ??= e.width;
    e.intrinsicHeight ??= e.height;
  }
  e.width *= k;
  e.height *= k;
  for (const field of ['radius', 'strokeWidth', 'fontSize'] as const) if (e[field]) e[field] *= k;
  if (e.shadow) {
    e.shadow.blur *= k;
    e.shadow.offsetX *= k;
    e.shadow.offsetY *= k;
  }
  scaleLayerEffects(e.layerEffects, k);
}
// Pointer over the middle of a group moves inside. Top/bottom edges insert beside it.
export function moveLayer(es: DesignElement[], id: string, to: string, where: 'above' | 'below' | 'inside') {
  const from = pathTo(es, id),
    target = pathTo(es, to);
  if (!from.length || !target.length || id === to) return;
  const e = from.pop()!,
    peer = target.at(-1)!;
  if (where !== 'inside') target.pop();
  else if (peer.type !== 'group') return;
  if (target.includes(e)) throw Error('不能把组移动到自己的子层');
  if ([...from, ...target, ...walkElements([e])].some((v) => v.locked)) throw Error('请先解锁图层或所在组');
  const src = from.at(-1)?.children ?? es;
  const dest = target.length ? (target.at(-1)!.children ??= []) : es;
  let common = 0;
  while (common < from.length && from[common] === target[common]) common++;
  for (const parent of from.slice(common).reverse()) convert(e, parent, false);
  if (where === 'inside' && dest.length === 0 && peer.rotation === 0) {
    for (const parent of target.slice(common, -1)) convert(e, parent, true);
    peer.x = e.x;
    peer.y = e.y;
    peer.width = e.width;
    peer.height = e.height;
    peer.intrinsicWidth = e.width;
    peer.intrinsicHeight = e.height;
    e.x = 0;
    e.y = 0;
  } else {
    for (const parent of target.slice(common)) convert(e, parent, true);
  }
  src.splice(src.indexOf(e), 1);
  dest.splice(where === 'inside' ? dest.length : dest.indexOf(peer) + (where === 'above' ? 1 : 0), 0, e);
}

export function reid(e: DesignElement, links = new Map<string, string>()): DesignElement {
  const copy = structuredClone(e);
  for (const node of walkElements([copy])) {
    delete node.linkId;
    node.id = crypto.randomUUID();
    if (node.textLink) {
      if (!links.has(node.textLink)) links.set(node.textLink, crypto.randomUUID());
      node.textLink = links.get(node.textLink);
    }
  }
  return copy;
}
export function ungroupChildren(group: DesignElement) {
  const scaleX = group.width / (group.intrinsicWidth ?? group.width),
    scaleY = group.height / (group.intrinsicHeight ?? group.height);
  const angle = (group.rotation * Math.PI) / 180,
    cos = Math.cos(angle),
    sin = Math.sin(angle);
  const uniform = Math.abs(scaleX - scaleY) < 0.0001;
  return (group.children ?? []).map((child) => {
    const radians = (child.rotation * Math.PI) / 180;
    const quarterTurn = Math.abs(Math.cos(radians)) < 0.000001;
    if (!uniform && !quarterTurn && Math.abs(Math.sin(radians)) >= 0.000001) {
      throw new Error('图层组宽高缩放比例不同。请先恢复等比宽高，再解组。');
    }
    const sx = quarterTurn ? scaleY : scaleX,
      sy = quarterTurn ? scaleX : scaleY;
    const x = child.x * scaleX,
      y = child.y * scaleY;
    const strokeScale = Math.min(sx, sy);
    const layerEffects = structuredClone(child.layerEffects);
    scaleLayerEffects(layerEffects, strokeScale);
    return {
      ...child,
      ...(layerEffects && { layerEffects }),
      x: group.x + x * cos - y * sin,
      y: group.y + x * sin + y * cos,
      width: child.width * sx,
      height: child.height * sy,
      rotation: (child.rotation + group.rotation) % 360,
      opacity: child.opacity * group.opacity,
      visible: child.visible && group.visible,
      ...(child.type === 'group' && {
        intrinsicWidth: child.intrinsicWidth ?? child.width,
        intrinsicHeight: child.intrinsicHeight ?? child.height,
      }),
      ...(child.fontSize !== undefined && { fontSize: child.fontSize * sy }),
      ...(child.radius !== undefined && { radius: child.radius * strokeScale }),
      ...(child.strokeWidth !== undefined && { strokeWidth: child.strokeWidth * strokeScale }),
      ...(child.shadow && {
        shadow: {
          ...child.shadow,
          blur: child.shadow.blur * strokeScale,
          offsetX: child.shadow.offsetX * sx,
          offsetY: child.shadow.offsetY * sy,
        },
      }),
    };
  });
}

export function standalone(elements: DesignElement[], id: string, links = new Map<string, string>()) {
  const path = pathTo(elements, id);
  const source = path.at(-1);
  if (
    !source ||
    [...path, ...walkElements([source])].some(
      (e) => !e.visible || !e.opacity || !e.editable || e.locked || e.clipToBelow,
    )
  )
    throw Error('仅支持可见、未锁定且无剪贴依赖的图层');
  let copy = reid(source, links);
  for (const parent of path.slice(0, -1).reverse()) {
    if (
      parent.adjustments?.length ||
      parent.brushMask ||
      parent.fadeMask?.enabled ||
      (parent.blendMode && parent.blendMode !== 'normal')
    )
      throw Error('父组包含合成效果，请复制整个组');
    copy = ungroupChildren({ ...parent, children: [copy] })[0];
  }
  return copy;
}

// Keep each clipping stack together when moving between sibling slots.
export function orderRange(elements:DesignElement[],id:string) {
  const path=pathTo(elements,id);
  if(!path.length || path.some(v=>v.locked))return;
  const siblings=path.at(-2)?.children??elements;
  const groups:DesignElement[][]=[];
  for(const layer of siblings){
    if(!layer.clipToBelow||!groups.length)groups.push([]);
    groups.at(-1)!.push(layer);
  }
  const index=groups.findIndex(stack=>stack.includes(path.at(-1)!));
  if(index<0||walkElements(groups[index]).some(v=>v.locked))return;
  return {groups,index,siblings,nested:path.length>1};
}
export function reorderLayer(elements:DesignElement[],id:string,move:'up'|'down'|'top'|'bottom'){
  const range=orderRange(elements,id);
  if(!range)return;
  const {groups,index,siblings}=range;
  const dest=move==='top'?groups.length-1:move==='bottom'?0:index+(move==='up'?1:-1);
  if(dest<0||dest>=groups.length||dest===index)return;
  const [stack]=groups.splice(index,1);
  groups.splice(dest,0,stack);
  siblings.splice(0,siblings.length,...groups.flat());
}

// The stored asset is the unstyled generator output. Baking the composition
// here would apply opacity, masks and filters twice.
export function rasterizeCode(doc: DesignDocument, id: string) {
  const path = pathTo(doc.elements, id);
  const layer = path.at(-1);
  if (!layer || !isCodeLayer(layer) || !layer.src || path.some(p =>
    !p.visible || !p.opacity || p.locked || !p.editable || p.linkId))
    throw Error('只能栅格化可编辑、未关联且已有结果的 Code 图层。');
  delete layer.program;
}

export type NewLayerKind = 'text' | 'rect' | 'ellipse' | 'line';

function isDarkBackground(color: string): boolean {
  if (!/^#[0-9a-f]{6}/i.test(color)) return false;
  const r = parseInt(color.slice(1, 3), 16);
  const g = parseInt(color.slice(3, 5), 16);
  const b = parseInt(color.slice(5, 7), 16);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 < 0.35;
}

export function createDefaultLayer(doc: DesignDocument, kind: NewLayerKind): DesignElement {
  const cw = doc.canvas.width;
  const ch = doc.canvas.height;
  const dark = isDarkBackground(doc.canvas.gradient?.from ?? doc.canvas.background);
  const ink = doc.theme.textPrimary ?? (dark ? '#f5f6fa' : '#17191b');
  const accent = doc.theme.primary ?? '#3b82f6';
  if (kind === 'text') {
    const fontSize = Math.max(24, Math.min(88, Math.round(Math.min(cw, ch) * 0.06)));
    const width = Math.max(160, Math.min(720, Math.round(cw * 0.68)));
    const height = Math.round(fontSize * 1.5);
    return elementDefaults('text', {
      name: nextLayerName(doc.elements, '文字图层'),
      text: '双击编辑文字',
      fontFamily: 'Noto Sans SC',
      fontSize,
      fontWeight: 700,
      lineHeight: 1.2,
      textAlign: 'center',
      width,
      height,
      x: Math.round((cw - width) / 2),
      y: Math.round((ch - height) / 2),
      fill: ink,
    });
  }
  if (kind === 'line') {
    const width = Math.max(120, Math.round(cw * 0.45));
    return elementDefaults('line', {
      name: nextLayerName(doc.elements, '线条'),
      width,
      height: 2,
      strokeWidth: 4,
      x: Math.round((cw - width) / 2),
      y: Math.round(ch / 2),
      fill: ink,
      stroke: ink,
    });
  }
  const size = Math.max(96, Math.min(560, Math.round(Math.min(cw, ch) * 0.32)));
  return elementDefaults(kind, {
    name: nextLayerName(doc.elements, kind === 'rect' ? '矩形' : '圆形'),
    width: size,
    height: size,
    x: Math.round((cw - size) / 2),
    y: Math.round((ch - size) / 2),
    fill: accent,
  });
}

export function nextLayerName(elements: DesignElement[], prefix: string): string {
  const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`^${escaped}\\s*(\\d+)$`);
  let max = 0;
  for (const el of walkElements(elements)) {
    const m = el.name.trim().match(pattern);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `${prefix} ${max + 1}`;
}

export function insertAtSelection(
  doc: DesignDocument,
  element: DesignElement,
  selection: { selected: string[]; groupChild: string | null },
): { selected: string[]; groupChild: string | null; expandGroup?: string } {
  if (walkElements(doc.elements).length + walkElements([element]).length > 500) {
    throw Error('单个画板最多 500 个图层');
  }
  if (selection.groupChild) {
    const path = pathTo(doc.elements, selection.groupChild);
    const root = path[0];
    const parentGroup = path.at(-2);
    const activeChild = path.at(-1);
    if (root && parentGroup && activeChild) {
      doc.elements.push(element);
      try {
        if (
          activeChild.type === 'group' &&
          !activeChild.locked &&
          !(activeChild.children?.length) &&
          element.type !== 'group'
        ) {
          moveLayer(doc.elements, element.id, activeChild.id, 'inside');
          return { selected: [root.id], groupChild: element.id, expandGroup: activeChild.id };
        }
        let targetId = activeChild.id;
        const siblings = parentGroup.children ?? [];
        let idx = siblings.indexOf(activeChild);
        while (idx >= 0 && idx + 1 < siblings.length && siblings[idx + 1].clipToBelow) {
          idx++;
          targetId = siblings[idx].id;
        }
        moveLayer(doc.elements, element.id, targetId, 'above');
        return { selected: [root.id], groupChild: element.id, expandGroup: parentGroup.id };
      } catch {
        const tail = doc.elements.indexOf(element);
        if (tail >= 0) doc.elements.splice(tail, 1);
      }
    }
  }
  let topIdx = -1;
  for (let i = 0; i < doc.elements.length; i++) {
    if (selection.selected.includes(doc.elements[i].id)) topIdx = i;
  }
  if (topIdx >= 0) {
    const topEl = doc.elements[topIdx];
    if (
      selection.selected.length === 1 &&
      topEl.type === 'group' &&
      !topEl.locked &&
      !(topEl.children?.length) &&
      element.type !== 'group'
    ) {
      doc.elements.push(element);
      moveLayer(doc.elements, element.id, topEl.id, 'inside');
      return { selected: [topEl.id], groupChild: element.id, expandGroup: topEl.id };
    }
    let insertIdx = topIdx + 1;
    while (insertIdx < doc.elements.length && doc.elements[insertIdx].clipToBelow) insertIdx++;
    doc.elements.splice(insertIdx, 0, element);
    return { selected: [element.id], groupChild: null };
  }
  doc.elements.push(element);
  return { selected: [element.id], groupChild: null };
}
