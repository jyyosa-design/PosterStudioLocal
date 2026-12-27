import { z } from 'zod';
import {
  applyDesignOperations,
  DesignCommandError,
  MAX_OPERATIONS_PER_BATCH,
  operationsSchema,
  type CommandResources,
  type DesignOperation,
} from './design-commands.js';
import { walkElements, type DesignDocument } from './index.js';
export type ReviewMode = 'all' | 'layout' | 'content' | 'style' | 'image';
export interface ReviewScope {
  ids: string[];
  mode: ReviewMode;
  // Supplied by the editor, never taken from a proposal.
  wholeBoard?: boolean;
}
export type Proposal = { title: string;summary?:string; operations: DesignOperation[]; assets?: CommandResources['assets'] };
export const reviewCapabilities = {
  read: 'poster_get_active_selection', propose: 'poster_propose_changes',
  editorProtocol: 2, maxProposals: 4, wholeBoard: true, includePreview: true,
  operationsJson: true, maxWaitSeconds: 25,
} as const;

export function reviewBoardIds(d: DesignDocument) {
  return d.elements.filter(e => e.visible && e.editable && !e.locked).map(e => e.id);
}
export function canStartBlankReview(d: DesignDocument, scope: ReviewScope) {
  return scope.wholeBoard && scope.mode === 'all' && !scope.ids.length && !d.elements.length;
}

// Some MCP hosts project nested arguments onto the advertised keys. Both
// representations must go through the exact same strict operation validators.
export const proposalInputSchema = z.object({
  reviewId: z.string().uuid(),
  expectedVersion: z.number().int().positive(),
  idempotencyKey: z.string().min(8).max(100),
  title: z.string().trim().min(1).max(80),
  summary: z.string().trim().max(400).optional(),
  operations: operationsSchema.optional(),
  operationsJson: z.string().max(256000).optional()
    .describe('Only if client strips fields. JSON array string in place of operations.'),
}).strict().transform(({operations, operationsJson, ...meta}, ctx) => {
  if (operations && operationsJson === undefined) return {...meta, operations};
  if (!operations && operationsJson !== undefined) {
    let raw: unknown;
    try { raw = JSON.parse(operationsJson); } catch {
      ctx.addIssue({code:'custom', path:['operationsJson'], message:'operationsJson 不是合法的 JSON 数组字符串'});
      return z.NEVER;
    }
    if (Array.isArray(raw) && raw.length > MAX_OPERATIONS_PER_BATCH) {
      const extra = raw[MAX_OPERATIONS_PER_BATCH] as {type?:string;id?:string} | undefined;
      ctx.addIssue({
        code:'custom',
        path:['operations', MAX_OPERATIONS_PER_BATCH],
        message:`单批最多 ${MAX_OPERATIONS_PER_BATCH} 项操作（当前提交了 ${raw.length} 项，超出起始于第 ${MAX_OPERATIONS_PER_BATCH + 1} 项${extra?.type ? ' ' + extra.type : ''}），请拆批并用 fromKey 串接`,
      });
      return z.NEVER;
    }
    const parsed = operationsSchema.safeParse(raw);
    if (parsed.success) return {...meta, operations: parsed.data};
    for (const issue of parsed.error.issues.slice(0, 6)) {
      ctx.addIssue({...issue, path: ['operations', ...issue.path]});
    }
    return z.NEVER;
  }
  ctx.addIssue({code:'custom', message:`请仅传 operations 或 operationsJson，内容为 1–${MAX_OPERATIONS_PER_BATCH} 项有效操作的数组`});
  return z.NEVER;
});

// Assign once before preview so retries and accepting a subset retain layer IDs.
export function prepareReviewProposal(input: z.infer<typeof proposalInputSchema>, assets: Proposal['assets']): Proposal {
  const {title, summary, reviewId} = input;
  const operations = input.operations.map((op, i) => {
    if ((op.type === 'add_text' || op.type === 'add_shape' || op.type === 'add_image' || op.type === 'group_elements') && !op.id)
      return {...op, id: 'review-' + reviewId + '-' + i};
    return op;
  });
  return { title, summary, operations, assets };
}

