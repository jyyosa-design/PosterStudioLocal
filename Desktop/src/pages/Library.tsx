import { readCatalog, useCatalogCopy } from '../services/catalog';
import {directory} from '../services/directory';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  Copy,
  Eye,
  FileUp,
  FolderOpen,
  Heart,
  Monitor,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { cloneDesign, type Project, type ProjectCard, type Template, type User } from '@poster/design-schema';
import { api, body, message, isLocalWorkspace } from '../services/api';
import { localUser } from '../services/localWorkspace';
import { TemplateArt, sortTemplates } from '../components/TemplateArt';
import { TemplatePreview } from '../components/TemplatePreview';
import { Empty, ErrorBox, Spinner, date, Dialog, Field } from '../components/ui';

const ArtworkDialog=lazy(()=>import('../creation/ArtworkDialog').then(m=>({default:m.ArtworkDialog})));
const PsdImportDialog = lazy(() =>
  import('../psd/PsdImportDialog').then((m) => ({ default: m.PsdImportDialog })),
);
const categories = { 全部: /.*/ };
const aspects = ['全部画幅', '竖版', '横版', '方形'] as const;
const shape = (t: Template) => {
  const { width: w, height: h } = t.design.canvas;
  return w > h ? '横版' : w < h ? '竖版' : '方形';
};
const tokens = (t: Template) => [t.name, t.style, t.category, ...t.tags].join(' ');

type Props = { mode: 'projects' | 'templates' | 'favorites'; user: User; onCreate: () => void };

function getFavorites(key: string): string[] {
  try {
    const ids = JSON.parse(localStorage.getItem(key) ?? '[]');
    if (Array.isArray(ids)) return ids;
  } catch {}
  return [];
}

