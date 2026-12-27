import { useEffect, useRef, useState } from 'react';
import { ImagePlus } from 'lucide-react';
import { type DesignDocument } from '@poster/design-schema';
import { Dialog, ErrorBox } from '../components/ui';
import { exportPoster } from '../canvas/PosterCanvas';
import { isLocalWorkspace, message } from '../services/api';
import { CreationAssets } from './assets';
import { readArtwork } from './import';
import './creation.css';

type Props = {
  base?: DesignDocument;
  close: () => void;
  apply: (doc: DesignDocument, name: string) => Promise<void> | void;
};
type Preview = Awaited<ReturnType<typeof readArtwork>> & { url: string };
export function ArtworkDialog({ base, close, apply }: Props) {
  const active = useRef<CreationAssets | null>(null);
  const [preview, setPreview] = useState<Preview>(),
    [error, setError] = useState(''),
    [busy, setBusy] = useState('');
  const input = useRef<HTMLInputElement>(null);
  async function choose(files: File[]) {
    if (busy || !files.length) return;
    active.current?.release();
    const assets = (active.current = new CreationAssets());
    setPreview(undefined);
    setError('');
    setBusy('正在检查作品…');
    try {
      const result = await readArtwork(files, assets, base);
      const canvas = result.design.canvas;
      const blob = await exportPoster(
        result.design,
        'png',
        Math.min(1, 1200 / Math.max(canvas.width, canvas.height)),
      );
      assets.check();
      setPreview({ ...result, url: URL.createObjectURL(blob) });
    } catch (e) {
      if (!assets.signal.aborted) setError(message(e));
      assets.release();
    } finally {
      if (assets === active.current) setBusy('');
    }
  }
  useEffect(() => () => active.current?.release(), []);
  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview.url);
    },
    [preview],
  );
  useEffect(() => {
    function paste(event: ClipboardEvent) {
      const files = Array.from(event.clipboardData?.files ?? []);
      if (files.length) {
        event.preventDefault();
        event.stopImmediatePropagation();
        void choose(files);
      }
    }
    window.addEventListener('paste', paste, true);
    return () => window.removeEventListener('paste', paste, true);
  });
  async function accept() {
    if (!preview || busy || !isLocalWorkspace()) return;
    setBusy('正在保存…');
    setError('');
    try {
      await active.current!.accept(preview.design, (d) => apply(d, preview.name));
      close();
    } catch (e) {
      setBusy('');
      setError(message(e));
    }
  }
  return (
    <Dialog
      title={base ? '接收作品' : '导入作品'}
      onClose={() => {
        if (busy !== '正在保存…') close();
      }}
    >
      <div
        className="creation-import"
        onDragOver={(e) => {
          e.stopPropagation();
          e.preventDefault();
        }}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          void choose(Array.from(e.dataTransfer.files));
        }}
      >
        <input
          type="file"
          accept="image/png,image/jpeg,image/webp,.json"
          multiple
          hidden
          ref={input}
          aria-label="选择作品文件"
          onChange={(e) => {
            void choose(Array.from(e.target.files ?? []));
            e.target.value = '';
          }}
        />
        <button className="creation-drop" onClick={() => input.current?.click()} disabled={!!busy}>
          {preview ? <img alt="作品预览" src={preview.url} /> : <ImagePlus size={32} strokeWidth={1.5} />}
          <strong>{busy || (preview ? '换一份作品' : '选择、拖入或粘贴图片')}</strong>
          {!preview && <small>PNG、JPEG 或 WebP · 单张最大 200 MB</small>}
        </button>
        {preview ? (
          <div>
            <strong>{preview.name}</strong>
            <p>{preview.description}</p>
            <p>
              画板 {preview.design.canvas.width} × {preview.design.canvas.height} px
            </p>
          </div>
        ) : (
          <p>可以直接交付成图。导入分层作品时，请同时选中 poster.creation/1 清单和图片。</p>
        )}
        <p>{base ? '接受后叠加在现有画板上，可一次撤销。' : '接受后在本地新建设计。'}只保存使用到的素材。</p>
        <ErrorBox error={error} />
        <footer>
          <button onClick={close} disabled={busy === '正在保存…'}>
            放弃
          </button>
          <button className="primary" onClick={accept} disabled={!preview || !!busy}>
            {base ? '接受并添加图层' : '接受并创建设计'}
          </button>
        </footer>
      </div>
    </Dialog>
  );
}
