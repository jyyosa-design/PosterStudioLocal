import { BatchReview, type BatchPlan } from './BatchReview';
import { LibraryView, PhotoImage, defaults, listing, toggleGroup } from './LibraryView';
import {
  foldersOf,
  emptyLibrary,
  join,
  scan,
  picker,
  taken,
  uniqueFolder,
  within,
  type Binding,
  type Library,
} from './folders';
import { useState, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Camera,
  FolderOpen,
  ImagePlus,
  Download,
  ArrowRight,
  Star,
  Undo2,
  Redo2,
  RotateCcw,
  Columns2,
  Trash2,
  Archive,
  Plus,
  SlidersHorizontal,
  Crop,
  CircleDashed,
} from 'lucide-react';
import { zipSync } from 'fflate';
import { rawParamsSchema, type RawParams } from '@poster/design-schema';
import { message, isLocalWorkspace } from '../services/api';
import { directory } from '../services/directory';
import { ThemeToggle } from '../components/ThemeToggle';
import { browserEngine, type Format, type RawEngine, type EngineFactory, type PreviewRegion } from './engine';
import { archive, unpack, sourceId, photoPattern, maxFile, catalog, type Photo } from './catalog';
import { sendDesign, type Destination } from './transfer';
import { CropPanel, Develop, Histogram } from './Develop';
import { RawAssistant, type Suggestion } from './RawAssistant';
import { useRawViewport } from './useRawViewport';
import { useDevelop } from './useDevelop';
import { Masks, RawStage, inactive } from './Masks';
import { DetailPanel } from './DetailPanel';
import { sidecar } from './xmp';
import './raw.css';

function PreviewImage({ image, name }: { image: Blob | ImageData; name: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    if (image instanceof ImageData) canvas.current?.getContext('2d')?.putImageData(image, 0, 0);
  }, [image]);
  if (image instanceof Blob) return <PhotoImage blob={image} name={name} />;
  return <canvas ref={canvas} width={image.width} height={image.height} role="img" aria-label={name} />;
}

