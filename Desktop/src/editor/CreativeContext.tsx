import ExperiencePicker from '../experience/ExperiencePicker';
import { useEffect, useRef, useState } from 'react';

type Reference = { id: string; width: number; height: number; jpeg: string };
export type CreativeContext = { references: Reference[]; experience: string };
// Include the quoted 12k note, its attribution chain and line prefixes.
export const experienceLimit = 64000;
export const emptyContext: CreativeContext = { references: [], experience: '' };

// Re-encode only pixels. Never pass the original file, metadata, name, or a path to MCP.
async function prepareReference(file: File): Promise<Reference> {
  if (file.size > 20 * 1024 ** 2 || !['image/jpeg', 'image/png', 'image/webp'].includes(file.type))
    throw Error('请选择不超过 20 MB 的 JPG、PNG 或 WebP。');
  const image = await createImageBitmap(file);
  try {
    if (image.width * image.height > 48_000_000) throw Error('请先缩小到 4800 万像素以内。');
    const scale = Math.min(1, 1024 / Math.max(image.width, image.height));
    const canvas = document.createElement('canvas');
    const width = (canvas.width = Math.max(1, Math.round(image.width * scale)));
    const height = (canvas.height = Math.max(1, Math.round(image.height * scale)));
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(image, 0, 0, width, height);
    return {
      id: crypto.randomUUID(),
      width,
      height,
      jpeg: canvas.toDataURL('image/jpeg', 0.85).split(',')[1],
    };
  } finally {
    image.close();
  }
}

export function CreativeAttachments({
  value,
  change,
  authorized,
  authorize,
  loading,
  load,
  compact,
  experienceOpen,
}: {
  compact?: boolean;
  experienceOpen?: boolean;
  value: CreativeContext;
  change: (next: CreativeContext) => void;
  authorized: boolean;
  authorize: (consent: boolean) => void;
  loading: boolean;
  load: (state: boolean) => void;
}) {
  const { references, experience } = value;
  const [selecting, setSelecting] = useState(false);
  const [error, setError] = useState('');
  const details = useRef<HTMLDetailsElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      load(false);
    };
  }, [load]);
  useEffect(() => {
    if (experience && details.current) details.current.open = true;
  }, [experience]);
  async function add(files: File[]) {
    setError('');
    if (!files.length) return;
    if (files.length + references.length > 3) return setError('每轮最多 3 张参考图。');
    load(true);
    authorize(false);
    try {
      const next = [...references];
      for (const file of files) next.push(await prepareReference(file));
      if (alive.current) change({ references: next, experience });
    } catch (e) {
      setError(e instanceof DOMException ? '无法读取图片，请更换文件。' : String(e));
    } finally {
      if (alive.current) load(false);
    }
  }
  if (compact)
    return (
      <>
        <input
          ref={picker}
          aria-label="选择参考图"
          type="file"
          hidden
          multiple
          accept="image/png,image/jpeg,image/webp"
          onChange={(e) => {
            void add(Array.from(e.target.files ?? []));
            e.target.value = '';
          }}
        />
        <button
          className="m3-ref-button"
          disabled={loading || references.length >= 3}
          onClick={() => picker.current?.click()}
        >
          {loading ? '处理中…' : '＋ 参考图'}
        </button>
        {error && <small role="alert">{error}</small>}
        {experienceOpen && (
          <div className="m3-experience">
            <button disabled={loading} onClick={() => setSelecting(true)}>
              从经验库选择
            </button>
            {selecting && <ExperiencePicker onClose={() => setSelecting(false)} />}
            <textarea
              maxLength={experienceLimit}
              aria-label="经验参考"
              placeholder="本轮经验，仅共享文字"
              value={experience}
              onChange={(e) => change({ ...value, experience: e.target.value })}
            />
          </div>
        )}
      </>
    );
  return (
    <details className="creative-context" ref={details}>
      <summary>
        参考图与经验{references.length ? ' · ' + references.length + ' 张' : ''}
        {experience.trim() ? ' · 有经验' : ''}
      </summary>
      <p>最多 3 张参考图，仅供分析。经验只带入文字，不会添加到画板或素材库。</p>
      <input
        ref={picker}
        aria-label="选择参考图"
        type="file"
        hidden
        multiple
        accept="image/png,image/jpeg,image/webp"
        onChange={(e) => {
          void add(Array.from(e.target.files ?? []));
          e.target.value = '';
        }}
      />
      {references.map((ref, i) => (
        <div key={ref.id}>
          <img alt={'参考图 ' + (i + 1)} src={'data:image/jpeg;base64,' + ref.jpeg} />
          <span>
            参考 {i + 1} · {ref.width} × {ref.height}
          </span>
          <button
            disabled={loading}
            onClick={() => change({ ...value, references: references.filter((r) => r !== ref) })}
          >
            移除
          </button>
        </div>
      ))}
      <button disabled={loading || references.length >= 3} onClick={() => picker.current?.click()}>
        {loading ? '本机处理图片中…' : '添加参考图'}
      </button>
      {error && <p role="alert">{error}</p>}
      <button disabled={loading} onClick={() => setSelecting(true)}>
        从经验库选择
      </button>
      {selecting && <ExperiencePicker onClose={() => setSelecting(false)} />}
      <textarea
        aria-label="经验参考"
        disabled={loading}
        value={experience}
        maxLength={experienceLimit}
        placeholder="可选 · 可编辑本轮经验，仅带入文字"
        onChange={(e) => change({ ...value, experience: e.target.value })}
      />
      {experience && (
        <button disabled={loading} onClick={() => change({ ...value, experience: '' })}>
          移除经验
        </button>
      )}
      {(references.length > 0 || experience.trim()) && (
        <label>
          <input
            type="checkbox"
            checked={authorized}
            disabled={loading}
            onChange={(e) => authorize(e.target.checked)}
          />
          仅本次共享时，允许配对客户端及其模型服务读取以上参考图缩略图和经验。停止共享可阻止后续读取，已发送内容无法撤回。
        </label>
      )}
    </details>
  );
}
