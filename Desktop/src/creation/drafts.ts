import { boardProposal, boardTree, draftScope, evaluateBoard, writable, type BoardSession } from '../editor/boardReview';
import { renderTask } from '../editor/program/runtime';
import { z } from 'zod';
import {
  applyProposal,
  MAX_OPERATIONS_PER_BATCH,
  parseDesign,
  programSchema,
  updateProgram,
  findDesignElement,
  prepareReviewProposal,
  proposalInputSchema,
  reviewBoardIds,
  type DesignDocument,
  type DesignElement,
  type Proposal,
  walkElements,
} from '@poster/design-schema';
import { CreationAssets, editableImages } from './assets';
import { listWorkspaceAndIndexedAssets } from '../services/localWorkspace';
import { isLocalWorkspace } from '../services/api';
import { pathTo, standalone } from '../stores/layerTree';
import { maskEditSchema, editedMatte, checkMatteAccess } from './maskEdit';
import { copySchema, sliceSchema, splitLayer } from './slices';
import { sourceMask, store as storeMatte } from './masks';

export const backgroundValueHint = 'set_background 请用 value 代替 color，例如 {"type":"set_background","value":"#051326"}';

export type Draft = {
  design: DesignDocument;
  assets: CreationAssets;
  changed: string[];
  count: number;
  maskSamples?: { elementId: string; width:number; height:number; disabled:boolean;
    points: Awaited<ReturnType<typeof editedMatte>>['samples'] };
  slices?: Awaited<ReturnType<typeof splitLayer>>;
  notes: string[];
  programNotes?: string[];
  fingerprint: string;
  labels: Map<string, string>;
};
export type Choice = Proposal & { creation?: Draft };
export type RoundDrafts = {
  board?: BoardSession;
  originalId?: string;
  continuation?: { fromKey: string };
  assets: CreationAssets;
  trials: Map<string, Choice>;
  proposals: Map<string, Choice>;
};
export function rememberTrial(r: RoundDrafts, key: string, p: Choice) {
  if (!r.trials.has(key) && r.trials.size >= 12) {
    const oldest = [...r.trials.keys()].find((id) => id !== r.continuation?.fromKey);
    if (oldest) r.trials.delete(oldest);
  }
  r.trials.set(key, p);
}
const delivery = z
  .object({
    reviewId: z.string().uuid(),
    expectedVersion: z.number().int().positive(),
    idempotencyKey: z.string().min(8).max(100),
    fromKey: z.string().max(100).optional(),
    title: z.string().trim().min(1).max(80).default('创作方案'),
    summary: z.string().max(400).optional(),
    previewOnly: z.boolean().default(false),
    includePreview: z.boolean().default(false),
    operations: z.array(z.unknown()).min(1).max(MAX_OPERATIONS_PER_BATCH).optional(),
    replacement: z
      .object({ elementId: z.string().min(1), assetId: z.string().min(1) })
      .strict()
      .optional(),
    operationsJson: z.string().max(256000).optional(),
    assetId: z.string().max(100).optional(),
    fit: z.enum(['contain', 'cover']).optional(),
    sourceLabel: z.string().trim().min(1).max(80).optional(),
    tool: z
      .object({ program: programSchema, target: z.string().min(1).max(100).optional() })
      .strict()
      .optional(),
    slice: sliceSchema.optional(),
    copy: copySchema.optional(),
    mask: z
      .object({
        elementId: z.string().min(1).max(100),
        assetId: z.string().max(100).optional(),
        edit: maskEditSchema.optional(),
        auto: z.boolean().optional(),
        remove: z.boolean().optional(),
      })
      .strict()
      .refine((m) => [m.assetId, m.auto, m.remove, m.edit].filter(Boolean).length === 1, '请选择一种蒙版来源')
      .optional(),
  })
  .strict();

