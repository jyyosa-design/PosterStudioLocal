import {
  allowedReviewOperations,
  applyProposal,
  clippingBase,
  parseDesign,
  syncLinks,
  walkElements,
  type DesignDocument,
  type DesignElement,
  type Proposal,
  type ReviewMode,
  type ReviewScope,
} from '@poster/design-schema';

type Matrix = [number, number, number, number, number, number];
const identity: Matrix = [1, 0, 0, 1, 0, 0];
function transform([a, b, c, d, x, y]: Matrix, e: DesignElement): Matrix {
  const angle = (e.rotation * Math.PI) / 180,
    u = Math.cos(angle),
    v = Math.sin(angle);
  // Group children occupy the intrinsic frame, rotated about its top-left corner.
  const sx = e.children ? e.width / (e.intrinsicWidth || e.width) : 1;
  const sy = e.children ? e.height / (e.intrinsicHeight || e.height) : 1;
  return [
    (a * u + c * v) * sx,
    (b * u + d * v) * sx,
    (c * u - a * v) * sy,
    (d * u - b * v) * sy,
    a * e.x + c * e.y + x,
    b * e.x + d * e.y + y,
  ];
}
export function bounds([a, b, c, d, x, y]: Matrix, e: DesignElement) {
  const w = e.children ? e.intrinsicWidth || e.width : e.width;
  const h = e.children ? e.intrinsicHeight || e.height : e.height;
  return [
    x + Math.min(0, a * w) + Math.min(0, c * h),
    y + Math.min(0, b * w) + Math.min(0, d * h),
    Math.abs(a * w) + Math.abs(c * h),
    Math.abs(b * w) + Math.abs(d * h),
  ].map((n) => +n.toFixed(5));
}

type Node = {
  el: DesignElement;
  parentId: string | null;
  parentMatrix: Matrix;
  zOrder: number;
  visible: boolean;
  editable: boolean;
  clipBase?: string;
  matrix: Matrix;
};
export function boardTree(elements: DesignElement[]) {
  const map = new Map<string, Node>();
  function visit(rows: DesignElement[], parent?: Node) {
    rows.forEach((el, i) => {
      const clipBase = clippingBase(rows, i)?.id;
      const visible =
        (!parent || parent.visible) &&
        el.visible &&
        el.opacity > 0 &&
        (!clipBase || !!map.get(clipBase)?.visible);
      const editable = visible && el.editable && !el.locked && (!parent || parent.editable);
      const parentMatrix = parent?.matrix ?? identity;
      const node: Node = {
        el,
        parentId: parent?.el.id ?? null,
        zOrder: i,
        visible,
        editable,
        parentMatrix,
        matrix: transform(parentMatrix, el),
        clipBase,
      };
      if (map.has(el.id)) throw Error('图层 ID 重复');
      map.set(el.id, node);
      if (el.children) visit(el.children, node);
    });
  }
  visit(elements);
  return map;
}

export type BoardScope = ReviewScope & {
  scopeRevision: number;
  originalId?: string;
  anchor?: DesignDocument;
  stagedLayerIds?: ReadonlySet<string>;
};

// Only the browser's round asset pool establishes provenance. Keep layer identity
// across acceptance, when temporary asset URLs are replaced by permanent ones.
// The cumulative check against the original board never inherits this exception.
export function draftScope(scope: BoardScope, draft: DesignDocument, staged: Record<string, unknown>): BoardScope {
  const ids = new Set<string>();
  for (const e of walkElements(draft.elements)) {
    if (e.type === 'image' && e.assetId && Object.hasOwn(staged, e.assetId) &&
        e.src === '/api/assets/' + e.assetId + '/file') ids.add(e.id);
  }
  return {...scope, stagedLayerIds: ids};
}
export function boardScope(d: DesignDocument, mode: ReviewMode): BoardScope {
  const tree = boardTree(d.elements);
  return {
    mode,
    wholeBoard: true,
    scopeRevision: 1,
    ids: d.elements.filter((e) => tree.get(e.id)?.editable).map((e) => e.id),
  };
}
function reject(reason: string): never {
  throw Error('超出本轮写入范围 · ' + reason);
}
export function writable(tree: Map<string, Node>, scope: BoardScope) {
  const set = new Set<string>();
  for (const { el, editable, parentId } of tree.values())
    if (editable && (scope.wholeBoard || scope.ids.includes(el.id) || (parentId && set.has(parentId))))
      set.add(el.id);
  return set;
}
export function narrowScope(d: DesignDocument, scope: BoardScope, input: unknown): BoardScope {
  if (!input || typeof input !== 'object' || Object.keys(input).some((k) => k !== 'targetIds'))
    reject('需要 targetIds');
  const list = (input as { targetIds?: unknown }).targetIds;
  if (!Array.isArray(list) || !list.length || list.length > 500) reject('需要有效目标');
  const tree = boardTree(d.elements),
    permitted = writable(tree, scope);
  if (list.some((id) => typeof id !== 'string' || !permitted.has(id))) reject('目标不可编辑或已超出范围');
  const next = {
    ...scope,
    wholeBoard: false,
    ids: [...new Set<string>(list)],
    scopeRevision: scope.scopeRevision + 1,
  };
  const subset = writable(tree, next);
  if ([...subset].some((id) => !permitted.has(id))) reject('不能扩大目标');
  return !scope.wholeBoard && subset.size === permitted.size ? scope : next;
}

