import {
  isCodeLayer,
  programSchema,
  applyProposal,
  elementDefaults,
  parseDesign,
  findDesignElement,
  type DesignDocument,
  type Program,
  type DesignOperation,
} from '@poster/design-schema';
import { exportPoster, previewImage } from '../../canvas/PosterCanvas';
import { boardTree } from '../boardReview';
import { pathTo } from '../../stores/layerTree';
import { upload } from '../../services/api';
import { createProgramWorker } from '../../services/offline';
import type { Invocation } from './engine';

export type Task = { program: Program; target?: string; notes?: string[]; proposed?: Program };
export type Draft = {
  design: DesignDocument;
  id: string;
  blob?: Blob;
  backend?: string;
  preview?: boolean;
  release: () => void;
};

export function checkTask(base: DesignDocument, { program, target }: Task) {
  if (!target) {
    if (program.kind === 'edit') throw Error('请先选择一个可编辑图层。');
    return;
  }
  const path = pathTo(base.elements, target);
  const layer = path.at(-1);
  if (!layer || !boardTree(base.elements).get(target)?.editable)
    throw Error('请选择可见、未锁定的图层。');
  if (program.kind !== 'edit' && (!isCodeLayer(layer) || layer.program?.kind !== program.kind))
    throw Error('只能更新同类型的生成图层。');
  if (program.kind !== 'edit' && path.some(l => l.linkId)) throw Error('请先解除关联，避免影响其他画板。');
}

// CodePanel serializes frames under one AbortSignal. Keep only that gesture's
// worker warm. A new VM and timeout still apply to every frame.
const previews = new WeakMap<AbortSignal, Worker>();

function run(job: Invocation, signal: AbortSignal) {
  return new Promise<{ blob?: Blob; backend?: string; operations?: DesignOperation[] }>((resolve, reject) => {
    signal.throwIfAborted();
    const reuse = job.preview && job.program.kind === 'draw';
    const cached = reuse && previews.get(signal);
    const worker = cached || createProgramWorker();
    const dispose = () => {
      worker.terminate();
      previews.delete(signal);
      signal.removeEventListener('abort', dispose);
    };
    if (reuse && !cached) {
      previews.set(signal, worker);
      signal.addEventListener('abort', dispose, {once:true});
    }
    const abort = () => end('预览已取消');
    const timer = setTimeout(
      () => end('工具运行超时，请减少计算量。'),
      5500 + Math.ceil((job.rgba?.byteLength ?? 0) / 1600),
    );
    function end(reason?: string) {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      worker.onmessage = worker.onerror = worker.onmessageerror = null;
      if (!reuse || reason) dispose();
      if (reason) reject(Error(reason));
    }
    signal.addEventListener('abort', abort);
    worker.onmessage = ({ data }) => {
      end(data.error);
      if (!data.error) resolve(data);
    };
    worker.onerror = () => end('无法启动工具，已保留原图。');
    worker.onmessageerror = () => end('输出格式有误');
    try {
      worker.postMessage(job, job.rgba ? [job.rgba] : []);
    } catch {
      end('任务无法发送。');
    }
  });
}

export async function renderTask(base: DesignDocument, task: Task, signal: AbortSignal, preview = false): Promise<Draft> {
  checkTask(base, task);
  const { target } = task;
  const program = programSchema.parse(task.program);
  const layer = target ? findDesignElement(base.elements, target) : undefined;
  const size = program.kind === 'pixels' ? base.canvas : (layer ?? base.canvas);
  const scale =
    program.kind === 'pixels'
      ? 1
      : Math.min(
          1,
          8192 / Math.max(size.width, size.height),
          Math.sqrt(12000000 / (size.width * size.height)),
        );
  const width = Math.max(1, Math.round(size.width * scale)),
    height = Math.max(1, Math.round(size.height * scale));
  const job: Invocation = { program, width, height, preview };
  if (program.kind === 'pixels') {
    const doc = structuredClone(base);
    if (target) findDesignElement(doc.elements, target)!.visible = false;
    const bmp = await createImageBitmap(await exportPoster(doc, 'png', scale));
    try {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(bmp, 0, 0);
      job.rgba = ctx.getImageData(0, 0, width, height).data.buffer;
    } finally {
      bmp.close();
    }
  }
  const { operations, blob, backend } = await run(job, signal);
  signal.throwIfAborted();
  if (operations && target && program.kind === 'edit') {
    const list = operations.map((op) => {
      if (!op || typeof op !== 'object' || op.type === 'replace_image') throw Error('不支持此操作。');
      return { ...op, target: { elementId: target } };
    });
    const { design } = applyProposal(
      base,
      { ids: [target], mode: 'all' },
      { title: program.name, operations: list },
    );
    return { id: target, design, release: () => {} };
  }
  if (!blob) throw Error('没有可预览的结果。');
  const image = await previewImage(blob);
  try {
    signal.throwIfAborted();
    const design = structuredClone(base);
    const dest = target
      ? findDesignElement(design.elements, target)!
      : elementDefaults('image', {
          name: program.name,
          x: 0,
          y: 0,
          width: base.canvas.width,
          height: base.canvas.height,
          fit: 'contain',
        });
    delete dest.assetId;
    delete dest.portrait;
    Object.assign(dest, { src: image.src, intrinsicWidth: width, intrinsicHeight: height });
    if (!target) design.elements.push(dest);
    return { design: parseDesign(design), id: dest.id, blob, preview, backend, release: image.release };
  } catch (error) {
    image.release();
    throw error;
  }
}

// Only the user's explicit apply action can persist output. No VM input is used as an asset URL.
export async function materialize(draft: Draft, program: Program, keep: boolean) {
  if (draft.preview) throw Error('预览不能写入作品，请重新计算。');
  const design = structuredClone(draft.design);
  const dest = findDesignElement(design.elements, draft.id)!;
  if (keep) dest.program = program;
  else delete dest.program;
  parseDesign(design);
  if (draft.blob) {
    const a = await upload(
      new File([draft.blob], 'poster-tool.' + (draft.blob.type === 'image/webp' ? 'webp' : 'png'), {
        type: draft.blob.type,
      }),
      '设计工具',
    );
    Object.assign(dest, { assetId: a.id, src: a.url, intrinsicWidth: a.width, intrinsicHeight: a.height });
  }
  return parseDesign(design);
}
