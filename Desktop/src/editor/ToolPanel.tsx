import { placedImage } from './imagePlacement';

import {directory} from '../services/directory';
import { useFavoriteImages } from '../services/favoriteImages';
import type { Picture } from '../components/ImageLibrary';
import { Star } from 'lucide-react';
import { AssetImage } from '../components/AssetImage';
import { useRef, useState } from 'react';
import { Upload, Search } from 'lucide-react';
import { elementDefaults, type User } from '@poster/design-schema';
import { upload, message } from '../services/api';
import { useEditor, type GroupAction } from '../stores/editorStore';
import { LayersPanel } from './LayersPanel';
import { BackgroundControl } from './Controls';
import { ErrorBox, Spinner } from '../components/ui';
import { PresetPanel } from './PresetPanel';
export type Tool = 'images' | 'text' | 'components' | 'shapes' | 'background' | 'layers';
const labels = {
  images: '图片素材',
  text: '文字',
  components: '设计组件',
  shapes: '图形',
  background: '画布与背景',
};
export function ToolPanel({
  tool,
  user,
  onGroupAction,
}: {
  tool: Tool;
  user: User;
  onGroupAction: (action: GroupAction) => void;
}) {
  const store = useEditor();
  const stars = useFavoriteImages(tool === 'images');
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  async function uploadFiles(files: FileList | null) {
    if (!files) return;
    setBusy(true);
    setError('');
    try {
      for (const file of Array.from(files)) {
        const a = await upload(file);
        insert(a);
      }
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  }
  function insert(a: Picture) {
    const state = useEditor.getState();
    state.add(placedImage(state.present, a));
  }
  if (tool === 'layers') return <LayersPanel onAction={onGroupAction} />;
  if (tool === 'text' || tool === 'components')
    return <PresetPanel key={tool} kind={tool === 'text' ? 'typography' : 'component'} user={user} />;
  return (
    <>
      <div className="panel-title">{labels[tool]}</div>
      <ErrorBox error={error || stars.error} />
      {tool === 'images' && (
        <>
          <div className="panel-section">
            <div className="search">
              <Search size={14} />
              <input
                aria-label="搜索图片素材"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="搜索…"
              />
            </div>
          </div>
          <section className="panel-section">
            <button className="full primary" disabled={busy} onClick={() => input.current?.click()}>
              {busy ? <Spinner /> : <Upload size={15} />}上传图片
            </button>
            <input
              hidden
              multiple
              ref={input}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={(e) => void uploadFiles(e.target.files)}
            />
            <p className="hint">图片按原比例完整放入，超出画板时缩小。需要裁切时，在图片属性中选「铺满画板」。</p>
          </section>
          <div className="mini-assets">
            {stars.items
              .filter((a) => a.name.toLowerCase().includes(q.trim().toLowerCase()))
              .map((a) => (
                <div key={a.url} className="star-card">
                  <button className="star-insert" onClick={() => insert(a)} title={(a.id ? '添加 ' : '添加收藏 ') + a.name}>
                    <AssetImage alt={a.name} src={a.thumbnailUrl} loading="lazy" />
                    <span>{a.name}</span>
                  </button>
                  <button
                    className="star-remove"
                    aria-label={'从图片素材移除 ' + a.name}
                    title="移除收藏，保留原图"
                    disabled={!!stars.busy}
                    onClick={() => void stars.toggle(a, false)}
                  >
                    <Star size={14} fill="currentColor" />
                  </button>
                </div>
              ))}
          </div>

        </>
      )}
      {tool === 'shapes' && (
        <section className="panel-section">
          <p className="hint">添加基础图形，构建你自己的视觉语言。</p>
          <div className="shape-grid">
            {(['rect', 'ellipse', 'line'] as const).map((type, i) => (
              <button
                key={type}
                onClick={() =>
                  store.add(
                    elementDefaults(type, {
                      width: 300,
                      height: type === 'line' ? 1 : 300,
                      fill: store.present.theme.primary ?? '#bdff41',
                      strokeWidth: type === 'line' ? 4 : 0,
                      name: ['矩形', '圆形', '线条'][i],
                    }),
                  )
                }
              >
                <span className={`shape-icon ${type}`} />
                {['矩形', '圆形', '线条'][i]}
              </button>
            ))}
            {[
              {
                name: '三角形',
                points: [
                  { x: 0.5, y: 0 },
                  { x: 1, y: 1 },
                  { x: 0, y: 1 },
                ],
                shape: 'polygon(50% 0,100% 100%,0 100%)',
              },
              {
                name: '菱形',
                points: [
                  { x: 0.5, y: 0 },
                  { x: 1, y: 0.5 },
                  { x: 0.5, y: 1 },
                  { x: 0, y: 0.5 },
                ],
                shape: 'polygon(50% 0,100% 50%,50% 100%,0 50%)',
              },
              {
                name: '斜切面板',
                points: [
                  { x: 0.2, y: 0 },
                  { x: 1, y: 0 },
                  { x: 0.8, y: 1 },
                  { x: 0, y: 1 },
                ],
                shape: 'polygon(20% 0,100% 0,80% 100%,0 100%)',
              },
            ].map((item) => (
              <button
                key={item.name}
                onClick={() =>
                  store.add(
                    elementDefaults('rect', {
                      name: item.name,
                      points: item.points,
                      width: 300,
                      height: 300,
                      fill: store.present.theme.primary ?? '#bdff41',
                    }),
                  )
                }
              >
                <span className="shape-icon" style={{ clipPath: item.shape }} />
                {item.name}
              </button>
            ))}
          </div>
        </section>
      )}
      {tool === 'background' && <BackgroundControl />}
    </>
  );
}
