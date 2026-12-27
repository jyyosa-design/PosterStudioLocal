import { type DesignDocument } from '@poster/design-schema';
import { sampleLayer } from '../canvas/analysis';
import { exportPoster } from '../canvas/PosterCanvas';
import {checkMatteAccess,grayMatte} from './maskEdit';
import { writable,boardTree, evaluateBoard } from '../editor/boardReview';
import { inspectSchema } from '../editor/inspectPixels';
import { reviewDesign, type RoundDrafts } from './drafts';

export type RenderFile = { id: string; blob: Blob; key?: string };
const maxEdge = 8192;
const maxArea = 4096 * 4096;

// No file paths or original bytes enter this path. The viewport is in the
// board or the unrotated layer's own coordinates, including the current mask.
export async function renderSnapshot(
  base: DesignDocument,
  r: RoundDrafts,
  a: Record<string, unknown>,
  isolated: boolean,
) {
  if (!r.board) throw Error('请升级编辑器和本机桥并重新配对');
  const { trialKey, proposalKey, elementId, region } = inspectSchema.parse({
    trialKey: a.trialKey,
    proposalKey: a.proposalKey,
    elementId: a.elementId,
    region: a.region,
  });
  const key = trialKey ?? proposalKey ?? r.continuation?.fromKey;
  const choice = key !== undefined ? (proposalKey ? r.proposals : r.trials).get(key) : undefined;
  if (key !== undefined && !choice) throw Error('未找到本轮方案或试排');
  const doc = choice ? reviewDesign(base, choice, r.board) : base;
  if (choice) evaluateBoard(base, doc, r.board.scope);
  const tree = boardTree(doc.elements);
  const node = elementId !== undefined ? tree.get(elementId) : undefined;
  if (elementId !== undefined && (!isolated || !node?.editable || node.clipBase))
    throw Error('仅可导出已授权的可见独立图层，剪贴层请改用合成区域');
  if(a.action==='export_mask'){
    const mask=node?.el.brushMask;
    if(!node||!mask||region||!writable(tree,r.board.scope).has(node.el.id))throw Error('需要范围内带蒙版的独立图层，不能指定区域');
    checkMatteAccess(node.el,r.originalId);
    const blob=await grayMatte(mask);
    const file:RenderFile={id:crypto.randomUUID(),blob,key};
    return {file,meta:{elementId,key,renderId:file.id,mime:'image/png',size:blob.size,space:'mask',width:mask.width,height:mask.height,transparent:false,disabled:!!mask.disabled}};
  }
  const area = region ?? { x: 0, y: 0, width: 1, height: 1 };
  const { width: sw, height: sh } = node?.el ?? doc.canvas;
  const x = Math.min(Math.ceil(sw) - 1, Math.round(sw * area.x)),
    y = Math.min(Math.ceil(sh) - 1, Math.round(sh * area.y));
  const width = Math.min(sw - x, Math.max(1, Math.round(sw * area.width)));
  const height = Math.min(sh - y, Math.max(1, Math.round(sh * area.height)));
  const crop = { x: x / sw, y: y / sh, width: width / sw, height: height / sh };
  const k = Math.min(1, maxEdge / Math.max(width, height), Math.sqrt(maxArea / Math.max(1, width * height)));
  const w = Math.max(1, Math.round(width * k)),
    h = Math.max(1, Math.round(height * k));
  const transparent = !!node || a.transparent === true;
  let blob: Blob;
  if (node) {
    const canvas = await sampleLayer(node.el, Math.max(w, h), crop, true);
    blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((b) => (b ? resolve(b) : reject(Error('图层导出失败'))), 'image/png');
    });
  } else {
    blob = await exportPoster(doc, 'png', k, transparent, 1, { x, y, width, height });
  }
  const file: RenderFile = { id: crypto.randomUUID(), blob, key };
  const meta = {
    elementId,
    renderId: file.id,
    mime: 'image/png',
    size: blob.size,
    space: node ? 'layer' : 'board',
    source: trialKey ? 'trial' : proposalKey ? 'proposal' : key ? 'parent' : 'current',
    key,
    transparent,
    sourceWidth: sw,
    sourceHeight: sh,
    width: w,
    height: h,
    region: crop,
    scaleX: w / width,
    scaleY: h / height,
  };
  return { file, meta };
}