export type BoardSession = {
  boardSessionId: string;
  baseDocRevision: number;
  savedProjectVersion: number;
  focusIds: string[];
  scope: BoardScope;
};
// A proofread never needs a layer id, style, program, asset or thumbnail.
// Match the existing 500-character visibility limit and identify truncated rows.
export function boardText(tree: ReturnType<typeof boardTree>, offset = 0) {
  if (!Number.isInteger(offset) || offset < 0) throw Error('无效分页');
  const text: string[] = [], truncated: number[] = [];
  let seen = 0;
  for (const { el, visible } of tree.values()) {
    if (!visible || el.type !== 'text') continue;
    if (seen++ < offset) continue;
    if (text.length === 20) return { text, truncated: truncated.length ? truncated : undefined, nextOffset: offset + 20 };
    const value = el.text ?? '';
    if (value.length > 500) truncated.push(text.length);
    text.push(value.slice(0, 500));
  }
  return { text, truncated: truncated.length ? truncated : undefined };
}

export function contextFor(d: DesignDocument, s: BoardSession, a: Record<string, unknown>,
  tree = boardTree(d.elements), permitted = writable(tree, s.scope)) {
  const all = [...tree.values()];
  const publicId = (id: string) => tree.get(id)?.visible;
  const indexOffset = Number(a.indexOffset ?? 0);
  if (!Number.isInteger(indexOffset) || indexOffset < 0) throw Error('无效索引分页');
  // Descendants are contiguous in boardTree. Only walk children of groups on this page.
  function groupContentBounds(group: DesignElement): number[] | undefined {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    function visit(elements: DesignElement[]) {
      for (const el of elements) {
        const node = tree.get(el.id)!;
        if (!node.visible) continue;
        if (el.type === 'group') {
          visit(el.children ?? []);
          continue;
        }
        const [x, y, w, h] = bounds(node.matrix, el);
        if (w <= 0 && h <= 0) continue;
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x + w);
        maxY = Math.max(maxY, y + h);
      }
    }
    visit(group.children ?? []);
    return Number.isFinite(minX) ? [minX, minY, maxX - minX, maxY - minY].map((n) => +n.toFixed(5)) : undefined;
  }
  const index = a.compact ? undefined : all.slice(indexOffset, indexOffset + 100).map(({ el, visible, editable, parentId, zOrder, matrix, clipBase }, i) => {
    const slot = indexOffset + i;
    if (!visible) return { visible: false, slot };
    const rawBounds = bounds(matrix, el);
    const contentBounds = el.type === 'group' ? groupContentBounds(el) : undefined;
    return {
      id: el.id,
      name: el.name,
      type: el.type,
      programKind: el.program?.kind,
      parentId,
      zOrder,
      visible,
      editable,
      writable: permitted.has(el.id),
      linked: !!el.linkId,
      clipped: !!el.clipToBelow,
      clipBase: clipBase && publicId(clipBase) ? clipBase : undefined,
      boardBounds: rawBounds[2] > 0 && rawBounds[3] > 0 ? rawBounds : (contentBounds ?? rawBounds),
      ...(contentBounds ? { contentBounds } : {}),
      localFrame: [el.x, el.y, el.width, el.height, el.rotation],
    };
  });
  const offset = Number(a.offset ?? 0);
  if (!Number.isInteger(offset) || offset < 0) throw Error('无效分页');
  const requested = a.elementIds;
  if (
    requested !== undefined &&
    (!Array.isArray(requested) ||
      !requested.length ||
      requested.length > 20 ||
      requested.some((id) => typeof id !== 'string' || !publicId(id)))
  )
    throw Error('请指定 1–20 个可见图层');
  const page = Array.isArray(requested)
    ? requested.map((id) => tree.get(id)!)
    : all.slice(offset, offset + 20);
  const layers = page
    .filter((n) => n.visible)
    .map(({ el, parentMatrix, editable }) => {
      const { src, rawSource, children, brushMask, text, program, portrait, linkId, textLink, ...safe } =
        el;
      return {
        ...safe,
        editable,
        parentMatrix,
        linked: !!linkId,
        text: text?.slice(0, 500),
        mask: !!brushMask,
        children: children?.filter((c) => publicId(c.id)).map((c) => c.id),
        portrait: portrait && {
          ...portrait,
          face: undefined,
          strokes: undefined,
          hasFace: !!portrait.face,
          strokeCount: portrait.strokes?.length ?? 0,
        },
      };
    });
  const outline = all
    .filter((n) => n.visible)
    .map(({ el, editable }) => ({
      id: el.id,
      name: el.name,
      type: el.type,
      role: el.role,
      locked: !editable,
      visible: true,
      children: el.children?.filter((c) => publicId(c.id)).map((c) => c.id),
      text: el.text?.slice(0, 80),
    }));
  const { scope, focusIds, ...identity } = s;
  return {
    layers,
    outline,
    nextOffset: !requested && all.length > offset + 20 ? offset + 20 : undefined,
    boardContext: {
      ...identity,
      protocol: 'board-context/1',
      boardBoundsFormat: ['x', 'y', 'width', 'height'],
      totalLayerCount: all.length,
      focusIds: focusIds.filter(publicId),
      writeScope: {
        policy: scope.wholeBoard ? 'board' : 'targets',
        scopeRevision: scope.scopeRevision,
        targetIds: scope.wholeBoard ? undefined : scope.ids,
      },
      index,
      nextIndexOffset: all.length > indexOffset + 100 ? indexOffset + 100 : undefined,
    },
  };
}

