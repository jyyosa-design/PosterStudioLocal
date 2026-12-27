import { isCodeLayer, type DesignElement } from '@poster/design-schema';
import { Upload } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { ImageLibrary, type Picture } from '../components/ImageLibrary';
import { Dialog, ErrorBox, Spinner } from '../components/ui';
import { imageFor, previewImage } from '../canvas/PosterCanvas';
import { sampleLayer } from '../canvas/analysis';
import { upload, message } from '../services/api';
import { useEditor } from '../stores/editorStore';
import { pathTo } from '../stores/layerTree';

export function ReplaceImage({ element }: { element: DesignElement }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="full" disabled={element.locked} onClick={() => setOpen(true)}>
        <Upload size={15} />
        替换图片
      </button>
      {open && <Picker key={element.id} element={element} close={() => setOpen(false)} />}
    </>
  );
}

function Picker({ element, close }: { element: DesignElement; close: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [base] = useState(() => useEditor.getState().present);
  const [next, setNext] = useState<File | Picture>();
  const [decision, setDecision] = useState<'map' | 'remove'>();
  const [preview, setPreview] = useState<{ url: string; width: number; height: number }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const pick = (item: File | Picture) => {
    if (busy) return;
    if (item instanceof File && !['image/png', 'image/jpeg', 'image/webp'].includes(item.type)) {
      setError('请选择 PNG、JPEG 或 WebP 图片');
      return;
    }
    setNext(item);
    setDecision(undefined);
    setError('');
  };
  useEffect(() => {
    const paste = (event: ClipboardEvent) => {
      const file = event.clipboardData?.files[0];
      if (file) {
        event.preventDefault();
        event.stopPropagation();
        pick(file);
      }
    };
    window.addEventListener('paste', paste, true);
    return () => window.removeEventListener('paste', paste, true);
  }, [busy]);
  const mask = decision === 'remove' ? undefined : element.brushMask;
  useEffect(() => {
    setPreview(undefined);
    if (!next) return;
    let active = true;
    async function render(item: File | Picture) {
      const temp = item instanceof File ? await previewImage(item) : undefined;
      try {
        const src = item instanceof File ? temp!.src : item.url;
        const img = await imageFor(src);
        if (!active) return;
        const width = img.naturalWidth,
          height = img.naturalHeight;
        const canvas = await sampleLayer(
          {
            ...element,
            src,
            assetId: undefined,
            intrinsicWidth: width,
            intrinsicHeight: height,
            brushMask: mask,
            portrait: undefined,
            rawSource: undefined,
            program: element.program?.kind === 'edit' ? element.program : undefined,
          },
          512,
          undefined,
          true,
        );
        if (active) setPreview({ url: canvas.toDataURL(), width, height });
      } finally {
        temp?.release();
      }
    }
    render(next).catch((e) => {
      if (active) setError(message(e));
    });
    return () => {
      active = false;
    };
  }, [next, element, mask]);
  const remap =
    !!element.brushMask &&
    !!preview &&
    (preview.width !== element.intrinsicWidth || preview.height !== element.intrinsicHeight);
  async function confirm() {
    if (!next || !preview || busy || (remap && !decision)) return;
    setBusy(true);
    try {
      const a = next instanceof File ? await upload(next) : next;
      if (!alive.current) return;
      const store = useEditor.getState();
      if (store.present !== base || pathTo(base.elements, element.id).some((e) => e.locked))
        throw Error('图层已变化或锁定，请关闭后重试');
      // Masks occupy normalized source coordinates. Keep their original grid and
      // alpha intact, as in the renderer, to avoid resampling on every swap.
      store.patch(element.id, {
        src: a.url,
        assetId: a.id,
        intrinsicWidth: preview.width,
        intrinsicHeight: preview.height,
        brushMask: mask,
      });
      close();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      title="替换图片"
      wide
      onClose={() => {
        if (!busy) close();
      }}
    >
      <div
        className="replacement"
        onClick={(e) => e.stopPropagation()}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          const file = e.dataTransfer.files[0];
          if (file) pick(file);
        }}
      >
        {!next ? (
          <>
            <button className="full drop-box" onClick={() => input.current?.click()}>
              <Upload size={17} />
              选择文件，或拖入、粘贴图片
            </button>
            <input
              ref={input}
              hidden
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) pick(file);
              }}
            />
            <ImageLibrary compact replacement choose={pick} />
          </>
        ) : (
          <>
            <div className="replacement-check">
              {preview ? <img src={preview.url} alt="替换后单层预览" /> : !error && <Spinner />}
            </div>
            <p>
              {next.name} {preview && ' · ' + preview.width + ' × ' + preview.height} · 保留图框和位置
            </p>
            {isCodeLayer(element) && <p>替换将移除这个 Code 图层的源码与参数，可撤销。</p>}
            {element.linkId && <p>此图片已关联，替换会同步到关联图层。</p>}
            {(element.portrait ||
              element.rawSource ||
              (element.program && element.program.kind !== 'edit')) && (
              <p>换图后会清除原图专属的人像、RAW 或生成信息。</p>
            )}
            {element.brushMask && (
              <fieldset disabled={busy}>
                <legend>{remap ? '尺寸已变化，预览按新图比例映射蒙版，请选择处理方式' : '画笔蒙版'}</legend>
                <label>
                  <input
                    type="radio"
                    name="replacement-mask"
                    checked={decision === 'map' || (!remap && !decision)}
                    onChange={() => setDecision('map')}
                  />
                  保留并映射蒙版
                </label>
                <label>
                  <input
                    type="radio"
                    name="replacement-mask"
                    checked={decision === 'remove'}
                    onChange={() => setDecision('remove')}
                  />
                  移除蒙版
                </label>
              </fieldset>
            )}
          </>
        )}
        <ErrorBox error={error} />
      </div>
      <footer>
        {next && (
          <button
            disabled={busy}
            onClick={() => {
              setError('');
              setNext(undefined);
            }}
          >
            重新选择
          </button>
        )}
        <button disabled={busy} onClick={close}>
          取消
        </button>
        {next && (
          <button className="primary" disabled={busy || !preview || (remap && !decision)} onClick={confirm}>
            {busy ? <Spinner /> : '确认替换'}
          </button>
        )}
      </footer>
    </Dialog>
  );
}
