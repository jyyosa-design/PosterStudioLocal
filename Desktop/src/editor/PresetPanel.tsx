import { internalFolder, readCatalog, useCatalogCopy } from '../services/catalog';
import {directory} from '../services/directory';
import { placePreset } from '../canvas/geometry';
import { isLocalWorkspace } from '../services/api';
import { useEffect, useState } from 'react';
import { Search, Plus, Bookmark, Trash2, Layers } from 'lucide-react';
import {
  designFromSelection,
  elementDefaults,
  instantiatePreset,
  type DesignPreset,
  type PresetKind,
  type User,
} from '@poster/design-schema';
import { api, body, message } from '../services/api';
import { PresetPreview } from '../components/PresetPreview';
import { Dialog, Empty, ErrorBox, Field, Spinner } from '../components/ui';
import { useEditor } from '../stores/editorStore';
export function PresetPanel({ kind, user }: { kind: PresetKind; user: User }) {
  const store = useEditor(),
    [presets, setPresets] = useState<DesignPreset[]>([]),
    [q, setQ] = useState(''),
    [category, setCategory] = useState(''),
    [scope, setScope] = useState(''),
    [error, setError] = useState(''),
    [loading, setLoading] = useState(true),
    [saving, setSaving] = useState(false),
    [showSave, setShowSave] = useState(false);
  const typography = kind === 'typography';
  async function load() {
    setLoading(true);
    try {
      const { items: list, warning } = await readCatalog<DesignPreset>(`/presets?kind=${kind}`);
      const rank = (item: DesignPreset) =>
        item.scope !== 'builtin' ? 0 : item.id.includes('-studio-') ? 1 : 2;
      setPresets(list.sort((a, b) => rank(a) - rank(b)));
      setError(warning);
    } catch (e) {
      setError(message(e));
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    void load();
    setQ('');
    setCategory('');
    setScope('');
  }, [kind]);
  const filtered = presets.filter(
    (p) =>
      (!category || p.category === category) &&
      (!scope || p.scope === scope) &&
      `${p.name} ${p.category} ${p.tags.join(' ')}`.toLocaleLowerCase().includes(q.toLocaleLowerCase()),
  );
  const categories = [...new Set(presets.map((p) => p.category))];
  const selected = store.present.elements.filter((e) => store.selected.includes(e.id));
  async function insert(p: DesignPreset) {
    try {
      await useCatalogCopy(p, async (design) => {
        const layer = instantiatePreset({ ...p, design }, store.present.canvas, store.present.theme);
        store.add(placePreset(layer, store.present));
      });
      setError('');
    } catch (e) {
      setError(message(e));
    }
  }
  function quickAdd(index: number) {
    const options = [
      { name: '主标题', text: '在这里输入标题', fontSize: 80, fontWeight: 700 },
      { name: '副标题', text: '在这里输入副标题', fontSize: 46, fontWeight: 700 },
      { name: '正文', text: '在这里输入正文内容。', fontSize: 30, fontWeight: 400 },
      { name: '小字说明', text: 'DESIGNED FOR EVERYDAY LIFE / 产品信息', fontSize: 20, fontWeight: 400 },
      { name: '数字', text: '2026', fontSize: 110, fontWeight: 700 },
      { name: '竖排文字', text: '设计之美', fontSize: 46, fontWeight: 400, textDirection: 'vertical' as const },
    ];
    const opt = options[index],
      vertical = index === 5;
    const width = vertical ? 80 : Math.min(760, store.present.canvas.width * 0.8),
      height = vertical ? 260 : opt.fontSize * 2;
    store.add(
      placePreset(
        elementDefaults('text', {
          ...opt,
          width,
          height,
          x: (store.present.canvas.width - width) / 2,
          y: (store.present.canvas.height - height) / 2,
          fill: store.present.theme.textPrimary ?? '#172126',
          role: 'product.title',
        }),
        store.present,
      ),
    );
  }
  return (
    <>
      <div className="panel-title">
        {typography ? '文字排版' : '设计组件'}
        <span>{presets.length}</span>
      </div>
      <div className="preset-toolbar">
        <div className="search">
          <Search size={14} />
          <input
            aria-label={typography ? '搜索文字预设' : '搜索设计组件'}
            placeholder={typography ? '搜索标题、价格、卖点…' : '搜索组件…'}
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <select aria-label="预设来源" value={scope} onChange={(e) => setScope(e.target.value)}>
          <option value="">全部预设</option>
          <option value="builtin">内置设计</option>
          <option value="personal">我的预设</option>
          {(!isLocalWorkspace() || internalFolder()) && <option value="workspace">工作室共享</option>}
        </select>
        <button className="full" disabled={!selected.length} onClick={() => setShowSave(true)}>
          <Bookmark size={14} />
          保存选中为{typography ? '文字预设' : '组件'}
        </button>
      </div>
      <ErrorBox error={error} />
      {typography && !q && !scope && !category && (
        <section className="panel-section">
          <h3>快速添加</h3>
          <div className="quick-text-grid">
            {['主标题', '副标题', '正文', '小字说明', '数字', '竖排文字'].map((label, i) => (
              <button key={label} onClick={() => quickAdd(i)}>
                <Plus size={12} />
                {label}
              </button>
            ))}
          </div>
        </section>
      )}
      <div className="preset-categories" aria-label="预设分类">
        <button className={!category ? 'active' : ''} onClick={() => setCategory('')}>
          全部
        </button>
        {categories.map((c) => (
          <button key={c} className={category === c ? 'active' : ''} onClick={() => setCategory(c)}>
            {c}
          </button>
        ))}
      </div>
      {loading ? (
        <div className="panel-section">
          <Spinner />
          加载排版资源…
        </div>
      ) : (
        <div className="preset-list">
          {filtered.map((p) => (
            <article className="preset-card" key={p.id}>
              <button className="preset-insert" aria-label={`插入${p.name}`} onClick={() => insert(p)}>
                <PresetPreview design={p.design} name={p.name} />
                <span>
                  <b>{p.name}</b>
                  <small>
                    {p.scope === 'personal' ? '我的预设' : p.scope === 'workspace' ? '工作室共享' : p.category}
                  </small>
                </span>
              </button>
              {(!directory || p.id.startsWith('local-')) && p.scope !== 'builtin' &&
                (p.ownerId === user.id || (p.scope === 'workspace' && user.role === 'admin')) && (
                  <button
                    className="preset-delete"
                    aria-label={`删除预设${p.name}`}
                    onClick={async () => {
                      if (!confirm(`删除预设“${p.name}”？已插入项目的图层会保留。`)) return;
                      try {
                        await api(`/presets/${p.id}`, { method: 'DELETE' });
                        await load();
                      } catch (e) {
                        setError(message(e));
                      }
                    }}
                  >
                    <Trash2 size={13} />
                  </button>
                )}
            </article>
          ))}
          {!filtered.length && (
            <Empty>
              没有匹配的{typography ? '文字预设' : '组件'}
              <br />
              试试其他分类或搜索词。
            </Empty>
          )}
        </div>
      )}
      <p className="hint panel-section">
        <Layers size={12} />
        点击插入组合，在属性中选择子图层编辑，或解组后自由排版。
      </p>
      {showSave && (
        <Dialog
          title={typography ? '保存我的文字预设' : '保存设计组件'}
          onClose={() => !saving && setShowSave(false)}
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const data = new FormData(e.currentTarget);
              setSaving(true);
              try {
                const design = designFromSelection(selected);
                await api('/presets', {
                  method: 'POST',
                  body: body({
                    kind,
                    name: data.get('name'),
                    category: data.get('category'),
                    scope: data.get('scope'),
                    tags: [],
                    design,
                  }),
                });
                setShowSave(false);
                await load();
              } catch (e) {
                setError(message(e));
              } finally {
                setSaving(false);
              }
            }}
          >
            <p className="hint">将选中的完整图层结构保存，包含子文字、相对位置、效果与业务字段。</p>
            <Field label="预设名称">
              <input
                name="name"
                required
                maxLength={120}
                defaultValue={selected.length === 1 ? selected[0].name : ''}
              />
            </Field>
            <Field label="分类">
              <input
                name="category"
                required
                maxLength={80}
                defaultValue={typography ? '我的文字样式' : '我的组件'}
              />
            </Field>
            <Field label="可见范围">
              <select name="scope">
                <option value="personal">仅自己</option>
                {!isLocalWorkspace() && <option value="workspace">工作室共享</option>}
              </select>
            </Field>
            <ErrorBox error={error} />
            <footer>
              <button type="button" onClick={() => setShowSave(false)}>
                取消
              </button>
              <button className="primary" disabled={saving}>
                {saving ? <Spinner /> : <Bookmark size={14} />}保存预设
              </button>
            </footer>
          </form>
        </Dialog>
      )}
    </>
  );
}