function same(a: unknown, b: unknown) {
  return JSON.stringify(a) === JSON.stringify(b);
}
function own({ children, ...data }: DesignElement) {
  return data;
}
function protectedParents(tree: Map<string, Node>, allowed: Set<string>, wholeBoard = false) {
  const parents = new Set<string>();
  for (const [id, n] of tree) {
    if (allowed.has(id)) continue;
    const blocksAncestors = !wholeBoard || n.el.locked || !n.el.editable;
    if (blocksAncestors) {
      let p = n.parentId;
      while (p) {
        parents.add(p);
        p = tree.get(p)?.parentId ?? null;
      }
    }
    if (n.clipBase && blocksAncestors) {
      const base = tree.get(n.clipBase);
      if (base) for (const item of walkElements([base.el])) parents.add(item.id);
    }
  }
  return parents;
}

// Reframing a cover image must not reveal source pixels outside the shared crop.
function expandsCrop(before: DesignElement, after: DesignElement) {
  if (before.type !== 'image' || before.fit !== 'cover' || before.src !== after.src) return false;
  const w = before.intrinsicWidth,
    h = before.intrinsicHeight;
  if (!w || !h)
    return (
      after.fit !== before.fit ||
      after.cropX !== before.cropX ||
      after.cropY !== before.cropY ||
      before.width * after.height !== after.width * before.height
    );
  function rectangle(e: DesignElement, iw: number, ih: number) {
    if (e.fit !== 'cover') return [0, 0, 1, 1];
    const scale = Math.max(e.width / iw, e.height / ih);
    const width = e.width / (iw * scale),
      height = e.height / (ih * scale);
    const x = (1 - width) * (e.cropX ?? 0.5),
      y = (1 - height) * (e.cropY ?? 0.5);
    return [x, y, x + width, y + height];
  }
  const original = rectangle(before, w, h),
    next = rectangle(after, w, h);
  return next.some((v, i) => (i < 2 ? v < original[i] - 1e-8 : v > original[i] + 1e-8));
}