export const reviewTypes = {
  layout: ['set_position', 'set_size', 'set_rotation'],
  content: ['update_text', 'replace_image'],
  style: ['set_layer_effects', 'set_style'],
  image: ['replace_image'],
};
export function allowedReviewOperations(scope: ReviewScope, d: DesignDocument) {
  if (scope.mode !== 'all') return reviewTypes[scope.mode];
  const types = [...new Set(Object.values(reviewTypes).flat())];
  if (scope.wholeBoard) {
    types.push('add_text', 'add_shape', 'add_image', 'set_background', 'resize_canvas', 'rename_element', 'align_elements');
    // Moving a clipping base or shifting a protected sibling would change other layers.
    if (walkElements(d.elements).every(e => e.visible && e.editable && !e.locked && !e.clipToBelow))
      types.push('reorder_elements', 'group_elements', 'delete_element');
  }
  return types;
}
// Revalidate on every subset, including linked text that changes indirectly.
export function applyProposal(d: DesignDocument, scope: ReviewScope, proposal: Proposal) {
  const ops = operationsSchema.parse(proposal.operations);
  const allowed = allowedReviewOperations(scope, d);
  const ids = new Set(scope.ids);
  const es = walkElements(d.elements);
  for (const e of es)
    if (ids.has(e.id) && e.children) for (const child of walkElements(e.children)) ids.add(child.id);
  const used = new Set(es.map(e => e.id));
  for (const [opIndex, op] of ops.entries()) {
    const tag = `第 ${opIndex + 1} 项 (operations[${opIndex}]: ${op.type}${'id' in op && op.id ? ', id=' + op.id : 'target' in op && op.target?.elementId ? ', target=' + op.target.elementId : ''}) `;
    if (op.type==='delete_element' && (!scope.wholeBoard || !allowed.includes(op.type) ||
        !d.elements.some(e=>e.id===op.target.elementId && scope.ids.includes(e.id))))
      throw new DesignCommandError('out_of_scope', tag + '仅能在可编辑整板范围删除已授权的顶层图层');
    if ((op.type === 'set_background' || op.type === 'resize_canvas') && allowed.includes(op.type)) continue;
    if (op.type === 'align_elements' || op.type === 'group_elements') {
      if (!allowed.includes(op.type) || op.targets.some(t => !t.elementId || !ids.has(t.elementId)))
        throw new DesignCommandError('out_of_scope', tag + '对齐或编组超出本轮范围');
      if (op.type === 'group_elements') {
        if (!op.id || used.has(op.id))
          throw new DesignCommandError('invalid_id', tag + '新建组需要唯一 ID');
        used.add(op.id);
        ids.add(op.id);
      }
      continue;
    }
    if (op.type === 'add_text' || op.type === 'add_image' || op.type === 'add_shape') {
      if (!allowed.includes(op.type))
        throw new DesignCommandError('out_of_scope', tag + '新建图层需要取消选区，使用整张画板和全部属性');
      if (!op.id || used.has(op.id))
        throw new DesignCommandError('invalid_id', tag + '新建图层需要唯一 ID');
      used.add(op.id);
      ids.add(op.id);
      continue;
    }
    if (
      !allowed.includes(op.type) ||
      !('target' in op) ||
      !op.target.elementId ||
      !ids.has(op.target.elementId)
    )
      throw new DesignCommandError('out_of_scope', tag + '提案超出所选图层或允许的编辑范围');
  }
  const result = applyDesignOperations(d, ops, {
    assets: proposal.assets,
    newId: () => {
      throw new Error('审阅期间不可临时生成图层 ID');
    },
  });
  if (result.changedElementIds.some((id) => !ids.has(id)))
    throw new DesignCommandError('out_of_scope', '有其他关联图层会一起变化，请一并选中或解除关联');
  if (JSON.stringify(result.design.boards) !== JSON.stringify(d.boards))
    throw new DesignCommandError('out_of_scope', '关联内容会修改其他画板，请先解除关联');
  return result;
}
