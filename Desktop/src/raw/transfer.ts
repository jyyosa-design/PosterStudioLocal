import {
  elementDefaults,
  blankDesign,
  parseDesign,
  type Project,
  type DesignDocument,
  type RawSource,
  type Asset,
} from '@poster/design-schema';
import { pathTo } from '../stores/layerTree';
import { api, body, upload } from '../services/api';

export type Destination = {
  id: string;
  version: number;
  name: string;
  layer?: string;
  rawSource?: RawSource;
};
type Transfer = { to: Destination; asset: Asset; source: RawSource; name: string };
let pending: Transfer | undefined;
// In-tab only. URL navigation, Back or a refresh cannot replay an insertion.
export function takeTransfer(project: Project) {
  const data = pending;
  pending = undefined;
  if (data?.to.id !== project.id) return;
  if (data.to.version !== project.version) throw Error('设计版本已改变，请从最新画板重新进入 RAW 处理。');
  return data;
}
export function place(base: DesignDocument, { to, asset, source, name }: Transfer) {
  const doc = structuredClone(base);
  const fields = {
    src: asset.url,
    assetId: asset.id,
    intrinsicWidth: asset.width,
    intrinsicHeight: asset.height,
    rawSource: source,
  };
  if (to.layer) {
    const path = pathTo(doc.elements, to.layer),
      layer = path.at(-1);
    if (
      !layer ||
      layer.type !== 'image' ||
      layer.rawSource?.sourceId !== source.sourceId ||
      path.some((l) => l.locked || !l.editable || l.linkId)
    )
      throw Error('图层已变化、锁定或关联，无法替换。请发送为新图层。');
    if (layer.program?.kind !== 'edit') delete layer.program;
    delete layer.portrait; // A new RAW crop can invalidate source coordinates.
    Object.assign(layer, fields);
    return { doc: parseDesign(doc), selected: [path[0].id] };
  }
  const scale = Math.min(doc.canvas.width / asset.width, doc.canvas.height / asset.height);
  const width = asset.width * scale,
    height = asset.height * scale;
  const layer = elementDefaults('image', {
    ...fields,
    fit: 'contain',
    name: name.slice(0, 190) + ' · RAW',
    width,
    height,
    x: (doc.canvas.width - width) / 2,
    y: (doc.canvas.height - height) / 2,
  });
  doc.elements.push(layer);
  return { doc: parseDesign(doc), selected: [layer.id] };
}
export async function sendDesign(blob: Blob, name: string, source: RawSource, to?: Destination) {
  if (to) {
    const latest = await api<Project>('/projects/' + to.id);
    if (latest.version !== to.version) throw Error('原设计有新版本，请返回设计重新进入。');
  }
  const asset = await upload(
    new File([blob], 'Developed.' + (blob.type === 'image/webp' ? 'webp' : 'png'), { type: blob.type }),
    'RAW 处理',
  );
  if (to) {
    pending = { to, asset, name, source };
    return to.id;
  }
  const base = blankDesign(Math.max(64, asset.width), Math.max(64, asset.height));
  const { doc: design } = place(base, { to: { id: '', version: 0, name }, asset, name, source });
  const project = await api<Project>('/projects', {
    method: 'POST',
    body: body({ name: name.slice(0, 190), design }),
  });
  return project.id;
}
