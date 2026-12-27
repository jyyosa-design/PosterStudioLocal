import { useEffect, useState } from 'react';
import { Plus, X, Copy } from 'lucide-react';
import { exampleLimit, experienceDraft, type Experience, type ExperienceDraft } from '@poster/design-schema';
import { Dialog, ErrorBox } from '../components/ui';
import { message } from '../services/api';

async function example(file: File) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 16 * 1024 * 1024)
    throw Error('请选择 16 MB 以内的 JPG、PNG 或 WebP 图片。');
  const image = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 1200 / Math.max(image.width, image.height));
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.86, 0.7, 0.5, 0.35]) {
      const result = canvas.toDataURL('image/jpeg', quality);
      if (result.length <= exampleLimit) return result;
    }
    throw Error('图片细节过多，请缩小后重试。');
  } finally {
    image.close();
  }
}

type Props = {
  base?: Experience;
  local: boolean;
  close: () => void;
  save: (draft: ExperienceDraft) => Promise<void>;
};
export function ExperienceForm({ base, local, close, save }: Props) {
  const [title, setTitle] = useState(base?.title ?? '');
  const [notes, setNotes] = useState(base?.notes ?? '');
  const [examples, setExamples] = useState(base?.examples ?? []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const dirty =
    title !== (base?.title ?? '') ||
    notes !== (base?.notes ?? '') ||
    (base ? examples !== base.examples : examples.length > 0);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      title={base ? '编辑经验' : '记录设计经验'}
      onClose={() => {
        if (!busy && (!dirty || confirm('放弃未保存的修改？'))) close();
      }}
    >
      <form
        className="xp-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy) void run(() => save(experienceDraft.parse({ title, notes, examples })));
        }}
      >
        <p>{local ? '仅写入已授权的本地文件夹。' : '保存后，同一工作室的成员都可以查看和复制。'}</p>
        <label>
          标题
          <input
            autoFocus
            disabled={busy}
            value={title}
            maxLength={100}
            required
            placeholder="例如：逆光人像的标题留白"
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        <label>
          设计方法
          <textarea
            disabled={busy}
            value={notes}
            maxLength={12000}
            rows={8}
            required
            placeholder={'什么场景适用？\n哪些做法得到了认可？\n下次要留意什么？'}
            onChange={(e) => setNotes(e.target.value)}
          />
        </label>
        <div>
          示例图 · {examples.length} / 3 <small>将压缩为白底 JPG</small>
        </div>
        <div className="xp-files">
          {examples.map((url, i) => (
            <div key={i}>
              <img src={url} alt={'示例 ' + (i + 1)} />
              <button
                type="button"
                disabled={busy}
                aria-label={'移除示例 ' + (i + 1)}
                onClick={() => setExamples(examples.filter((_, j) => j !== i))}
              >
                <X size={15} />
              </button>
            </div>
          ))}
          {examples.length < 3 && (
            <label>
              <Plus size={22} />
              添加图片
              <input
                type="file"
                multiple
                disabled={busy}
                aria-label="添加示例图"
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => {
                  const files = Array.from(e.target.files ?? []);
                  e.target.value = '';
                  void run(async () => {
                    if (files.length + examples.length > 3) throw Error('每条经验最多 3 张示例图。');
                    const next = [...examples];
                    for (const file of files) next.push(await example(file));
                    setExamples(next);
                  });
                }}
              />
            </label>
          )}
        </div>
        <ErrorBox error={error} />
        <div className="xp-actions">
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              run(async () => {
                await navigator.clipboard.writeText(title + '\n' + notes);
              })
            }
          >
            <Copy size={15} />
            复制草稿
          </button>
          <button className="primary" disabled={busy}>
            {busy ? '处理中…' : '保存经验'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