const tools = [
  { id: 'adjust', name: '调整', icon: SlidersHorizontal },
  { id: 'crop', name: '裁切', icon: Crop },
  { id: 'mask', name: '蒙版', icon: CircleDashed },
] as const;
const neutral = rawParamsSchema.parse({});
function download(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
function sizeOf(photo: Photo) {
  return photo.name.replace(/\.[^.]+$/, '');
}
export default function RawWorkspace({
  account,
  header,
  engineFactory = browserEngine,
}: {
  header?: React.ReactNode;
  account: string;
  engineFactory?: EngineFactory;
}) {
  const nav = useNavigate();
  const location = useLocation();
  const to: Destination | undefined = location.state?.to;
  const targetId = to?.rawSource?.sourceId;
  const scope = account + ':' + (directory?.marker.id ?? (isLocalWorkspace() ? 'local' : 'studio'));
  const [db] = useState(() => catalog(scope));
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [id, select] = useState('');
  const failedThumbs = useRef(new Set<string>());
  const [checked, check] = useState<string[]>([]);
  const [folder, filter] = useState('');
  const [lib, setLib] = useState<Library>(emptyLibrary);
  const [view, setView] = useState(defaults);
  const minimum = view.minimum;
  const rate = (minimum: number) => setView((v) => ({ ...v, minimum }));
  const [prior, rememberPrior] = useState('');
  const scroll = useRef(0),
    anchor = useRef('');
  const [visible, see] = useState<string[]>([]);
  const [retry, again] = useState(0);
  const [format, formatAs] = useState<'jpeg' | 'png' | 'png16' | 'xmp'>('jpeg');
  const [compare, compareWith] = useState(false),
    [region, setRegion] = useState<PreviewRegion>();
  const [busy, work] = useState('正在读取本机相册'),
    [error, fail] = useState(''),
    [notice, inform] = useState('');
  const [mode, setMode] = useState<'auto' | 'webgl' | 'cpu'>('auto');
  const [plan, review] = useState<BatchPlan>();
  const [proposal, show] = useState<Suggestion>();
  const [past, remember] = useState<RawParams[]>([]),
    [future, redo] = useState<RawParams[]>([]);
  const [dragging, drag] = useState(false);
  const ref = useRef<HTMLInputElement>(null),
    projectRef = useRef<HTMLInputElement>(null),
    folderRef = useRef<HTMLInputElement>(null);
  const live = useRef(false),
    engine = useRef<RawEngine | undefined>(undefined),
    lastEdit = useRef(0);
  const active = photos.find((p) => p.id === id);
  const list = useMemo(() => listing(photos, folder, view), [photos, folder, view]);
  const grid = !id;
  const paths = useMemo(() => foldersOf(lib, photos), [lib, photos]);
  const batch = useMemo(() => {
    const ids = new Set(checked);
    return list.filter((p) => ids.has(p.id));
  }, [list, checked]);
  useEffect(() => {
    const onScreen = new Set<string>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const key = (e.target as HTMLElement).dataset.thumb!;
          if (e.isIntersecting) onScreen.add(key);
          else onScreen.delete(key);
        }
        see([...onScreen]);
      },
      { rootMargin: '260px' },
    );
    document.querySelectorAll('[data-thumb]').forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [grid, folder, list.map((p) => p.id).join(), view.search, lib]);

  const a = active?.params ?? neutral;
  const [mask, setMask] = useState(inactive);
  const [tool, setTool] = useState<(typeof tools)[number]['id']>('adjust');
  const inspector = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    inspector.current?.scrollTo(0, 0);
    // On narrow screens the stacked workspace owns the scroll position.
    inspector.current?.closest('.raw-main')?.scrollTo(0, 0);
  }, [tool]);
  const before = useMemo(() => ({ ...neutral, crop: a.crop, turns: a.turns }), [a]);
  const displayed = proposal?.selected ?? a;
  const overlay =
    mask.overlay && !compare && !proposal && a.masks[mask.index]?.enabled ? mask.index : undefined;
  const {
    result,
    tile,
    refined,
    ready,
    error: renderError,
    progress,
    cancel,
  } = useDevelop(
    id,
    displayed,
    mode,
    db.file,
    engineFactory,
    region,
    overlay,
    compare ? (proposal ? a : before) : undefined,
  );
  const viewport = useRawViewport(id, displayed, result, setRegion);
  const [exportProgress, tick] = useState<number>();
  const locked = !!busy || !!proposal || !!plan;
  const onScreen = useMemo(() => new Set(visible), [visible]);
  const pendingThumb =
    locked || (!grid && !ready)
      ? undefined
      : photos.find(
          (row) =>
            onScreen.has(row.id) &&
            row.id !== id &&
            (!row.thumbnail || row.thumbVersion !== 2) &&
            !row.missing &&
            !failedThumbs.current.has(row.id),
        );
  useEffect(() => {
    if (!pendingThumb) return;
    let renderer: RawEngine | undefined,
      stopped = false;
    // Populate the filmstrip lazily. Never run more than one background decode.
    const timer = setTimeout(async () => {
      try {
        const file = await db.file(pendingThumb.id);
        if (stopped) return;
        renderer = engineFactory();
        const { blob } = await renderer.render({
          sourceId: pendingThumb.id,
          file,
          params: pendingThumb.params,
          format: 'thumbnail',
        });
        if (stopped) return;
        const photo = { ...pendingThumb, thumbVersion: 2, thumbnail: await blob.arrayBuffer() };
        if (stopped) return;
        await db.cache(photo);
        if (!stopped) update(photo);
      } catch {
        if (!stopped) {
          failedThumbs.current.add(pendingThumb.id);
          setPhotos((rows) => rows.slice());
        }
      } finally {
        renderer?.close();
      }
    }, 60);
    return () => {
      stopped = true;
      clearTimeout(timer);
      renderer?.close();
    };
  }, [pendingThumb, db, engineFactory, retry]);
  const available = !!active && !!ready && !locked && !compare;
  const update = (p: Photo) => setPhotos((all) => all.map((item) => (item.id === p.id ? p : item)));
  const persist = (p: Photo) => {
    update(p);
    void db.save(p).catch((e) => fail('本机保存失败，请先归档原片。' + message(e)));
  };
  function choose(next: string) {
    setTool('adjust');
    setMask(inactive);
    fail('');
    select(next);
    if (next) rememberPrior(next);
    nav('/raw', { replace: true, state: { to, photo: next } });
    remember([]);
    redo([]);
    lastEdit.current = 0;
    compareWith(false);
    show(undefined);
    setRegion(undefined);
    inform('');
    try {
      if (next) localStorage.setItem('poster:raw:last:' + scope, next);
    } catch {}
  }
  useEffect(() => {
    live.current = true;
    let gone = false;
    if (folderRef.current) folderRef.current.setAttribute('webkitdirectory', '');
    Promise.all([db.all(), db.library()])
      .then(([all, state]) => {
        if (gone) return;
        setLib(state);
        setPhotos(all);
        let last = '';
        try {
          last = localStorage.getItem('poster:raw:last:' + scope) ?? '';
        } catch {}
        const initialId = location.state?.photo ?? targetId;
        const current = all.find((p) => p.id === initialId);
        if (current) {
          select(current.id);
          filter(current.folder);
        } else if (targetId && initialId) fail('本机未找到图层原片，请导入同一文件或 RAW 工程。');
        if (last) rememberPrior(last);
      })
      .catch((e) => fail('应用相册不可用。' + message(e)))
      .finally(() => {
        if (!gone) work('');
      });
    return () => {
      gone = true;
      live.current = false;
      engine.current?.close();
      queueMicrotask(() => {
        if (!live.current) db.close();
      });
    };
  }, [db]);
  useEffect(() => {
    if (
      ready?.thumbnail &&
      active &&
      (!active.thumbnail || active.thumbVersion !== 2) &&
      overlay === undefined &&
      !compare &&
      !proposal
    ) {
      const photo = { ...active, thumbVersion: 2, thumbnail: ready.thumbnail };
      update(photo);
      void db.cache(photo).catch(() => {});
    }
  }, [ready]);
  useEffect(() => {
    const guard = (e: BeforeUnloadEvent) => {
      if (busy) {
        e.preventDefault();
        e.returnValue = true;
      }
    };
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, [busy]);
  function edit(params: RawParams, merge = false) {
    if (!active || JSON.stringify(a) === JSON.stringify(params)) return;
    const now = Date.now();
    if (!merge || now - lastEdit.current > 450) remember((prev) => [...prev.slice(-39), a]);
    lastEdit.current = merge ? now : 0;
    redo([]);
    compareWith(false);
    persist({ ...active, params, thumbnail: undefined });
  }
  function undo(forward: boolean) {
    setMask(inactive);
    const stack = forward ? future : past;
    if (!active || !stack.length) return;
    (forward ? redo : remember)(stack.slice(0, -1));
    (forward ? remember : redo)((prev) => [...prev, a]);
    lastEdit.current = 0;
    compareWith(false);
    persist({ ...active, params: stack.at(-1)!, thumbnail: undefined });
  }
  async function task(label: string, run: () => Promise<void>) {
    if (locked) return;
    fail('');
    inform('');
    work(label);
    try {
      await run();
    } catch (e) {
      if (live.current) fail(message(e));
    } finally {
      if (live.current) work('');
    }
  }
  function go(path: string) {
    scroll.current = 0;
    filter(path);
    check([]);
    setView(defaults);
    anchor.current = '';
    fail('');
    inform('');
  }
  function open(id: string) {
    scroll.current = window.scrollY;
    anchor.current = id;
    choose(id);
  }
  function commit(state: Library, changes: Photo[], removed: string[] = [], next?: string) {
    void task('整理图库', async () => {
      await db.organize(state, changes, removed);
      setLib(state);
      const byId = new Map(changes.map((p) => [p.id, p]));
      setPhotos((rows) => rows.filter((p) => !removed.includes(p.id)).map((p) => byId.get(p.id) ?? p));
      if (next !== undefined) go(next);
      else check([]);
    });
  }
  function link(existing?: Binding) {
    if (!existing && !picker) return;
    void task('扫描目录', async () => {
      try {
        const handle = existing?.handle ?? (await picker!({ mode: 'read' }));
        let root = existing;
        if (!root) for (const b of lib.bindings) if (await b.handle.isSameEntry(handle)) root = b;
        const binding = root ?? {
          id: crypto.randomUUID(),
          folder: uniqueFolder(paths, join(folder, handle.name)),
          handle,
        };
        const report = await scan(binding, photos, work, () => live.current);
        const bindings = root ? lib.bindings : [...lib.bindings, binding];
        const state = { bindings, folders: [...new Set([...lib.folders, ...report.folders])] };
        await db.organize(state, report.changes);
        setLib(state);
        setPhotos(await db.all());
        failedThumbs.current.clear();
        again((n) => n + 1);
        go(existing ? folder : binding.folder);
        inform(
          '已扫描 ' +
            report.count +
            ' 张照片' +
            (report.skipped ? ' · 跳过 ' + report.skipped + ' 张超限文件' : '') +
            (report.missing ? ' · ' + report.missing + ' 张离线，调色已保留' : ''),
        );
      } catch (e) {
        if ((e as Error).name !== 'AbortError') throw e;
      }
    });
  }
  function load(files: File[]) {
    if (!files.length) return;
    if (lib.bindings.some((b) => within(folder, b.folder))) {
      if (!confirm('关联目录只读。要将导入的照片或工程复制到图库根目录吗？')) return;
    }
    void task('正在导入', async () => {
      const known = new Set(photos.map((p) => p.id)),
        added: string[] = [];
      const errors: string[] = [];
      let existing = '';
      const destination = lib.bindings.some((b) => within(folder, b.folder)) ? '' : folder;
      const roots = new Map<string, string>();
      let firstFolder = '';
      for (const [i, original] of files.entries()) {
        if (!live.current) return;
        if (!photoPattern.test(original.name)) continue;
        work('导入 ' + (i + 1) + ' / ' + files.length);
        try {
          const packet = /\.posterraw$/i.test(original.name) ? await unpack(original) : undefined;
          const file = packet?.file ?? original;
          if (!file.size || file.size > maxFile) throw Error('文件为空或大于 200 MB');
          // Persist a snapshot. A file on a mounted share can disappear after import.
          const bytes = await file.arrayBuffer();
          const sourceKey = await sourceId(bytes);
          // Keep distinct copies when identical files belong to different folders in a tree.
          const key =
            known.has(sourceKey) && original.webkitRelativePath && !packet ? crypto.randomUUID() : sourceKey;
          if (known.has(key)) {
            existing = key;
            const old = photos.find((p) => p.id === key);
            if (
              packet &&
              old &&
              (packet.stars !== old.stars || JSON.stringify(packet.params) !== JSON.stringify(old.params)) &&
              confirm('原片已存在。使用归档中的调色和评级覆盖本机记录？')
            ) {
              const restored = { ...old, params: packet.params, stars: packet.stars, thumbnail: undefined };
              await db.save(restored, bytes);
              update(restored);
            }
            continue;
          }
          const parts = original.webkitRelativePath.split('/').slice(0, -1);
          let path = destination;
          if (parts.length) {
            if (!roots.has(parts[0])) roots.set(parts[0], uniqueFolder(paths, join(destination, parts[0])));
            path = [roots.get(parts[0]), ...parts.slice(1)].join('/');
            firstFolder ||= roots.get(parts[0])!;
          }
          const photo: Photo = {
            id: key,
            name: file.name,
            folderFormat: 1,
            folder: path,
            taken: await taken(file),
            stars: packet?.stars ?? 0,
            params: packet?.params ?? rawParamsSchema.parse({}),
            added: Date.now(),
          };
          await db.save(photo, bytes);
          known.add(key);
          added.push(key);
          setPhotos((rows) => [photo, ...rows]);
        } catch (e) {
          errors.push(original.name + ' · ' + message(e));
        }
      }
      const next = added.includes(targetId ?? '') ? targetId! : added[0] || existing;
      if (next) {
        const all = await db.all();
        if (firstFolder) {
          const state = { ...lib, folders: foldersOf(lib, all) };
          await db.organize(state, []);
          setLib(state);
        }
        setPhotos(all);
        const path = all.find((p) => p.id === next)?.folder ?? '';
        if (firstFolder || (grid && added.length > 1)) {
          if (!grid) choose('');
          go(firstFolder || path);
        } else {
          go(path);
          choose(next);
        }
      }
      if (errors.length) fail(errors.slice(0, 3).join(' / '));
      else if (!next) fail('没有找到支持的照片。');
      else inform(added.length ? '已导入 ' + added.length + ' 张' : '已定位相册中的原片。');
    });
  }
  async function render(p: Photo, output: Format, metadataOnly = false) {
    const app = engineFactory();
    engine.current = app;
    try {
      return await app.render(
        {
          sourceId: p.id,
          params: p.params,
          file: await db.file(p.id),
          format: output,
          metadataOnly,
          cpu: mode === 'cpu',
          webgl: mode === 'webgl',
        },
        tick,
      );
    } finally {
      tick(undefined);
      app.close();
      engine.current = undefined;
    }
  }
  function send(replace: boolean) {
    if (!available) return;
    void task('正在冲印设计图', async () => {
      const { blob } = await render(active, 'design');
      if (!live.current) return;
      const project = await sendDesign(
        blob,
        sizeOf(active),
        { sourceId: id, version: 1, params: a },
        to ? { ...to, layer: replace ? to.layer : undefined } : undefined,
      );
      if (live.current) nav('/editor/' + project, { replace: true });
    });
  }
  async function applyBatch(rows: Photo[]) {
    const targets = rows.map((row) => ({
      ...row,
      thumbnail: undefined,
      previous: photos.find((p) => p.id === row.id)!.params,
    }));
    await db.sync(targets, photos);
    const map = new Map(targets.map((row) => [row.id, row]));
    setPhotos((all) => all.map((row) => map.get(row.id) ?? row));
    if (map.has(id)) {
      remember((prev) => [...prev.slice(-39), a]);
      redo([]);
      setMask(inactive);
    }
    inform('已同步 ' + targets.length + ' 张照片');
  }
  function syncFrom(source: Photo) {
    const targets = batch.filter((p) => p.id !== source.id);
    if (
      !targets.length ||
      !confirm(
        '将 ' +
          source.name +
          ' 的调色同步到另外 ' +
          targets.length +
          ' 张照片？保留各自的裁切、旋转与局部蒙版。',
      )
    )
      return;
    void task('同步调整中', () =>
      applyBatch(
        targets.map((p) => ({
          ...p,
          params: {
            ...source.params,
            aiDenoise: /\.(png|webp|jpe?g)$/i.test(p.name) ? 0 : source.params.aiDenoise,
            masks: p.params.masks,
            crop: p.params.crop,
            turns: p.params.turns,
          },
        })),
      ),
    );
  }
  function exportImages(items: Photo[]) {
    void task('正在导出', async () => {
      if (format === 'xmp') {
        if (items.some((p) => /\.(png|webp|jpe?g)$/i.test(p.name)))
          throw Error('Camera Raw 同名旁车文件仅用于相机原片。请取消选择普通图片。');
        const warnings = [
          '将 XMP 放在同名 RAW 旁。相对白平衡作为全图蒙版，Adobe 显色可能不同。DNG 请手动载入设置。',
        ];
        const masks = items.flatMap((p) => p.params.masks);
        if (masks.some((m) => m.geometry.kind === 'color'))
          warnings.push('颜色范围蒙版无法传递，请另存原片归档。');
        if (items.some((p) => p.params.aiDenoise))
          warnings.push('AI 降噪不写入 XMP。保留该效果请另导出 16 位 PNG。');
        if (masks.some((m) => ['subject', 'sky'].includes(m.geometry.kind)))
          warnings.push('主体和天空需在 Camera Raw 中更新 AI 蒙版。');
        if (warnings.length > 1 && !confirm(warnings.join('\n') + '\n继续导出？')) return;
        inform(warnings[0]);
      }
      const usedNames = new Set<string>();
      const zip: Record<string, Uint8Array> = {};
      let bytes = 0;
      for (const [i, p] of items.entries()) {
        if (!live.current) return;
        work('导出 ' + (i + 1) + ' / ' + items.length);
        const blob =
          format === 'xmp'
            ? new Blob(
                [
                  sidecar(
                    p.params,
                    p.stars,
                    p.id === id && ready
                      ? ready.sensorTurns
                      : (await render(p, 'thumbnail', true)).sensorTurns,
                  ),
                ],
                { type: 'application/rdf+xml' },
              )
            : (await render(p, format)).blob;
        const name =
          sizeOf(p) +
          (format === 'xmp'
            ? '.xmp'
            : format === 'jpeg'
              ? '.jpg'
              : format === 'png16'
                ? '-16bit.png'
                : '.png');
        if (items.length === 1) {
          download(blob, name);
          return;
        }
        bytes += blob.size;
        if (bytes > 400_000_000) throw Error('压缩包超过 400 MB，请分批导出。');
        const safeName = name.replace(/[\\/]/g, '_');
        const prefix =
          format !== 'xmp' ? i + 1 + '-' : usedNames.has(safeName.toLowerCase()) ? i + 1 + '/' : '';
        usedNames.add(safeName.toLowerCase());
        zip[prefix + safeName] = new Uint8Array(await blob.arrayBuffer());
      }
      download(
        new Blob([zipSync(zip, { level: 0 }) as Uint8Array<ArrayBuffer>], { type: 'application/zip' }),
        'Poster-RAW.zip',
      );
    });
  }
  const back = () => nav(to ? '/editor/' + to.id : '/projects', { replace: true });
  const pick = () => ref.current?.click();
  const replace = !!to?.layer && targetId === id;
  const issue = error || (!grid && renderError);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (
        grid ||
        locked ||
        e.altKey ||
        e.metaKey ||
        e.ctrlKey ||
        !(e.target instanceof HTMLElement) ||
        e.target.closest('input,select,textarea,[contenteditable]')
      )
        return;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        const index = list.findIndex((row) => row.id === id);
        const next =
          index === -1
            ? list.at(e.key === 'ArrowLeft' ? -1 : 0)
            : list[index + (e.key === 'ArrowLeft' ? -1 : 1)];
        if (next) {
          choose(next.id);
          e.preventDefault();
        }
      }
      if (active && /^[0-5]$/.test(e.key)) {
        persist({ ...active, stars: Number(e.key) });
        if (+e.key < minimum) rate(0);
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });
  useEffect(() => {
    document
      .querySelector('.raw-item [aria-pressed=true]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [id]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => inform(''), 3000);
    return () => clearTimeout(timer);
  }, [notice]);
  const messageBar = (issue || notice || busy) && (
    <div className={'raw-message' + (issue ? ' warn' : '')} role={issue ? 'alert' : 'status'}>
      {busy || issue || notice}
      {busy && exportProgress !== undefined && (
        <>
          {' '}
          · AI 降噪 {exportProgress}% <button onClick={() => engine.current?.close()}>取消处理</button>
        </>
      )}
      {!busy && !renderError && (
        <button
          aria-label="关闭提示"
          onClick={() => {
            fail('');
            inform('');
          }}
        >
          ×
        </button>
      )}
    </div>
  );
  return (
    <div
      className={grid ? 'raw-home' : 'raw-workspace'}
      onDragOver={(e) => {
        e.preventDefault();
        if (!locked && e.dataTransfer.types.includes('Files')) drag(true);
      }}
      onDragLeave={(e) => {
        if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget)) drag(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        drag(false);
        if (e.dataTransfer.files.length) load(Array.from(e.dataTransfer.files));
      }}
    >
      <input
        type="file"
        hidden
        multiple
        ref={ref}
        aria-label="选择原片"
        accept=".arw,.srf,.sr2,.dng,.cr2,.cr3,.crw,.nef,.nrw,.orf,.rw2,.raf,.pef,.srw,.3fr,.iiq,.mos,.mrw,.x3f,.rwl,.raw,.jpeg,.jpg,.png,.webp,.posterraw"
        onChange={(e) => {
          load(Array.from(e.target.files ?? []));
          e.target.value = '';
        }}
      />
      <input
        type="file"
        hidden
        multiple
        ref={projectRef}
        aria-label="选择 RAW 工程"
        accept=".posterraw"
        onChange={(e) => {
          load(Array.from(e.target.files ?? []));
          e.target.value = '';
        }}
      />
      <input
        type="file"
        hidden
        multiple
        ref={folderRef}
        aria-label="选择照片文件夹"
        onChange={(e) => {
          load(Array.from(e.target.files ?? []));
          e.target.value = '';
        }}
      />
      {grid ? (
        <LibraryView
          {...{
            lib,
            photos,
            list,
            folder,
            go,
            open,
            view,
            setView,
            scroll,
            locked,
            check,
            commit,
            link,
            header,
          }}
          selected={checked}
          notice={
            <>
              {messageBar}
              {to && (
                <button className="rl-return" disabled={locked} onClick={back}>
                  <ArrowLeft size={14} />
                  返回专业设计
                </button>
              )}
            </>
          }
          previous={prior}
          error={fail}
          sync={syncFrom}
          exportBatch={() => exportImages(batch)}
          importPhoto={pick}
          importFolder={() => folderRef.current?.click()}
          importProject={() => projectRef.current?.click()}
        />
      ) : (
        <>
          <header className="raw-bar">
            <button disabled={locked} onClick={() => choose('')} aria-label="返回图库">
              <ArrowLeft size={18} /> 返回图库
            </button>
            <img src="/mark.svg" alt="" width="29" />
            <strong>Poster Studio</strong>
            <div className="raw-switch">
              <button aria-pressed>RAW 处理</button>
              <button disabled={locked} onClick={back}>
                专业设计
              </button>
            </div>
            <div className="raw-spacer" />
            <ThemeToggle compact />
            <div className="raw-output" role="group" aria-label="照片输出">
              <select
                aria-label="导出格式"
                value={format}
                disabled={locked}
                onChange={(e) => formatAs(e.target.value as typeof format)}
              >
                <option value="jpeg">JPEG</option>
                <option value="png">PNG</option>
                <option value="png16">PNG 16 位</option>
                <option value="xmp">XMP</option>
              </select>
              <button onClick={() => active && exportImages([active])} disabled={!available}>
                <Download size={15} />
                导出
              </button>
              {replace && (
                <button disabled={!available} onClick={() => send(false)}>
                  作为新图层
                </button>
              )}
              <button className="raw-primary" onClick={() => send(replace)} disabled={!available}>
                <ArrowRight size={15} />
                {replace ? '更新原图层' : '发送至专业设计'}
              </button>
            </div>
          </header>
          {messageBar}
          <div className="raw-main">
            <aside className="raw-left">
              <div className="raw-section">
                <div className="raw-line">
                  <b>
                    <Camera size={16} />
                    本机相册
                  </b>
                  <small>{photos.length}</small>
                </div>
                <div className="raw-line">
                  <button onClick={pick} disabled={locked}>
                    <ImagePlus size={15} />
                    导入照片
                  </button>
                  <button
                    onClick={() => folderRef.current?.click()}
                    disabled={locked}
                    title="从本机或挂载的磁盘导入文件夹"
                    aria-label="导入文件夹"
                  >
                    <FolderOpen size={16} />
                  </button>
                </div>
                <button
                  onClick={() => projectRef.current?.click()}
                  disabled={locked}
                  title="打开 .posterraw 工程，恢复原片、调色参数和蒙版"
                >
                  <Archive size={15} />
                  导入 RAW 工程
                </button>
                <button disabled={locked} onClick={() => choose('')} title="返回当前文件夹">
                  <FolderOpen size={14} /> <span className="raw-path">{folder || '全部照片'}</span>
                </button>
                <select
                  value={minimum}
                  disabled={locked}
                  aria-label="评级筛选"
                  onChange={(e) => {
                    rate(+e.target.value);
                    check([]);
                  }}
                >
                  <option value="0">全部评级</option>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <option key={n} value={n}>
                      {n} 星及以上
                    </option>
                  ))}
                </select>
              </div>
              {overlay !== undefined && (
                <div className="raw-section">
                  <button onClick={() => setMask({ ...mask, overlay: false })}>隐藏选区以使用 AI 调色</button>
                </div>
              )}
              <RawAssistant
                choices={list.filter((p) => !p.missing)}
                checked={batch.filter((p) => !p.missing)}
                review={review}
                inspect={async (p) => {
                  const renderer = engineFactory();
                  try {
                    return await renderer.render({
                      file: await db.file(p.id),
                      params: { ...p.params, aiDenoise: 0 },
                      format: 'preview',
                      sourceId: p.id,
                      cpu: mode === 'cpu',
                      webgl: mode === 'webgl',
                    });
                  } finally {
                    renderer.close();
                  }
                }}
                photoId={id}
                params={a}
                preview={overlay === undefined ? ready : undefined}
                busy={!!busy || compare || !!plan}
                proposal={proposal}
                show={(v) => {
                  setMask(inactive);
                  show(v);
                  compareWith(false);
                }}
                accept={(next) => edit(next)}
              />
              <div className="raw-section">
                {active && (
                  <>
                    <b>本机版本 · {active.versions?.length ?? 0} / 8</b>
                    <button
                      disabled={locked || !available || (active.versions?.length ?? 0) >= 8}
                      onClick={() => {
                        const name = prompt('为当前调色保存一个版本', new Date().toLocaleString())
                          ?.trim()
                          .slice(0, 48);
                        if (name)
                          persist({ ...active, versions: [{ name, params: a }, ...(active.versions ?? [])] });
                      }}
                    >
                      保存当前调色
                    </button>
                    {active.versions?.map((v, i) => (
                      <div className="raw-line raw-version" key={i}>
                        <button
                          title={v.name}
                          disabled={locked}
                          onClick={() => {
                            setMask(inactive);
                            edit(v.params);
                          }}
                        >
                          <span>{v.name}</span>
                        </button>
                        <button
                          aria-label={'移除版本 ' + v.name}
                          disabled={locked}
                          onClick={() => {
                            if (confirm('移除本机版本「' + v.name + '」？'))
                              persist({ ...active, versions: active.versions?.filter((_, j) => i !== j) });
                          }}
                        >
                          ×
                        </button>
                      </div>
                    ))}
                    <small>点击版本可恢复，归档只包含当前调色。</small>
                  </>
                )}
                {active?.previous && (
                  <button disabled={locked} onClick={() => edit(active.previous!)}>
                    恢复批量调整前
                  </button>
                )}
                <b>原片与设计</b>
                {to && <p>目标设计 · {to.name}</p>}
                {targetId && !photos.some((p) => p.id === targetId) && (
                  <p>本机未找到图层原片，请重新导入同一文件或归档。</p>
                )}
                {targetId === id &&
                  to?.rawSource &&
                  JSON.stringify(a) !== JSON.stringify(to.rawSource.params) && (
                    <button disabled={locked} onClick={() => edit(to.rawSource!.params)}>
                      载入图层参数
                    </button>
                  )}
                {result && result.originalWidth * result.originalHeight > 24_000_000 && (
                  <p>专业设计最多 2400 万像素。保留原始尺寸请用「导出」。</p>
                )}
                <p>
                  {isLocalWorkspace()
                    ? '照片保存在本机。'
                    : '原片留在本机。发送时仅上传冲印图和调色参数。'}
                  清理应用数据前请归档。
                </p>
                <button
                  disabled={locked || !active}
                  onClick={() =>
                    active &&
                    task('正在归档', async () =>
                      download(archive(active, await db.file(id)), sizeOf(active) + '.posterraw'),
                    )
                  }
                >
                  <Archive size={14} />
                  归档原片与参数
                </button>
                <button
                  disabled={locked || !active}
                  onClick={() => {
                    if (
                      active &&
                      confirm('从本机相册移除这张原片及参数？设计图仍保留，再次调色需要重新导入。')
                    )
                      void task('移除中', async () => {
                        await db.remove(id);
                        const remaining = photos.filter((p) => p.id !== id);
                        setPhotos(remaining);
                        choose(list.find((p) => p.id !== id)?.id ?? '');
                        check(checked.filter((k) => k !== id));
                      });
                  }}
                >
                  <Trash2 size={14} />
                  从相册移除
                </button>
              </div>
            </aside>
            <main className="raw-center">
              <div className="raw-top">
                <span>{active?.name ?? '照片预览'}</span>
                {progress !== undefined && (
                  <button
                    onClick={() => {
                      if (proposal) show(undefined);
                      else edit({ ...a, aiDenoise: 0 });
                      cancel();
                    }}
                  >
                    AI 降噪 {progress}% · 取消
                  </button>
                )}
                {(region ? !refined : !ready) && result && !renderError && (
                  <small className="raw-status">
                    {region && ready
                      ? '加载原尺寸细节…'
                      : displayed.aiDenoise
                        ? '正在处理原片与降噪…'
                        : '更新预览…'}
                  </small>
                )}
                <small>{result && result.originalWidth + ' × ' + result.originalHeight}</small>
              </div>
              <div
                className={'raw-stage' + (viewport.zoomed ? ' zoom' : '')}
                onDoubleClick={(e) => viewport.toggle.current(e)}
              >
                {active ? (
                  result ? (
                    <RawStage
                      a={displayed}
                      edit={edit}
                      state={locked || compare ? inactive : mask}
                      viewport={viewport}
                      result={result}
                      fail={fail}
                    >
                      <PreviewImage image={'frame' in result ? result.frame : result.blob} name={active.name} />
                      {tile && region && (
                        <div
                          className="raw-tile"
                          style={{
                            left: region.x,
                            top: region.y,
                            width: region.width,
                            height: region.height,
                          }}
                        >
                          <PreviewImage image={'frame' in tile ? tile.frame : tile.blob} name="原尺寸细节" />
                        </div>
                      )}
                      {result.before && (
                        <div className="raw-before">
                          <PreviewImage image={result.before} name="对照稿" />
                          {tile?.before && region && (
                            <div
                              className="raw-tile"
                              style={{
                                left: region.x,
                                top: region.y,
                                width: region.width,
                                height: region.height,
                              }}
                            >
                              <PreviewImage image={tile.before} name="原片细节" />
                            </div>
                          )}
                        </div>
                      )}
                    </RawStage>
                  ) : (
                    <p>{renderError ? '请尝试其他照片' : '正在解码原片…'}</p>
                  )
                ) : (
                  <div className="raw-welcome">
                    <Camera strokeWidth={1.2} size={42} />
                    <h2>导入第一张原片</h2>
                    <p>拖入照片，或导入 .posterraw 工程恢复原片、调色和蒙版。</p>
                    <button className="raw-primary" onClick={pick} disabled={locked}>
                      <Plus size={16} />
                      选择照片
                    </button>
                    <button onClick={() => projectRef.current?.click()} disabled={locked}>
                      <Archive size={16} />
                      打开 .posterraw 工程
                    </button>
                  </div>
                )}
              </div>
              <div className="raw-bottom">
                <button
                  disabled={!active || !!busy}
                  aria-pressed={compare}
                  onClick={() => compareWith(!compare)}
                >
                  <Columns2 size={15} />
                  {compare ? '返回调整' : proposal ? '对照当前稿' : '对照原片'}
                </button>
                <button disabled={!active || !!busy} onClick={() => viewport.toggle.current()}>
                  {viewport.zoomed ? '适合窗口' : '100% 原尺寸'}
                </button>
                <output
                  className="raw-zoom"
                  ref={viewport.meter}
                  aria-label="缩放比例"
                  title="双指捏合缩放 · 双指滑动平移 · 双击切换原尺寸"
                />
                <small title={result?.fallback ?? (result?.acceleratedDetail ? 'GPU 调色、细节与几何蒙版' : result?.backend === 'WebGPU' || result?.backend === 'WebGL 2' ? 'GPU 调色，CPU 细节与蒙版' : undefined)}>{result?.backend ?? ''}</small>
                <div className="raw-spacer" />
                <small>{result?.info}</small>
              </div>
            </main>
            <aside className="raw-right" aria-label="照片编辑" data-viewport-ignore>
              <div className="raw-tool-rail" role="group" aria-label="编辑工具">
                {tools.map(({ id, name, icon: Icon }) => (
                  <button
                    key={id}
                    aria-pressed={tool === id}
                    onClick={() => {
                      if (tool === 'mask' && id !== tool) setMask(inactive);
                      setTool(id);
                    }}
                  >
                    <Icon size={17} />
                    {name}
                  </button>
                ))}
                <div className="raw-history">
                  <button
                    disabled={locked || !past.length}
                    aria-label="撤销调色"
                    title="撤销调色"
                    onClick={() => undo(false)}
                  >
                    <Undo2 size={16} />
                  </button>
                  <button
                    disabled={locked || !future.length}
                    aria-label="重做调色"
                    title="重做调色"
                    onClick={() => undo(true)}
                  >
                    <Redo2 size={16} />
                  </button>
                  <button
                    disabled={locked || !active}
                    onClick={() => {
                      setMask(inactive);
                      edit(neutral);
                    }}
                  >
                    <RotateCcw size={15} />
                    重置
                  </button>
                </div>
              </div>
              <div className="raw-inspector" ref={inspector}>
                <div className="raw-overview">
                  <Histogram data={result?.histogram} />
                  {result?.clipping && (
                    <small className="raw-line" title="当前预览中 RGB 全为 0 或任一通道达到 255 的像素占比">
                      <span>纯黑 {result.clipping.shadowPercent}%</span>
                      <span>高光溢出 {result.clipping.highlightPercent}%</span>
                    </small>
                  )}
                  <div className="raw-line">
                    <b>{compare ? '左前 · 右后' : proposal ? 'AI 方案预览' : '调整后'}</b>
                    <select
                      aria-label="计算引擎"
                      value={mode}
                      disabled={locked}
                      onChange={(e) => setMode(e.target.value as typeof mode)}
                    >
                      <option value="auto">自动选择 GPU</option>
                      <option value="webgl">WebGL 2</option>
                      <option value="cpu">仅 CPU</option>
                    </select>
                  </div>
                </div>
                <fieldset disabled={!active || locked || compare}>
                  <div hidden={tool !== 'adjust'}>
                    <Develop params={displayed} edit={(next) => edit(next, true)} />
                    <DetailPanel
                      camera={!!displayed.aiDenoise || (!!active && !/\.(png|webp|jpe?g)$/i.test(active.name))}
                      reload={cancel}
                      a={displayed}
                      edit={(next) => edit(next, true)}
                    />
                  </div>
                  {tool === 'crop' && <CropPanel params={displayed} edit={(next) => edit(next, true)} />}
                  {tool === 'mask' && (
                    <Masks
                      key={id}
                      a={displayed}
                      edit={edit}
                      state={mask}
                      set={setMask}
                      box={ready?.subjectBox}
                    />
                  )}
                </fieldset>
              </div>
            </aside>

          </div>
          <footer className="raw-film">
            <div className="raw-batch">
              <div className="raw-line">
                <span>胶片栏 · {list.length}</span>
                <button
                  disabled={locked}
                  onClick={() => check(checked.length === list.length ? [] : list.map((p) => p.id))}
                >
                  {checked.length ? '已选 ' + batch.length : '全选'}
                </button>
              </div>
              <button
                disabled={!available || !batch.some((p) => p.id !== id)}
                onClick={() => active && syncFrom(active)}
              >
                同步调色
              </button>
              <button disabled={locked || !batch.length} onClick={() => exportImages(batch)}>
                导出所选
              </button>
            </div>
            <div className="raw-strip">
              {!list.length && photos.length > 0 && <small>没有符合筛选条件的照片</small>}
              {list.map((p) => (
                <div key={p.id} className="raw-item" data-thumb={p.id}>
                  <button
                    disabled={locked}
                    title={p.name}
                    aria-pressed={p.id === id}
                    onClick={(e) => {
                      if (e.ctrlKey || e.metaKey || e.shiftKey) {
                        check(toggleGroup(list, checked, anchor.current || id, p.id, e.shiftKey));
                      } else if (id !== p.id) choose(p.id);
                      if (!e.shiftKey) anchor.current = p.id;
                    }}
                    onDoubleClick={() => viewport.toggle.current()}
                  >
                    {p.thumbnail ? <PhotoImage blob={p.thumbnail} name={p.name} /> : <Camera size={20} />}
                    <span>{p.name}</span>
                  </button>
                  <input
                    type="checkbox"
                    aria-label={'选择 ' + p.name}
                    disabled={locked}
                    checked={checked.includes(p.id)}
                    onChange={(e) => {
                      const range = (e.nativeEvent as MouseEvent).shiftKey;
                      check(toggleGroup(list, checked, anchor.current || id, p.id, range));
                      if (!range) anchor.current = p.id;
                    }}
                  />
                </div>
              ))}
            </div>
            <div className="raw-stars">
              <small>照片评级</small>
              <div>
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    aria-label={n + ' 星'}
                    disabled={locked || !active}
                    onClick={() => {
                      if (!active) return;
                      const stars = active.stars === n ? 0 : n;
                      persist({ ...active, stars });
                      if (stars < minimum) rate(0);
                    }}
                  >
                    <Star size={15} fill={active && active.stars >= n ? 'currentColor' : 'none'} />
                  </button>
                ))}
              </div>
            </div>
          </footer>
          {plan && (
            <BatchReview
              plan={plan}
              originals={photos}
              file={db.file}
              engine={engineFactory}
              busy={!!busy}
              close={() => review(undefined)}
              apply={async (rows) => {
                work('同步调整中');
                try {
                  await applyBatch(rows);
                  review(undefined);
                } catch (e) {
                  fail(message(e));
                  review(undefined);
                } finally {
                  work('');
                }
              }}
            />
          )}
        </>
      )}
      {dragging && <div className="raw-drop">松开导入本机相册</div>}
    </div>
  );
}
