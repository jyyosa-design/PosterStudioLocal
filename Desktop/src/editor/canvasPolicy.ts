import { isCodeLayer, type DesignDocument } from '@poster/design-schema';
import { boardTree } from './boardReview';

export type EditMode = 'review' | 'draft' | 'direct';
export type EditGrant = 'review' | 'draft' | 'task' | 'project';
export type Checkpoint = {
  reviewId: string;
  before: DesignDocument;
  after: DesignDocument;
  revision: number;
  count: number;
};

// Keep the grant in the paired editor, never in model-provided arguments or shared storage.
export class CanvasPolicy {
  grant: EditGrant = 'review';
  task?: string;
  checkpoint?: Checkpoint;
  epoch = 0;
  private until = 0;
  choose(grant: EditGrant, id?: string) {
    this.epoch++;
    this.grant = grant;
    this.task = grant === 'task' ? id : undefined;
    this.until = Date.now() + 15 * 60_000;
  }
  begin(id: string) {
    if (this.grant === 'task') {
      if (this.task && this.task !== id) this.choose('review');
      else this.task = id;
    }
  }
  end(id: string) {
    if (this.task !== id) return false;
    this.choose('review');
    return true;
  }
  expired() {
    return this.grant === 'task' && Date.now() >= this.until;
  }
  mode(id: string): EditMode {
    if (this.grant === 'project') return 'direct';
    if (this.grant === 'task') return this.task === id && Date.now() < this.until ? 'direct' : 'review';
    return this.grant;
  }
  describe(id: string) {
    const mode = this.mode(id);
    return {
      mode,
      instruction:
        mode === 'draft'
          ? 'Use previewOnly and fromKey for intermediate work. Submit one final candidate for review.'
          : mode === 'direct'
            ? 'Ordinary board edits apply immediately. After applied:true re-read this reviewId before the next change. Native MCP: end the task with requestAccess:finishDirect. Clearing the board and linked edits require review.'
            : 'Submit for user review. Only the user can grant direct editing.',
    };
  }
  record(id: string, before: DesignDocument, after: DesignDocument, revision: number) {
    const old = this.checkpoint;
    const continuous = old?.reviewId === id && old.after === before && old.revision + 1 === revision;
    this.checkpoint = {
      reviewId: id,
      before: continuous ? old.before : before,
      after,
      revision,
      count: continuous ? old.count + 1 : 1,
    };
  }
  canRestore(doc: DesignDocument, revision: number) {
    return this.checkpoint?.after === doc && this.checkpoint.revision === revision;
  }
}

// A replacement of the entire existing layer tree is also a clear operation.
export function needsReview(before: DesignDocument, after: DesignDocument, linked: boolean) {
  if (linked) return true;
  const all = [...boardTree(before.elements).values()];
  const prior = all.filter((n) => !n.el.children && n.visible);
  const remaining = boardTree(after.elements);
  if (all.some(({el}) => isCodeLayer(el) &&
      JSON.stringify(el.program) !== JSON.stringify(remaining.get(el.id)?.el.program))) return true;
  return prior.length > 0 && !prior.some((n) => remaining.get(n.el.id)?.visible);
}
