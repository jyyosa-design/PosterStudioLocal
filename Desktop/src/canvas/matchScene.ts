import { StaticCanvas } from 'fabric';
import type { DesignDocument } from '@poster/design-schema';
import { pathTo } from '../stores/layerTree';
import { sampleLayer } from './analysis';
import { objectFor, background, ensureFonts } from './PosterCanvas';
import { linkClippingLayers } from './layerEffects';
import { measureMatch, suggestMatch, managedStep, type MatchMode, type MatchOptions } from './match';

import { lowerLayers, selectAmbient } from './matchLayers';
export async function matchScene(
  doc: DesignDocument,
  elementId: string,
  mode: MatchMode,
  options: MatchOptions = {},
) {
  const chain = pathTo(doc.elements, elementId),
    target = chain.at(-1);
  if (
    !target ||
    !['group', 'image'].includes(target.type) ||
    chain.some((e) => e.locked || !e.visible || !e.editable || !e.opacity)
  )
    throw Error('请选择可见、可编辑的图片或图层组。');
  if (target.clipToBelow) throw Error('请先将剪贴图层和底图编组，再对整组进行匹配。');
  const frame = new DOMMatrix();
  const { elements: layers, skipped } = selectAmbient(
    lowerLayers(doc.elements, elementId, frame),
    options,
  );
  const prior = target.adjustments ?? [];
  const neutral = {
    ...target,
    adjustments: prior.filter((a) => !managedStep(a, mode, options.keepColor)),
  };
  const photo = options.photo;
  const scale = Math.min(1, 720 / Math.max(doc.canvas.width, doc.canvas.height));
  const stage = new StaticCanvas(document.createElement('canvas'), {
    width: Math.max(1, Math.round(doc.canvas.width * scale)),
    height: Math.max(1, Math.round(doc.canvas.height * scale)),
    enableRetinaScaling: false,
    renderOnAddRemove: false,
  });
  try {
    if (!photo) {
      await ensureFonts({ elements: layers });
      stage.backgroundColor = background(doc);
      stage.setZoom(scale);
      stage.add(
        ...linkClippingLayers(layers, await Promise.all(layers.map((e) => objectFor(e, scale)))),
      );
      stage.renderAll();
    }
    const image = await sampleLayer(neutral, 480);
    const pad = Math.ceil(Math.min(image.width, image.height) * 0.16);
    const c = document.createElement('canvas'),
      w = (c.width = image.width + 2 * pad),
      h = (c.height = image.height + 2 * pad);
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    const toLocal = new DOMMatrix()
      .translate(pad, pad)
      .scale(image.width / target.width, image.height / target.height)
      .multiply(frame.inverse());
    ctx.setTransform(toLocal.scale(1 / scale));
    ctx.drawImage(stage.getElement(), 0, 0);
    const bg = ctx.getImageData(0, 0, w, h).data;
    ctx.resetTransform();
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(image, pad, pad);
    // Clip subject statistics to the visible part of the board.
    ctx.globalCompositeOperation = 'destination-in';
    ctx.setTransform(toLocal);
    ctx.fillRect(0, 0, doc.canvas.width, doc.canvas.height);
    const fg = ctx.getImageData(0, 0, w, h).data;
    if (photo) {
      bg.set(fg);
      const cx = photo.x + photo.width / 2,
        cy = photo.y + photo.height / 2;
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const dx = (((x - pad + 0.5) / image.width - cx) * 2) / photo.width;
          const dy = (((y - pad + 0.5) / image.height - cy) * 2) / photo.height;
          if (dx * dx + dy * dy > 1) fg[(y * w + x) * 4 + 3] = 0;
        }
    }
    const stats = measureMatch(fg, bg, w, h, pad, photo);
    if (photo) stats.cutout = false;
    const proposal = suggestMatch(stats, target.id, mode, options, target);
    if (skipped) proposal.summary += ' · 已略过 ' + skipped + ' 个图层或组';
    return { stats, proposal, skipped };
  } finally {
    await stage.dispose();
  }
}
