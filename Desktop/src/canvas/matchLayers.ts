import type { DesignElement } from '@poster/design-schema';
import { pathTo } from '../stores/layerTree';
import type { MatchOptions } from './match';

export function lowerLayers(items: DesignElement[], id: string, frame?: DOMMatrix) {
  const chain = pathTo(items, id);
  function below(list: DesignElement[], depth: number): DesignElement[] {
    const e = chain[depth];
    if (!e) return [];
    const layers = list.slice(0, list.indexOf(e)).filter((item) => item.visible && item.opacity);
    frame?.translateSelf(e.x, e.y).rotateSelf(e.rotation);
    if (e.id !== id) {
      frame?.scaleSelf(
        e.width / (e.intrinsicWidth ?? e.width),
        e.height / (e.intrinsicHeight ?? e.height),
      );
      const children = below(e.children ?? [], depth + 1);
      if (children.length) layers.push({ ...e, children });
    }
    return layers;
  }
  return below(items, 0);
}

export function selectAmbient(layers: DesignElement[], options: MatchOptions) {
  let skipped = 0,
    found = false;
  function filter(list: DesignElement[]): DesignElement[] {
    const out: DesignElement[] = [];
    let clipped = false;
    for (const e of list) {
      if (!e.visible || !e.opacity) continue;
      if (options.referenceId) {
        if (e.id === options.referenceId) {
          found = true;
          out.push(e);
        } else if (e.children) {
          const children = filter(e.children);
          if (children.length) out.push({ ...e, children });
        }
        continue;
      }
      if (!e.clipToBelow) clipped = false;
      const type =
        e.type === 'text' ||
        /字幕|标题|文案|排版|字标|标志|水印|徽标|\b(?:title|subtitle|typography|logo|wordmark|watermark)\b/i.test(
          e.name,
        );
      const decor = /装饰|粒子|光斑|光晕|辉光|星点|特效|\b(?:glow|decor|particles|flare)\b/i.test(
        e.name,
      );
      if (options.sample !== 'all' && (clipped || type || (options.sample === 'base' && decor))) {
        skipped++;
        if (!e.clipToBelow) clipped = true;
        continue;
      }
      if (e.children) {
        const children = filter(e.children);
        if (children.length) out.push({ ...e, children });
        else if (!e.clipToBelow) clipped = true;
      } else out.push(e);
    }
    return out;
  }
  const elements = filter(layers);
  if (options.referenceId && !found) throw Error('请选择主体下方可见的参考图层。');
  return { elements, skipped };
}
