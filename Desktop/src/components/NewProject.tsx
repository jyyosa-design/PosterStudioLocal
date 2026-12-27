import {openPoster} from '../services/portable';
import {useRef} from 'react';
import { FileUp, ArrowLeftRight } from 'lucide-react';
import { lazy, Suspense, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { blankDesign, type Project } from '@poster/design-schema';
import { api, body, message, isLocalWorkspace } from '../services/api';
import { Dialog, Field, ErrorBox, Spinner } from './ui';
const Import = lazy(() => import('../psd/PsdImportDialog').then((m) => ({ default: m.PsdImportDialog })));
const sizes = [
  [1080, 1080, '方形海报'],
  [1080, 1350, '社交媒体'],
  [1080, 1920, '竖版海报'],
  [1920, 1080, '横版展示'],
  [1200, 628, '推广横幅'],
  [750, 2000, '电商长图'],
];
export function NewProject({ onClose }: { onClose: () => void }) {
  const nav = useNavigate();
  const input = useRef<HTMLInputElement>(null);
  const [name, setName] = useState('未命名海报');
  const [folder, setFolder] = useState('');
  const [size, setSize] = useState([1080, 1350]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [psd, setPsd] = useState(false);
  const tooLarge = size[0] * size[1] > 24_000_000;
  if (psd)
    return (
      <Suspense fallback={<Spinner />}>
        <Import onClose={() => setPsd(false)} onImported={(p) => nav('/editor/' + p.id)} />
      </Suspense>
    );
  return (
    <Dialog title="新建设计" onClose={() => !busy && onClose()}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            const design = blankDesign(size[0], size[1]);
            const p = await api<Project>('/projects', { method: 'POST', body: body({ name, folder, design }) });
            nav(`/editor/${p.id}`);
          } catch (e) {
            setError(message(e));
          } finally {
            setBusy(false);
          }
        }}
      >
        <Field label="项目名称">
          <input required maxLength={200} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="客户 / 文件夹">
          <input value={folder} onChange={(e) => setFolder(e.target.value)} placeholder="例如：春季品牌活动" />
        </Field>
        <div className="size-presets">
          {sizes.map(([w, h, label]) => (
            <button
              type="button"
              aria-pressed={size[0] === w && size[1] === h}
              className={size[0] === w && size[1] === h ? 'active' : ''}
              key={label}
              onClick={() => setSize([Number(w), Number(h)])}
            >
              <i
                aria-hidden="true"
                style={{ aspectRatio: Number(w) / Number(h), width: Math.min(1, Number(w) / Number(h)) * 19 }}
              />
              <b>{label}</b>
              <small>
                {w} × {h}
              </small>
            </button>
          ))}
        </div>
        <div className="row custom-size">
          <Field label="宽度 px">
            <input
              type="number"
              min="64"
              max="8000"
              required
              value={size[0] || ''}
              onChange={(e) => setSize([+e.target.value, size[1]])}
            />
          </Field>
          <button
            type="button"
            className="icon"
            title="交换宽高"
            aria-label="交换宽高"
            onClick={() => setSize([size[1], size[0]])}
          >
            <ArrowLeftRight size={16} />
          </button>
          <Field label="高度 px">
            <input
              type="number"
              min="64"
              max="8000"
              required
              value={size[1] || ''}
              onChange={(e) => setSize([size[0], +e.target.value])}
            />
          </Field>
        </div>
        <p className="hint">保存至本机工作区 · 单边 64–8000 px</p>
        <ErrorBox error={tooLarge ? '画布超过 2400 万像素，请降低宽度或高度。' : error} />
        <input ref={input} hidden type="file" accept=".poster,.json" aria-label="选择海报工程"
          onChange={async e=>{
            const file=e.target.files?.[0];
            e.target.value='';
            if(!file)return;
            setBusy(true);
            try{const p=await openPoster(file);nav('/editor/'+p.id);}
            catch(error){setError(message(error));}
            finally{setBusy(false);}
          }}/>
        <footer>
          <button type="button" disabled={busy} onClick={()=>input.current?.click()}>打开工程</button>
          <button type="button" className="psd-start" disabled={busy} onClick={() => setPsd(true)}>
            <FileUp size={15} />
            导入 PSD
          </button>
          <button type="button" onClick={onClose}>
            取消
          </button>
          <button className="primary" disabled={busy || tooLarge || !name.trim()}>
            {busy ? <Spinner /> : '创建设计'}
          </button>
        </footer>
      </form>
    </Dialog>
  );
}
