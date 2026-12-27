import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Cloud,
  Copy,
  Download,
  FolderOpen,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  ArrowUpRight,
  Files,
} from 'lucide-react';
import {
  experienceReference,
  type Experience,
  type ExperienceSummary,
  type User,
} from '@poster/design-schema';
import { currentAccount } from '../services/account';
import { message } from '../services/api';
import { ErrorBox, Spinner } from '../components/ui';
import { experienceStore } from './store';
import { ExperienceForm } from './ExperienceForm';
import './experience.css';

type Props = { pick?: (text: string) => void };
export default function ExperienceLibrary({ pick }: Props) {
  const user = currentAccount();
  if (!user) return <ErrorBox error="请重新登录查看经验。" />;
  return <Library key={user.id} user={user} pick={pick} />;
}

function Library({ user, pick }: Props & { user: User }) {
  const store = useMemo(() => experienceStore(user), [user]);
  const local = user.workspaceMode === 'local-only';
  const [items, setItems] = useState<ExperienceSummary[]>([]);
  const [entry, setEntry] = useState<Experience>();
  const [search, setSearch] = useState('');
  const [owner, setOwner] = useState('');
  const [form, setForm] = useState<Experience | null>();
  const [error, setError] = useState('');
  const [warning, setWarning] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(true);
  const generation = useRef(0);
  const detail = useRef<HTMLElement>(null);

  async function load(id?: string, refresh = true) {
    const key = ++generation.current;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      if (refresh) {
        const result = await store.list();
        if (key !== generation.current) return;
        setItems(result.items);
        setWarning(result.warning ?? '');
        setOwner('');
        setSearch('');
        if (!result.items.some((i) => i.id === id))
          id = result.items.find((i) => i.authorId === user.id)?.id ?? result.items[0]?.id;
      }
      const next = id ? await store.read(id) : undefined;
      if (key !== generation.current) return;
      setEntry(next);
      if (!refresh && detail.current) {
        detail.current.scrollTop = 0;
        if (window.innerWidth < 760) detail.current.scrollIntoView({ block: 'start' });
      }
    } catch (e) {
      if (key === generation.current) {
        setEntry(undefined);
        setError(message(e));
      }
    } finally {
      if (key === generation.current) setBusy(false);
    }
  }
  useEffect(() => {
    void load();
    return () => {
      generation.current++;
    };
  }, [store]);

  async function action(fn: () => Promise<void>) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await fn();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  function saved(next: Experience, status: string) {
    const { notes, examples, sources, ...summary } = next;
    setItems((prev) => [summary, ...prev.filter((row) => row.id !== next.id)]);
    setEntry(next);
    setSearch('');
    setOwner('');
    setError('');
    setNotice(status);
  }
  const groups = new Map<string, ExperienceSummary[]>();
  for (const row of items) {
    if (!groups.has(row.authorId)) groups.set(row.authorId, []);
    groups.get(row.authorId)!.push(row);
  }
  const authors = [...groups.keys()].sort((a, b) => Number(b === user.id) - Number(a === user.id));
  const label = (id: string) => (id === user.id ? '我的经验' : groups.get(id)![0].author);
  const filtered = authors
    .filter((id) => !owner || owner === id)
    .map((id) => ({
      id,
      rows: groups
        .get(id)!
        .filter((row) => (row.title + ' ' + row.author).toLowerCase().includes(search.trim().toLowerCase())),
    }))
    .filter((g) => g.rows.length);
  const own = entry?.authorId === user.id;
  const visible = entry && filtered.some((group) => group.rows.some((row) => row.id === entry.id));
  const StorageIcon = local ? FolderOpen : Cloud;
  return (
    <section className={'xp-library ' + (pick ? 'xp-compact' : 'wrap')}>
      {!pick && (
        <div className="xp-heading">
          <div>
            <h1>设计经验库</h1>
            <p>把认可的设计方法记下来。经验仅供参考，不会自动发送给 AI。</p>
          </div>
          <button className="primary" disabled={busy} onClick={() => setForm(null)}>
            <Plus size={17} />
            记录经验
          </button>
        </div>
      )}
      <div className="xp-location">
        <StorageIcon size={17} />
        <strong>{local ? '仅本机保存' : user.role === 'admin' ? '全员经验备份' : '团队共享'}</strong>
        <span>{store.location}</span>
        <button className="quiet" disabled={busy} onClick={() => load(entry?.id)}>
          <RefreshCw size={15} />
          刷新
        </button>
      </div>
      <ErrorBox error={error || warning} />
      <div className="xp-grid" aria-busy={busy}>
        <aside>
          <label className="xp-search">
            <Search size={16} />
            <input
              type="search"
              placeholder={local ? '搜索标题' : '搜索标题或作者'}
              aria-label="搜索经验"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          {!local && (
            <select
              aria-label="按作者筛选"
              value={owner}
              onChange={(e) => {
                const id = e.target.value;
                setOwner(id);
                setSearch('');
                if (id && id !== entry?.authorId) void load(groups.get(id)![0].id, false);
              }}
            >
              <option value="">全部作者 · {items.length} 条</option>
              {authors.map((id) => (
                <option value={id} key={id}>
                  {label(id)} · {groups.get(id)!.length} 条
                </option>
              ))}
            </select>
          )}
          <div className="xp-list">
            {filtered.map(({ id, rows }) => (
              <div key={id}>
                <h3>
                  {label(id)} <span>{rows.length}</span>
                </h3>
                {rows.map((row) => (
                  <button
                    key={row.id}
                    disabled={busy}
                    aria-current={row.id === entry?.id}
                    onClick={() => load(row.id, false)}
                  >
                    <span>{row.title}</span>
                    <small>
                      {new Date(row.updatedAt).toLocaleDateString('zh-CN', {
                        month: '2-digit',
                        day: '2-digit',
                      })}
                    </small>
                  </button>
                ))}
              </div>
            ))}
            {!filtered.length && !busy && <p>{items.length ? '没有匹配的经验' : '暂无记录'}</p>}
          </div>
        </aside>
        <article ref={detail}>
          {busy ? (
            <Spinner />
          ) : !entry || !visible ? (
            <div className="xp-empty">
              <BookOpen size={40} />
              <h2>{items.length ? '选择一条经验' : '还没有设计经验'}</h2>
              <p>
                {pick
                  ? '可在主页的经验库记录设计方法。'
                  : '从一次满意的排版、配色或修图开始，记下适用场景和具体做法。'}
              </p>
            </div>
          ) : (
            <>
              <div className="xp-byline">
                <b>{entry.author.slice(0, 1)}</b>
                {entry.author} · v{entry.revision} · {new Date(entry.updatedAt).toLocaleDateString('zh-CN')}
                {!pick && own && (
                  <>
                    <button className="quiet" onClick={() => setForm(entry)}>
                      <Pencil size={15} />
                      编辑
                    </button>
                    <button
                      className="quiet"
                      aria-label="删除经验"
                      onClick={() => {
                        if (confirm('确定删除《' + entry.title + '》及其示例图？此操作无法撤销。'))
                          void action(async () => {
                            await store.remove(entry);
                            await load();
                          });
                      }}
                    >
                      <Trash2 size={16} />
                    </button>
                  </>
                )}
              </div>
              <h2>{entry.title}</h2>
              {!!entry.sources.length && (
                <p className="xp-sources">
                  借鉴自{' '}
                  {entry.sources.map((s) => s.author + '《' + s.title + '》v' + s.revision).join(' ← ')}
                </p>
              )}
              <div className="xp-actions">
                {pick && (
                  <button className="primary" onClick={() => pick(experienceReference(entry))}>
                    <ArrowUpRight size={16} />
                    带入 AI 助手
                  </button>
                )}
                <button
                  className={pick ? '' : 'primary'}
                  onClick={() =>
                    action(async () => {
                      await navigator.clipboard.writeText(experienceReference(entry));
                      setNotice('已复制，可粘贴到 AI 助手。');
                    })
                  }
                >
                  <Copy size={16} />
                  复制参考文本
                </button>
                {!pick && !own && store.copy && (
                  <button
                    onClick={() =>
                      action(async () => saved(await store.copy!(entry), '已存到我的经验，保留作者来源。'))
                    }
                  >
                    <Files size={16} />
                    存为我的副本
                  </button>
                )}
              </div>
              {notice && <p role="status">{notice}</p>}
              <div className="xp-notes">{entry.notes}</div>
              {!!entry.examples.length && (
                <>
                  <h3>示例图 · {entry.examples.length}</h3>
                  <div className="xp-samples">
                    {entry.examples.map((url, i) => (
                      <a key={i} download={entry.title + '-' + (i + 1) + '.jpg'} href={url}>
                        <img alt={'示例图 ' + (i + 1)} src={url} />
                        <span>
                          <Download size={15} />
                          下载示例 {i + 1}
                        </span>
                      </a>
                    ))}
                  </div>
                </>
              )}
              {local && <p className="xp-path">文件 · {entry.id}.json</p>}
            </>
          )}
        </article>
      </div>
      {form !== undefined && (
        <ExperienceForm
          local={local}
          base={form ?? undefined}
          close={() => setForm(undefined)}
          save={async (draft) => {
            saved(
              await store.save(draft, form ?? undefined),
              local ? '已写入本地文件夹。' : '已同步到工作室。',
            );
            setForm(undefined);
          }}
        />
      )}
    </section>
  );
}