export function Library({ mode, user, onCreate }: Props) {
  const nav = useNavigate();
  const [artwork,setArtwork]=useState(false);
  const projectMode = mode === 'projects',
    favoritesMode = mode === 'favorites';
  const favoritesKey = 'poster-favorites:' + user.id + (directory?.marker.id??'');
  const [favorites, setFavorites] = useState(() => getFavorites(favoritesKey));
  const [projects, setProjects] = useState<ProjectCard[]>([]);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [q, setQ] = useState(''),
    [category, setCategory] = useState<keyof typeof categories>('全部');
  const [style, setStyle] = useState(''),
    [aspect, setAspect] = useState<(typeof aspects)[number]>('全部画幅');
  const [folder, setFolder] = useState(''),
    [order, setOrder] = useState('recent');
  const [personal, setPersonal] = useState(false);
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(''),
    [tick, setTick] = useState(0);
  const [loading, setLoading] = useState(true),
    [psd, setPsd] = useState(false),
    [showFilters, setShowFilters] = useState(false);
  const [menu, setMenu] = useState(''),
    [renaming, setRenaming] = useState<ProjectCard | null>(null);
  const [preview, setPreview] = useState<Template | null>(null);
  const filterRef = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  useEffect(() => {
    let active = true;
    setLoading(true);
    const load = async () => {
      if (projectMode) {
        const result = await api<ProjectCard[]>('/projects?view=cards');
        if (active) setProjects(result);
      } else {
        const { items, warning } = await readCatalog<Template>('/templates');
        if (active) {
          setTemplates(sortTemplates(items));
          setError(warning);
        }
      }
    };
    load()
      .catch(async (e) => {
        if (!active) return;
        setError(message(e));
      })
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [projectMode, tick]);
  useEffect(() => {
    const outside = (e: PointerEvent) => {
      if (!filterRef.current?.contains(e.target as Node)) setShowFilters(false);
      if (!(e.target as HTMLElement).closest('.project-menu')) setMenu('');
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowFilters(false);
        setMenu('');
      }
      if (
        e.key === '/' &&
        !(e.target as HTMLElement).closest('input,textarea,select') &&
        !document.querySelector('dialog[open]')
      ) {
        e.preventDefault();
        search.current?.focus();
      }
    };
    const sync = (e: StorageEvent) => {
      if (e.key === favoritesKey) setFavorites(getFavorites(favoritesKey));
    };
    window.addEventListener('pointerdown', outside);
    window.addEventListener('keydown', key);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener('pointerdown', outside);
      window.removeEventListener('keydown', key);
      window.removeEventListener('storage', sync);
    };
  }, [favoritesKey]);
  const needle = q.trim().toLowerCase();
  const filtered = templates.filter(
    (t) =>
      (!favoritesMode || favorites.includes(t.id)) &&
      (!personal || !t.id.startsWith('builtin-')) &&
      (!style || t.style === style) &&
      (aspect === aspects[0] || shape(t) === aspect) &&

      categories[category].test(tokens(t)) &&
      (!needle ||
        [tokens(t), ...t.design.elements.map((e) => e.text ?? '')].join(' ').toLowerCase().includes(needle)),
  );
  const visibleProjects = projects
    .filter((p) => (!folder || folder === p.folder) && p.name.toLowerCase().includes(needle))
    .sort((a, b) =>
      order === 'recent' ? b.updatedAt.localeCompare(a.updatedAt) : a.name.localeCompare(b.name, 'zh-CN'),
    );
  const extraFilters = Number(!!style) + Number(aspect !== aspects[0]) + Number(personal);
  function reset() {
    setQ('');
    setCategory('全部');
    setStyle('');
    setAspect('全部画幅');
    setPersonal(false);
    setFolder('');
  }
  function favorite(t: Template) {
    const next = favorites.includes(t.id) ? favorites.filter((id) => id !== t.id) : [t.id, ...favorites];
    setFavorites(next);
    try {
      localStorage.setItem(favoritesKey, JSON.stringify(next));
    } catch {
      setError('应用存储不可用，收藏只能暂时保留。');
    }
  }
  async function perform(id: string, fn: () => Promise<void>) {
    if (busy) return;
    setError('');
    setBusy(id);
    setMenu('');
    try {
      await fn();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy('');
    }
  }
  function start(t: Template) {
    return perform(t.id, async () => {
      const p = await useCatalogCopy(t, (design) =>
        api<Project>('/projects', {
          method: 'POST',
          body: body({ name: t.name, templateId: t.id, design: cloneDesign(design), folder: '' }),
        }),
      );
      nav('/editor/' + p.id);
    });
  }
  function projectAction(p: ProjectCard, action: 'duplicate' | 'delete') {
    if (action === 'delete' && !confirm('永久删除「' + p.name + '」及其历史版本？')) return;
    void perform(p.id, async () => {
      await api('/projects/' + p.id + (action === 'duplicate' ? '/duplicate' : ''), {
        method: action === 'duplicate' ? 'POST' : 'DELETE',
      });
      setTick((v) => v + 1);
    });
  }
  function favButton(t: Template) {
    const saved = favorites.includes(t.id);
    return (
      <button
        className="icon favorite"
        aria-label={(saved ? '取消收藏 ' : '收藏 ') + t.name}
        aria-pressed={saved}
        title={saved ? '取消收藏' : '收藏模板'}
        onClick={() => favorite(t)}
      >
        <Heart size={17} fill={saved ? 'currentColor' : 'none'} />
      </button>
    );
  }
  function designCard(t: Template) {
    return (
      <article className="art-card" key={t.id}>
        <div className="art-frame">
          <button
            className="art-open"
            aria-label={'使用模板 ' + t.name}
            disabled={!!busy}
            onClick={() => void start(t)}
          >
            <TemplateArt template={t} />
            <span className="start-art">
              {busy === t.id ? (
                <Spinner />
              ) : (
                <>
                  使用模板
                  <ArrowUpRight size={16} />
                </>
              )}
            </span>
          </button>
          <button
            className="inspect-art"
            aria-label={'预览 ' + t.name}
            onClick={() => {
              setError('');
              setPreview(t);
            }}
          >
            <Eye size={16} />
          </button>
        </div>
        <div className="art-caption">
          <button
            className="art-name"
            onClick={() => {
              setError('');
              setPreview(t);
            }}
          >
            {t.name}
          </button>
          {favButton(t)}
        </div>
      </article>
    );
  }
  function projectCard(p: ProjectCard) {
    return (
      <article className="art-card" key={p.id}>
        <div className="art-frame">
          <button className="art-open" onClick={() => nav('/editor/' + p.id)} aria-label={'打开设计 ' + p.name}>
            {p.thumbnail && (!directory||p.thumbnail.startsWith("data:image/")) ? <img src={p.thumbnail} alt={p.name} /> : p.design && <TemplatePreview design={p.design} />}
            <span className="start-art">
              继续编辑
              <ArrowUpRight size={16} />
            </span>
          </button>
        </div>
        <div className="art-caption">
          <button className="art-name" onClick={() => nav('/editor/' + p.id)}>
            {p.name}
          </button>
          <div className="project-menu">
            <button
              aria-label={'管理 ' + p.name}
              aria-expanded={menu === p.id}
              className="icon"
              onClick={() => setMenu(menu === p.id ? '' : p.id)}
            >
              <MoreHorizontal size={19} />
            </button>
            {menu === p.id && (
              <div className="popover">
                <button
                  onClick={() => {
                    setError('');
                    setRenaming(p);
                    setMenu('');
                  }}
                >
                  <Pencil />
                  重命名与分组
                </button>
                <button onClick={() => projectAction(p, 'duplicate')}>
                  <Copy />
                  复制设计
                </button>
                <button onClick={() => projectAction(p, 'delete')}>
                  <Trash2 />
                  删除设计
                </button>
              </div>
            )}
          </div>
        </div>
        <small>
          {date(p.updatedAt)}
          {p.folder && ' · ' + p.folder}
        </small>
      </article>
    );
  }
  return (
    <div className="wrap library">
      <div className="library-bar">
        <div>
          <h2>{projectMode ? '我的设计' : favoritesMode ? '我的收藏' : '探索模板'}</h2>
          {mode === 'templates' && <p className="storage-note">本地模板 · 使用后创建独立副本</p>}
          {projectMode && <p className="storage-note"><Monitor size={14}/>设计自动保存在本机工作区</p>}
        </div>
        <div className="library-search">
          <Search size={17} />
          <input
            ref={search}
            type="text"
            placeholder={projectMode ? '搜索设计名称' : '搜索模板、风格或关键词'}
            value={q}
            aria-label="搜索"
            onChange={(e) => setQ(e.target.value)}
          />
          {q ? (
            <button
              className="icon"
              aria-label="清空搜索"
              onClick={() => {
                setQ('');
                search.current?.focus();
              }}
            >
              <X size={15} />
            </button>
          ) : (
            <kbd>/</kbd>
          )}
        </div>
        {projectMode && isLocalWorkspace() && user.role!=='editor' && <>
          <button className="import-psd" onClick={()=>setArtwork(true)}><FileUp size={16}/>导入作品</button>
          {artwork&&<Suspense fallback={<Spinner/>}><ArtworkDialog close={()=>setArtwork(false)}
            apply={async(design,name)=>{
              const {posterThumbnail}=await import('../canvas/PosterCanvas');
              const thumbnail=await posterThumbnail(design);
              const p=await api<Project>('/projects',{method:'POST',body:body({design,name,thumbnail})});
              nav('/editor/'+p.id);
            }}/></Suspense>}
        </>}
        {projectMode && user.role !== 'editor' && (
          <button className="import-psd" onClick={() => setPsd(true)}>
            <FileUp size={16} />
            导入 PSD
          </button>
        )}
      </div>
      {projectMode ? (
        <div className="project-controls">
          <select aria-label="文件夹筛选" value={folder} onChange={(e) => setFolder(e.target.value)}>
            <option value="">全部文件夹</option>
            {[...new Set(projects.map((p) => p.folder).filter(Boolean))].map((f) => (
              <option key={f}>{f}</option>
            ))}
          </select>
          <select aria-label="项目排序" value={order} onChange={(e) => setOrder(e.target.value)}>
            <option value="recent">最近编辑</option>
            <option value="name">按名称排序</option>
          </select>
        </div>
      ) : (
        <div className="browse-controls">
          <div className="categories" role="group" aria-label="主题分类">
            {(Object.keys(categories) as (keyof typeof categories)[]).map((c) => (
              <button key={c} aria-pressed={category === c} onClick={() => setCategory(c)}>
                {c}
              </button>
            ))}
          </div>
          <div className="filter-toggle" ref={filterRef}>
            <button onClick={() => setShowFilters(!showFilters)} aria-expanded={showFilters}>
              <SlidersHorizontal size={15} />
              筛选{extraFilters > 0 && ' · ' + extraFilters}
              <ChevronDown size={14} />
            </button>
            {showFilters && (
              <div className="popover filters">
                <Field label="画幅">
                  <select
                    aria-label="画幅筛选"
                    value={aspect}
                    onChange={(e) => setAspect(e.target.value as typeof aspect)}
                  >
                    {aspects.map((a) => (
                      <option key={a}>{a}</option>
                    ))}
                  </select>
                </Field>
                <Field label="设计风格">
                  <select aria-label="风格筛选" value={style} onChange={(e) => setStyle(e.target.value)}>
                    <option value="">全部风格</option>
                    {[...new Set(templates.map((t) => t.style))].map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </Field>
                {!directory&&<label className="checkbox">
                  <input type="checkbox" checked={personal} onChange={(e) => setPersonal(e.target.checked)} />
                  仅看{user === localUser ? '本机' : '团队'}保存的模板
                </label>}
                <div className="row">
                  <button onClick={reset}>重置</button>
                  <button className="primary" onClick={() => setShowFilters(false)}>
                    <Check size={15} />
                    查看 {filtered.length} 项
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
      {!preview && !renaming && <ErrorBox error={error} />}
      {projectMode && loading ? (
        <Empty>
          <Spinner />
        </Empty>
      ) : (
        <div className="art-grid">
          {projectMode && user.role !== 'editor' && projects.length > 0 && (
            <div className="art-card">
              <button className="art-frame new-project-tile" aria-label="从列表新建设计" onClick={onCreate}>
                <Plus size={28} strokeWidth={1.6} />新建设计
              </button>
            </div>
          )}
          {projectMode ? visibleProjects.map(projectCard) : filtered.map(designCard)}
        </div>
      )}
      {!loading && !(projectMode ? visibleProjects.length : filtered.length) && (
        <Empty>
          {projectMode && !q && !folder ? (
            <>
              <FolderOpen size={32} />
              {directory?'从空白画布、图片或 PSD 开始第一个设计。':'还没有设计，选一个模板或从空白画布开始。'}
              <div className="row">
                {!directory&&<Link to="/">浏览模板</Link>}
                {user.role !== 'editor' && (
                  <button className="primary" onClick={onCreate}>
                    <Plus size={16} />
                    新建设计
                  </button>
                )}
              </div>
            </>
          ) : favoritesMode && !favorites.length ? (
            <>
              <Heart size={31} />
              点击模板下方的爱心，就能在这里找到它。<Link to="/templates">去探索模板</Link>
            </>
          ) : (
            <>
              没有找到匹配的{projectMode ? '设计' : '模板'}
              <button onClick={reset}>清除筛选</button>
            </>
          )}
        </Empty>
      )}
      {psd && (
        <Suspense fallback={<Spinner />}>
          <PsdImportDialog onClose={() => setPsd(false)} onImported={(p) => nav('/editor/' + p.id)} />
        </Suspense>
      )}
      {preview && (
        <Dialog title="模板预览" wide onClose={() => setPreview(null)}>
          <div className="inspect-layout">
            <div className="inspect-cover">
              <TemplateArt template={preview} />
            </div>
            <section>
              <h2>{preview.name}</h2>
              <p>
                {preview.style} · {preview.category}
              </p>
              <p>
                {preview.design.canvas.width} × {preview.design.canvas.height} px ·{' '}
                {preview.design.elements.length} 个图层
              </p>
              <div className="row">
                <button className="primary" disabled={!!busy} onClick={() => void start(preview)}>
                  使用此模板
                  <ArrowUpRight size={17} />
                </button>
                {favButton(preview)}
              </div>
              {(!directory || preview.id.startsWith('local-')) && !preview.id.startsWith('builtin-') && user.role !== 'editor' && (
                <button
                  className="quiet"
                  disabled={!!busy}
                  onClick={() => {
                    if (confirm('确定删除模板「' + preview.name + '」？'))
                      void perform(preview.id, async () => {
                        await api('/templates/' + preview.id, { method: 'DELETE' });
                        setPreview(null);
                        setTick((v) => v + 1);
                      });
                  }}
                >
                  <Trash2 size={14} />
                  删除模板
                </button>
              )}
              <ErrorBox error={error} />
            </section>
          </div>
        </Dialog>
      )}
      {renaming && (
        <Dialog title="设计设置" onClose={() => setRenaming(null)}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void perform(renaming.id, async () => {
                const { id, name, folder, design, version, thumbnail } = renaming;
                // Retain the version seen when the card opened, even if the document changed.
                const doc = design ?? (await api<Project>('/projects/' + id)).design;
                await api('/projects/' + id, {
                  method: 'PUT',
                  body: body({ name, folder, design: doc, version, thumbnail: thumbnail ?? undefined }),
                });
                setRenaming(null);
                setTick((v) => v + 1);
              });
            }}
          >
            <Field label="设计名称">
              <input
                required
                maxLength={200}
                value={renaming.name}
                onChange={(e) => setRenaming({ ...renaming, name: e.target.value })}
              />
            </Field>
            <Field label="文件夹">
              <input
                value={renaming.folder}
                onChange={(e) => setRenaming({ ...renaming, folder: e.target.value })}
              />
            </Field>
            <ErrorBox error={error} />
            <footer>
              <button className="primary" disabled={!!busy || !renaming.name.trim()}>
                保存设置
              </button>
            </footer>
          </form>
        </Dialog>
      )}
    </div>
  );
}
