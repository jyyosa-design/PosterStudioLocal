import { isLocalWorkspace } from '../services/api';
export { ExportDialog } from './ExportDialog';
import { useEffect, useState } from 'react';
import { Download, RotateCcw, Check, Clock } from 'lucide-react';
import type { DesignDocument, Project, ProjectVersion } from '@poster/design-schema';
import { api, body, message } from '../services/api';
import { Dialog, Field, ErrorBox, Spinner, date, Empty } from '../components/ui';
import { TemplatePreview } from '../components/TemplatePreview';
import { exportPoster } from '../canvas/PosterCanvas';
export function PreviewDialog({ design, onClose }: { design: DesignDocument; onClose: () => void }) {
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    let objectUrl = '';
    exportPoster(design, 'png', Math.min(1, 1400 / Math.max(design.canvas.width, design.canvas.height)))
      .then((b) => {
        objectUrl = URL.createObjectURL(b);
        if (live) setUrl(objectUrl);
        else URL.revokeObjectURL(objectUrl);
      })
      .catch((e) => setError(message(e)));
    return () => {
      live = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [design]);
  return (
    <Dialog title="设计预览" onClose={onClose} wide>
      <div className="poster-preview">
        {url ? <img src={url} alt="完整海报预览" /> : error ? <ErrorBox error={error} /> : <Spinner />}
      </div>
    </Dialog>
  );
}
export function HistoryDialog({
  project,
  onRestore,
  onClose,
}: {
  project: Project;
  onRestore: (p: Project) => void;
  onClose: () => void;
}) {
  const [versions, setVersions] = useState<ProjectVersion[]>([]);
  const [selected, setSelected] = useState<ProjectVersion | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api<ProjectVersion[]>(`/projects/${project.id}/versions`)
      .then((v) => {
        setVersions(v);
        setSelected(v[0] ?? null);
      })
      .catch((e) => setError(message(e)));
  }, [project.id]);
  return (
    <Dialog title="版本历史" onClose={onClose} wide>
      <div className="history-layout">
        <div className="version-list">
          <p className="hint">保留最近 30 个已保存版本</p>
          {versions.map((v) => (
            <button className={v.id === selected?.id ? 'active' : ''} key={v.id} onClick={() => setSelected(v)}>
              <Clock size={15} />
              <span>
                <b>版本 {v.version}</b>
                <small>{date(v.createdAt)}</small>
              </span>
            </button>
          ))}
          {!versions.length && <Empty>暂无历史版本</Empty>}
        </div>
        <div className="version-preview">{selected && <TemplatePreview design={selected.design} />}</div>
      </div>
      <ErrorBox error={error} />
      <footer>
        <button onClick={onClose}>关闭</button>
        <button
          className="primary"
          disabled={!selected || busy}
          onClick={async () => {
            if (!selected || !confirm(`恢复到版本 ${selected.version}？当前未保存的修改将被替换。`)) return;
            setBusy(true);
            try {
              const p = await api<Project>(`/projects/${project.id}/restore`, {
                method: 'POST',
                body: body({ versionId: selected.id, version: project.version }),
              });
              onRestore(p);
              onClose();
            } catch (e) {
              setError(message(e));
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? <Spinner /> : <RotateCcw size={15} />}恢复此版本
        </button>
      </footer>
    </Dialog>
  );
}
export function SaveTemplateDialog({ design, onClose }: { design: DesignDocument; onClose: () => void }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  return (
    <Dialog title={isLocalWorkspace() ? '保存为本机模板' : '保存为团队模板'} onClose={onClose}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const data = Object.fromEntries(new FormData(e.currentTarget));
          setBusy(true);
          try {
            await api('/templates', {
              method: 'POST',
              body: body({
                ...data,
                tags: String(data.tags)
                  .split(/[,，]/)
                  .map((s) => s.trim())
                  .filter(Boolean),
                design,
              }),
            });
            setDone(true);
          } catch (e) {
            setError(message(e));
          } finally {
            setBusy(false);
          }
        }}
      >
        <Field label="模板名称">
          <input required name="name" />
        </Field>
        <Field label="设计风格">
          <select name="style">
            {['极简', '现代', '复古', '奢华'].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </Field>
        <Field label="行业类别">
          <input name="category" defaultValue="通用" required />
        </Field>
        <Field label="标签（以逗号分隔）">
          <input name="tags" placeholder="新品, 电商, 品牌" />
        </Field>
        <ErrorBox error={error} />
        {done && (
          <p className="success">
            <Check size={15} />
            已保存，可在模板列表查看。
          </p>
        )}
        <footer>
          <button type="button" onClick={onClose}>
            关闭
          </button>
          <button className="primary" disabled={busy || done}>
            {busy ? <Spinner /> : '保存模板'}
          </button>
        </footer>
      </form>
    </Dialog>
  );
}
