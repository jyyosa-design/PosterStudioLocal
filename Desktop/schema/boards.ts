import type { DesignBoard, DesignDocument, DesignElement } from './index.js';

export function currentBoard(d: DesignDocument): DesignBoard {
  const { elements, canvas, theme, guides } = d;
  return { name: d.boardName ?? '画板 1', elements, canvas, theme, guides };
}
export function switchBoard(d: DesignDocument, index: number) {
  const next = d.boards?.[index];
  if (!next) return;
  d.boards![index] = currentBoard(d);
  const { name, ...fields } = next;
  delete d.guides;
  Object.assign(d, fields, { boardName: name });
}
function leaves(es: DesignElement[]): DesignElement[] {
  return es.flatMap((e) => (e.locked || !e.editable ? [] : e.children ? leaves(e.children) : [e]));
}
export function duplicateBoard(d: DesignDocument, linked: boolean) {
  const boards = (d.boards ??= []);
  if (boards.length >= 7) throw Error('最多 8 个画板');
  if (linked) for (const e of leaves(d.elements)) e.linkId ??= crypto.randomUUID();
  const copy = structuredClone(currentBoard(d));
  if (!linked) {
    const pending = [...copy.elements];
    while (pending.length) {
      const e = pending.pop()!;
      delete e.linkId;
      if (e.children) pending.push(...e.children);
    }
  }
  const used = new Set([copy.name, ...boards.map((b) => b.name)]);
  let number = boards.length + 2;
  while (used.has('画板 ' + number)) number++;
  copy.name = '画板 ' + number;
  boards.push(copy);
  switchBoard(d, boards.length - 1);
}
// Linked instances share content, never geometry or tonal adjustments.
function content(e: DesignElement) {
  if (e.type === 'text') return { text: e.text };
  if (e.type === 'image')
    return {
      src: e.src,
      rawSource:e.rawSource,
      assetId: e.assetId,
      intrinsicWidth: e.intrinsicWidth,
      intrinsicHeight: e.intrinsicHeight,
    };
  return { fill: e.fill, gradientFill: e.gradientFill, stroke: e.stroke };
}
export function syncLinks(before: DesignDocument, after: DesignDocument, changed?: (id: string) => void) {
  if (before.boardName !== after.boardName || before.boards?.length !== after.boards?.length) return;
  const sources = leaves(after.elements).filter((e) => e.linkId);
  if (!sources.length) return;
  const old = new Map(leaves(before.elements).map((e) => [e.id, e]));
  const updates = new Map<string, DesignElement>();
  for (const e of sources) {
    const prev = old.get(e.id);
    if (prev && prev.linkId === e.linkId && JSON.stringify(content(prev)) !== JSON.stringify(content(e)))
      updates.set(e.linkId!, e);
  }
  if (!updates.size) return;
  for (const b of [after, ...(after.boards ?? [])])
    for (const target of leaves(b.elements)) {
      const source = target.linkId && updates.get(target.linkId);
      if (source && target !== source && target.type === source.type) {
        if (target.type === 'image' && target.src !== source.src) {
          if (target.program?.kind !== 'edit') delete target.program;
          delete target.portrait;
        }
        Object.assign(target, structuredClone(content(source)));
        if (b === after) changed?.(target.id);
      }
    }
}