// Both inputs are parsed documents. Compare own fields separately from descendants.
export function verifyWriteScope(base: DesignDocument, next: DesignDocument, scope: BoardScope) {
  if(scope.anchor){
    // A user-selected draft was already reviewed under the board grant.
    // Check the new delta against that immutable draft, then the entire result
    // against the original board. The anchor never comes from a tool argument.
    verifyWriteScope(scope.anchor,next,{...scope,anchor:undefined});
    verifyWriteScope(base,next,{...boardScope(base,scope.mode),originalId:scope.originalId});
    return;
  }
  const { elements, canvas, ...meta } = base;
  const { elements: updated, canvas: after, ...rest } = next;
  if (!same(meta, rest)) reject('画板关联、其他画板或项目设置');
  const structural = scope.wholeBoard && scope.mode === 'all';
  if (!same(canvas, after) && !structural)
    reject('画板背景或尺寸');
  const before = boardTree(elements),
    end = boardTree(updated);
  const allowed = writable(before, scope),
    guard = protectedParents(before, allowed, !!scope.wholeBoard);
  const protectOrder =
    !structural ||
    [...before.values()].some(
      (n) => n.el.locked || !n.el.editable || (n.parentId === null && !n.visible) || n.el.clipToBelow,
    );
  for (const [id, node] of before) {
    const row = end.get(id);
    const protectedNode = !allowed.has(id) || guard.has(id);
    if (!row) {
      if (protectOrder || protectedNode || node.el.linkId) reject('移除图层');
      continue;
    }
    if ((protectOrder || protectedNode) && (node.parentId !== row.parentId || node.zOrder !== row.zOrder))
      reject('父组或层序');
    if (scope.originalId !== id && !scope.stagedLayerIds?.has(id) && expandsCrop(node.el, row.el)) reject('需先授权原片才能扩大取景范围');
    if (node.clipBase !== row.clipBase || node.el.clipToBelow !== row.el.clipToBelow) reject('剪贴关系');
    if (
      node.el.linkId !== row.el.linkId ||
      node.el.locked !== row.el.locked ||
      node.el.editable !== row.el.editable
    )
      reject('图层关联或锁定');
    if (protectedNode && !same(own(node.el), own(row.el))) reject('包含受保护的图层或剪贴基底');
  }
  for (const [id, node] of end)
    if (!before.has(id)) {
      if (!structural || node.el.linkId || node.el.clipToBelow) reject('新增图层');
      if (
        node.parentId &&
        before.has(node.parentId) &&
        (!allowed.has(node.parentId) || guard.has(node.parentId))
      )
        reject('向受保护的组添加图层');
    }
}

export type LinkDecision = 'detach' | 'sync';
type Impact = { board: string; fields: string[] };
export function evaluateBoard(
  base: DesignDocument,
  input: DesignDocument,
  scope: BoardScope,
  decision?: LinkDecision,
) {
  const next = parseDesign(input);
  verifyWriteScope(base, next, scope);
  const synced = structuredClone(next);
  syncLinks(base, synced);
  const local = { ...synced, boards: base.boards };
  verifyWriteScope(base, local, scope);
  const impacts: Impact[] = [],
    links = new Set<string>();
  for (const [i, board] of (synced.boards ?? []).entries()) {
    const prior = base.boards![i];
    if (same(prior, board)) continue;
    if (!scope.wholeBoard) reject('联动其他画板');
    const old = boardTree(prior.elements),
      fields = new Set<string>();
    for (const e of walkElements(board.elements)) {
      const n = old.get(e.id)!;
      if (!same(n.el, e) && !e.children) {
        if (!e.linkId || !n.editable) reject('联动受保护的图层');
        links.add(e.linkId);
        fields.add(e.type === 'text' ? '文字' : e.type === 'image' ? '图片' : '填充');
      }
    }
    impacts.push({ board: prior.name, fields: [...fields] });
  }
  if (!impacts.length) return { design: local, impacts };
  if (decision === 'detach') {
    for (const { el, editable } of boardTree(local.elements).values())
      if (!el.children && editable && el.linkId && links.has(el.linkId)) delete el.linkId;
  }
  return { design: decision === 'sync' ? synced : local, impacts };
}

// Keep the shared / remote review validator strict. Only this editor can resolve linked boards.
export function boardProposal(base: DesignDocument, scope: BoardScope, p: Proposal) {
  const { boards, ...active } = base;
  // A full-board continuation may target editable layers introduced by its parent draft.
  // Never expand a restricted scope. The cumulative document is checked against the original again.
  const current = scope.wholeBoard ? { ...scope, ids: boardScope(base, scope.mode).ids } : scope;
  if (!current.wholeBoard) {
    const allowed = allowedReviewOperations(current, active);
    if (p.operations.some((op) => !allowed.includes(op.type)))
      reject('本轮仅可修改指定对象，请核对 allowedOperations');
  }
  const result = applyProposal(active, current, p);
  const design = { ...result.design, boards };
  const checked = evaluateBoard(base, design, scope);
  return { ...result, design: checked.design, impacts: checked.impacts };
}