export function reviewDesign(base: DesignDocument, p: Choice, board?: BoardSession) {
  if (board && !p.creation) return boardProposal(base, board.scope, p).design;
  return (
    p.creation?.design ??
    applyProposal(base, { ids: reviewBoardIds(base), wholeBoard: true, mode: 'all' }, p).design
  );
}
export async function prepareDraft(base: DesignDocument, r: RoundDrafts, raw: Record<string, unknown>) {
  const a = delivery.parse(raw);
  a.fromKey ??= r.continuation?.fromKey;
  const board = r.board,
    scope = board?.scope;
  if (
    scope &&
    !scope.wholeBoard &&
    (a.assetId || (a.tool && (!a.tool.target || a.tool.program.kind !== 'edit')))
  )
    throw Error('受限任务禁止新增图层或整板交付');
  if (scope) {
    const tree = boardTree((scope.anchor ?? base).elements),
      allowed = writable(tree, scope);
    for (const id of [a.mask?.edit?.copyFrom, a.mask?.elementId, a.replacement?.elementId, a.tool?.target])
      if (id && (!scope.wholeBoard || tree.has(id)) && !allowed.has(id)) throw Error('目标超出本轮写入范围');
  }
  const { idempotencyKey: key, fromKey, mask, title, summary, previewOnly: trial } = a;
  const fingerprint = JSON.stringify({ ...a, includePreview: undefined });
  const previous = r.proposals.get(key) ?? r.trials.get(key);
  if (previous) {
    if (previous.creation?.fingerprint !== fingerprint) throw Error('幂等键已使用，请为修改使用新键');
    return { choice: previous, key, trial };
  }
  const parent = fromKey ? (r.trials.get(fromKey) ?? r.proposals.get(fromKey)) : undefined;
  if (fromKey && !parent) throw Error('原草稿已过期，请选择本轮有效的 trialKey 或 proposalKey');
  const start = parent ? reviewDesign(base, parent, board) : base;
  if (a.operations && a.operationsJson !== undefined) throw Error('仅传一种操作数组');
  let ops = a.operations ?? (a.operationsJson !== undefined ? JSON.parse(a.operationsJson) : []);
  if (!Array.isArray(ops)) throw Error('需要操作数组');
  if (a.fit && !a.assetId) throw Error('fit 仅用于直接交付图片。使用操作数组时请在 add_image 内设置 fit');
  if (a.assetId) {
    const item = await r.assets.resolve(a.assetId);
    const { width, height } = start.canvas;
    ops = [
      {
        type: 'add_image',
        name: item.file.name,
        id: 'art-' + crypto.randomUUID(),
        assetId: item.assetId,
        x: 0,
        y: 0,
        width,
        height,
        fit: a.fit ?? 'contain',
      },
      ...ops,
    ];
  }
  const stagedAssets = r.assets.dimensions();
  const resources: NonNullable<Proposal['assets']> = Object.assign(
    Object.create(null),
    stagedAssets,
  );
  if (isLocalWorkspace()) {
    const workspaceAssets = await listWorkspaceAndIndexedAssets().catch(() => []);
    for (const item of workspaceAssets) {
      if (item.width > 0 && item.height > 0) resources[item.id] ??= { width: item.width, height: item.height };
    }
  }
  for (const e of walkElements(start.elements)) {
    if (
      e.type === 'image' &&
      e.assetId &&
      e.src === '/api/assets/' + e.assetId + '/file' &&
      pathTo(start.elements, e.id).every((p) => p.visible && p.opacity > 0 && !p.locked && p.editable)
    ) {
      const w = e.intrinsicWidth ?? Math.round(e.width);
      const h = e.intrinsicHeight ?? Math.round(e.height);
      if (w > 0 && h > 0) resources[e.assetId] ??= { width: w, height: h };
    }
  }
  const ids = new Set(parent?.creation?.changed ?? []);
  const notes = [...(parent?.creation?.notes ?? [])];
  const programNotes = [...(parent?.creation?.programNotes ?? [])];
  let design = start;
  if (ops.length) {
    const checked = proposalInputSchema.safeParse({
      reviewId: crypto.randomUUID(),
      expectedVersion: a.expectedVersion,
      idempotencyKey: key,
      title,
      summary,
      operations: ops,
    });
    if (!checked.success) {
      const issue = checked.error.issues[0];
      const [field, index, ...rest] = issue.path;
      const opItem = field === 'operations' && typeof index === 'number' ? ops[index] : undefined;
      const opTag =
        opItem && typeof opItem === 'object'
          ? ` (operations[${index}]: ${[opItem.type, opItem.id && 'id=' + opItem.id, opItem.assetId && 'assetId=' + opItem.assetId].filter(Boolean).join(', ')})`
          : '';
      const location =
        field === 'operations' && typeof index === 'number'
          ? `第 ${index + 1} 项${opTag} ${rest.join('.')}`.trim()
          : issue.path.join('.');
      if (field === 'operations' && typeof index === 'number' && opItem?.type === 'set_background' && 'color' in opItem)
        throw Error('第 ' + (index + 1) + ' 项 ' + backgroundValueHint);
      throw Error(location + ' ' + issue.message + '。可用 helpOpType 查询该操作的字段与示例');
    }
    const proposal = prepareReviewProposal(checked.data, resources);
    const result = scope
      ? boardProposal(start, parent ? draftScope(scope, start, stagedAssets) : scope, proposal)
      : applyProposal(start, { ids: reviewBoardIds(start), wholeBoard: true, mode: 'all' }, proposal);
    design = result.design;
    result.changedElementIds.forEach((id) => ids.add(id));
  }
  if (a.replacement) {
    if (!scope) throw Error('请更新本机桥后再使用原位替换');
    const { elementId, assetId } = a.replacement;
    const file = await r.assets.resolve(assetId);
    design = structuredClone(design);
    const target = findDesignElement(design.elements, elementId);
    if (
      !target ||
      target.children ||
      target.textLink ||
      target.program ||
      target.brushMask ||
      target.clipToBelow ||
      (target.linkId && target.type !== 'image')
    )
      throw Error('请指定无剪贴、蒙版或文字关联的普通图层进行原位替换');
    const {
      id,
      name,
      x,
      y,
      width,
      height,
      rotation,
      opacity,
      visible,
      editable,
      locked,
      fill,
      role,
      linkId,
    } = target;
    const image = {
      id,
      name,
      x,
      y,
      width,
      height,
      rotation,
      opacity,
      visible,
      editable,
      locked,
      fill,
      role,
      linkId,
      type: 'image' as const,
      assetId,
      src: '/api/assets/' + assetId + '/file',
      fit: 'contain' as const,
      intrinsicWidth: file.width,
      intrinsicHeight: file.height,
    };
    const parent = boardTree(design.elements).get(id)?.parentId;
    const siblings = parent ? findDesignElement(design.elements, parent)!.children! : design.elements;
    siblings[siblings.indexOf(target)] = image;
    design = parseDesign(design);
    ids.add(id);
    notes.push('原位替换 · ' + name);
  }
  const labels = new Map(parent?.creation?.labels);
  if (a.sourceLabel) {
    for (const operation of ops) {
      if (operation.assetId && Object.hasOwn(stagedAssets, operation.assetId))
        labels.set(operation.assetId, a.sourceLabel);
    }
    notes.push('来源（客户端声明） · ' + a.sourceLabel);
  }
  if (a.tool) {
    const previous = a.tool.target ? findDesignElement(design.elements, a.tool.target)?.program : undefined;
    const merged = updateProgram(previous, a.tool.program);
    programNotes.push(...merged.notes);
    const task = await renderTask(design, {...a.tool, program:merged.program}, r.assets.signal);
    try {
      const layer = findDesignElement(task.design.elements, task.id)!;
      if (task.blob) {
        const entry = await r.assets.stage(
          task.blob,
          a.tool.program.name + '.png',
          undefined,
          '本机参数工具',
        );
        layer.assetId = entry.assetId;
        layer.src = '/api/assets/' + entry.assetId + '/file';
      }
      layer.program = merged.program;
      design = parseDesign(task.design);
      ids.add(task.id);
      notes.push('可调工具 · ' + a.tool.program.name);
    } finally {
      task.release();
    }
  }
  let maskSamples: Draft['maskSamples'];
  if (mask) {
    design = structuredClone(design);
    const target = editableImages(design).find((e) => e.id === mask.elementId);
    if (!target) throw Error('请选择本轮可编辑的本地图片图层');
    if (mask.remove) delete target.brushMask;
    else if (mask.edit) {
      if (!scope) throw Error('需要新版整板上下文');
      const edit = mask.edit;
      const tree = boardTree(design.elements);
      const check = (e: DesignElement) => {
        const node = tree.get(e.id);
        if (!node?.editable || node.clipBase) throw Error('需要可编辑的独立图层');
        checkMatteAccess(e, r.originalId);
      };
      check(target);
      if (edit.copyFrom) {
        const src = editableImages(design).find((e) => e.id === edit.copyFrom);
        if (
          !src?.brushMask ||
          !src.intrinsicWidth ||
          !src.intrinsicHeight ||
          src.intrinsicWidth !== target.intrinsicWidth ||
          src.intrinsicHeight !== target.intrinsicHeight
        )
          throw Error('请选择有蒙版且原图尺寸相同的来源');
        check(src);
        target.brushMask = structuredClone(src.brushMask);
      }
      if (edit.strokes || edit.invert || edit.density !== undefined || edit.feather) {
        const {ctx,samples} = await editedMatte(target, edit);
        if(samples.length) maskSamples = {elementId:target.id,width:ctx.canvas.width,height:ctx.canvas.height,
          disabled:edit.disabled ?? false, points:samples};
        target.brushMask = await storeMatte(ctx, r.assets);
      }
      if (!target.brushMask) throw Error('图层没有蒙版');
      target.brushMask.disabled = edit.disabled ?? false;
    } else target.brushMask = await sourceMask(r.assets, target, mask.assetId);
    notes.push((mask.remove ? '移除蒙版 · ' : mask.edit ? '精修蒙版 · ' : '添加蒙版 · ') + target.name);
    ids.add(target.id);
    design = parseDesign(design);
  }
  let slices = parent?.creation?.slices;
  if (a.copy || a.slice) {
    if (!scope?.wholeBoard || scope.mode !== 'all') throw Error('复制、切片需要整板新增图层权限');
    design = structuredClone(design);
    if (a.copy) {
      const source = boardTree(design.elements).get(a.copy.elementId);
      if (!source?.editable) throw Error('复制来源不可用');
      for (const item of walkElements([source.el]))
        if (item.type === 'image') checkMatteAccess(item, r.originalId);
      const layer = standalone(design.elements, a.copy.elementId);
      layer.x = a.copy.x ?? layer.x;
      layer.y = a.copy.y ?? layer.y;
      design.elements.push(layer);
      notes.push('独立副本 · ' + layer.name);
    }
    if (a.slice) {
      slices = await splitLayer(design, a.slice, r.assets);
      notes.push('切片 × ' + slices.boxes.length + ' · 保留原图并隐藏');
    }
    design = parseDesign(design);
  }
  if (scope) design = evaluateBoard(base, design, scope).design;
  if (JSON.stringify(design) === JSON.stringify(base)) throw Error('没有可交付的变化');
  const fields = ({ children, ...own }: DesignElement) => JSON.stringify(own);
  const before = new Map(walkElements(base.elements).map((e) => [e.id, fields(e)]));
  const after = walkElements(design.elements);
  for (const e of after) if (before.get(e.id) !== fields(e)) ids.add(e.id);
  for (const id of before.keys()) if (!after.some((e) => e.id === id)) ids.add(id);
  const count =
    (parent?.creation?.count ?? parent?.operations.length ?? 0) +
    ops.length +
    Number(!!a.replacement) +
    Number(!!mask) +
    Number(!!a.tool) +
    Number(!!a.copy) +
    (a.slice ? slices!.boxes.length : 0);
  if (count > 1000) throw Error('本稿累计修改已达 1000 项，请完成本次审阅');
  const creation: Draft = {
    assets: r.assets,
    slices,
    maskSamples,
    design,
    changed: [...ids],
    notes,
    programNotes,
    count,
    fingerprint,
    labels,
  };
  const choice: Choice = { title, summary: summary ?? parent?.summary, operations: [], creation };
  return { choice, key, trial };
}
