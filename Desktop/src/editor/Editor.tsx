import { aiSetting, rememberAI } from '../services/account';

import {place,takeTransfer,type Destination} from '../raw/transfer';
import {pathTo} from '../stores/layerTree';
import {directory} from '../services/directory';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createStore, useStore, type StoreApi } from 'zustand';
import { useNavigate, useParams } from 'react-router-dom';
import {
  PanelsTopLeft,
  Sparkles,
  SlidersHorizontal,
  X,
  Image,
  Type,
  Shapes,
  Palette,
  Layers,
  Minus,
  Plus,
  Scan,
  AlertCircle,
  Move,
  MousePointer2,
  Blocks,
} from 'lucide-react';
import { placedImage } from './imagePlacement';
import { isCodeLayer, type User } from '@poster/design-schema';
import { PosterCanvas } from '../canvas/PosterCanvas';
import { useEditor, type GroupAction } from '../stores/editorStore';
import { upload, message, isLocalWorkspace } from '../services/api';
import { useProject } from './useProject';
import { ProjectRecoveryDialog } from './ProjectRecoveryDialog';
import { ToolPanel, type Tool as PanelTool } from './ToolPanel';
import { QuickPanel } from './Controls';
import { Inspector, type InspectorTab } from './Inspector';
import { OptionsBar } from './OptionsBar';
import { ExportDialog, PreviewDialog, HistoryDialog, SaveTemplateDialog } from './EditorDialogs';
import { EditorToolbar, type EditorModal } from './EditorToolbar';
import { ImageSizeError, localUser, resizeForImport } from '../services/localWorkspace';
import './editor.css';
import './inspector.css';
import './workbench.css';
import { BoardsPanel } from './BoardsPanel';
import { useMcpSession } from './localSession';
import { AssistantPanel } from './AssistantPanel';
import { useMcpPresence } from './useMcpPresence';
import { LayerMenu, openLayerMenu } from './LayerMenu';
import { Dialog, ErrorBox, Spinner } from '../components/ui';
// The in-memory clipboard survives project changes in this tab only.
let clipboardSource:{key:string;account:string;workspace?:string;project:string}|undefined;
type Tool = PanelTool | 'boards' | 'assistant';
const tools: [typeof Image, Tool, string][] = [
  [Image, 'images', '图片'],
  [Type, 'text', '文字'],
  [Blocks, 'components', '组件'],
  [Shapes, 'shapes', '图形'],
  [Palette, 'background', '背景'],
  [Layers, 'layers', '图层'],
  [PanelsTopLeft, 'boards', '画板'],
];
// Camera changes must not rerender the inspector or rebind Code panel gestures.
function ZoomSelect({ source, changeZoom }: { source: StoreApi<number>; changeZoom: (z: number) => void }) {
  const zoom = useStore(source);
  return (
    <select
      aria-label="画布缩放"
      value={String(zoom)}
      onChange={(e) => changeZoom(+e.target.value)}
    >
      {![0.25, 0.5, 0.75, 1, 1.5, 2].includes(zoom) && (
        <option value={zoom}>{Math.round(zoom * 100)}%</option>
      )}
      {[0.25, 0.5, 0.75, 1, 1.5, 2].map((z) => (
        <option key={z} value={z}>
          {z * 100}%
        </option>
      ))}
    </select>
  );
}

export function Editor({ user }: { user: User }) {
  const id = useParams().id!;
  const nav = useNavigate();
  const p = useProject(id, user);

  const store = useEditor();
  const copyLayers=useCallback(()=>{
    clipboardSource=undefined;
    useEditor.getState().copy();
    if(!useEditor.getState().clipboard.length)return;
    clipboardSource={key:crypto.randomUUID(),account:user.id,workspace:directory?.marker.id,project:id};
    return clipboardSource.key;
  },[id,user.id]);
  const pasteLayers=useCallback(()=>{
    if(!clipboardSource||clipboardSource.account!==user.id||clipboardSource.workspace!==directory?.marker.id){
      setNotice('只能在同一账号和工作区内粘贴图层。');
      return;
    }
    useEditor.getState().paste(clipboardSource.project!==id);
  },[id,user.id]);
  const [tool, changeTool] = useState<Tool | null>(null);
  const [codeKey, setCodeKey] = useState('');
  const previous = useRef<{tool: Tool | null; drawer: 'tool' | 'properties' | null} | undefined>(undefined);
  function setTool(next: Tool | null) {
    previous.current = undefined;
    setCodeKey('');
    changeTool(next);
  }
  const [rulers, setRulers] = useState(false);
  const quick = user.role === 'editor';
  const [turns, setTurns] = useState<{ instruction: string; result: string }[]>([]);
  useEffect(() => setTurns([]), [id, user.id, store.present.boardName]);
  const remote = false;
  const [fillRequest,requestFill]=useState<string>();
  const [toolRequest,requestTool]=useState<string>();
  const mcp = useMcpSession();
  const [paired, setPaired] = useState(false);
  const [openedAssistant,setOpenedAssistant]=useState<string>();
  useEffect(()=>{if(tool==='assistant')setOpenedAssistant(id)},[id,tool]);
  const [pendingProposal, setPendingProposal] = useState(false);
  const [reviewReminder, setReviewReminder] = useState(false);
  // Only the assistant's explicit accept action can commit a preview.
  const needsReview = useCallback(() => {
    if (pendingProposal) setReviewReminder(true);
    return pendingProposal;
  }, [pendingProposal]);
  useEffect(() => {
    if (!pendingProposal) setReviewReminder(false);
  }, [pendingProposal]);
  const presence = useMcpPresence(!quick && remote && tool === 'assistant', true);
  const [modal, setModal] = useState<EditorModal | null>(null);
  const [drawer, setDrawer] = useState<'tool' | 'properties' | null>(null);
  const target = store.selected.length === 1
    ? pathTo(store.present.elements, store.groupChild ?? store.selected[0]).at(-1) : undefined;
  const identity = !quick && isCodeLayer(target)
    ? JSON.stringify([user.id, directory?.marker.id, id, store.present.boardName, target!.id]) : '';
  useEffect(() => {
    if (identity && !pendingProposal) {
      previous.current ??= {tool, drawer};
      setCodeKey(identity);
      changeTool('assistant');
      setDrawer('tool');
    } else if (!identity && previous.current) {
      changeTool(previous.current.tool);
      setDrawer(previous.current.drawer);
      previous.current = undefined;
      setCodeKey('');
    }
  }, [identity, pendingProposal]);
  const [toneFocus,focusTone]=useState<{id?:string}>();
  const [tab, setTab] = useState<InspectorTab>('properties');
  function moveTool() {
    if (needsReview()) return;
    setTool(null);
    setDrawer(null);
  }
  const selectedLayer = store.present.elements.find((layer) => store.selected.includes(layer.id));
  const dimensions = store.present.canvas.width + 'x' + store.present.canvas.height;
  useEffect(() => {
    if (
      !selectedLayer ||
      store.selected.length !== 1 ||
      (selectedLayer.type === 'group' && !store.groupChild && tab==='effects')
    )
      setTab('properties');
  }, [selectedLayer?.id, store.selected.length, store.groupChild]);
  useEffect(() => {
    const end = () => {
      if (useEditor.getState().sliderRevision !== undefined)
        useEditor.setState({ sliderRevision: undefined });
    };
    window.addEventListener('pointerup', end, true);
    window.addEventListener('pointercancel', end, true);
    window.addEventListener('blur', end);
    return () => {
      window.removeEventListener('pointerup', end, true);
      window.removeEventListener('pointercancel', end, true);
      window.removeEventListener('blur', end);
      end();
    };
  }, []);
  function chooseTool(key: Tool) {
    if (needsReview()) return;
    const small = matchMedia('(max-width: 940px)').matches;
    if (small) setDrawer((current) => (current === 'tool' && tool === key ? null : 'tool'));
    setTool(!small && key === tool ? null : key);
  }
  async function openRaw() {
    if(quick || needsReview() || !(await p.save()))return;
    const saved=p.savedProject();
    if(!saved)return;
    const {selected,groupChild,present}=useEditor.getState();
    const path=selected.length===1?pathTo(present.elements,groupChild??selected[0]):[];
    const layer=path.at(-1);
    const to:Destination={id,name:saved.name,version:saved.version};
    if(layer?.rawSource){
      to.rawSource=layer.rawSource;
      if(!path.some(l=>l.locked||!l.editable||l.linkId))to.layer=layer.id;
    }
    nav('/raw',{state:{to}});
  }
  useEffect(()=>{
    if(!p.project||p.loading||quick)return;
    try{
      const transfer=takeTransfer(p.project);
      if(!transfer)return;
      const editor=useEditor.getState();
      const {doc,selected}=place(editor.present,transfer);
      editor.commit(doc,selected);
    }catch(e){setNotice(message(e))}
  },[p.loading,p.project,quick]);
  const [viewZoom] = useState(() => createStore<number>(() => 0.4));
  const [notice, setNotice] = useState('');
  const [pendingImages, setPendingImages] = useState<Array<{
    file: File; size: ImageSizeError; targetId?: string;
  }>>([]);
  const pending = pendingImages[0];
  const [resizing, setResizing] = useState(false);
  useEffect(() => { setPendingImages([]); }, [p.project?.id]);
  const [canvasNotice, setCanvasNotice] = useState('');
  const [problemLayer, setProblemLayer] = useState('');
  const [dropping, setDropping] = useState(false);
  const canvasEl = useRef<HTMLCanvasElement>(null);
  const workspace = useRef<HTMLDivElement>(null);
  const adapter = useRef<PosterCanvas | null>(null);
  const fitRef = useRef('');
  useEffect(() => {
    if (p.loading || !p.project || !canvasEl.current) return;
    const engine = new PosterCanvas(canvasEl.current, {
      change: (doc) => useEditor.getState().commit(doc),
      selection: (ids) => {
        const current = useEditor.getState().selected;
        if (ids.join(',') !== current.join(',')) useEditor.getState().select(ids);
      },
      viewport: viewZoom.setState,
      error: (text, elementId) => {
        setCanvasNotice(text);
        setProblemLayer(elementId ?? '');
      },
    });
    adapter.current = engine;
    if (workspace.current) engine.attachWorkspace(workspace.current);
    fitRef.current = '';
    return () => {
      engine.dispose();
      adapter.current = null;
    };
  }, [p.loading, !!p.project]);
  useEffect(() => {
    const engine = adapter.current;
    if (!engine) return;
    let live = true;
    const preview = store.programPreview;
    const doc = preview?.base === store.present ? preview.design : store.present;
    void engine.setDocument(doc, false, doc !== store.present).then(() => {
      if (!live) return;
      if (fitRef.current !== dimensions && workspace.current) {
        viewZoom.setState(engine.fit(workspace.current.clientWidth, workspace.current.clientHeight));
        fitRef.current = dimensions;
      }
      engine.setSolo(useEditor.getState().solo);
      engine.select(useEditor.getState().selected);
    });
    return () => {
      live = false;
    };
  }, [store.present, store.programPreview, p.loading, !!p.project]);
  useEffect(() => {
    adapter.current?.setSolo(store.solo);
    adapter.current?.select(store.selected);
  }, [store.selected, store.solo]);
  useEffect(() => adapter.current?.setAspectLock(store.aspectLocked), [store.aspectLocked, p.loading, !!p.project]);
  useEffect(() => adapter.current?.setRulers(rulers), [rulers, p.loading, !!p.project]);
  useEffect(() => {
    adapter.current?.setQuick(quick);
  }, [quick, p.loading, !!p.project]);
  const onGroupAction = useCallback((action: GroupAction) => {
    try {
      useEditor.getState()[action]();
    } catch (error) {
      setNotice(message(error));
    }
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Candidate and inspector controls handle their own shortcuts before window.
      if (e.defaultPrevented || e.isComposing) return;
      if (
        (e.metaKey || e.ctrlKey) &&
        e.key.toLowerCase() === 's' &&
        !document.querySelector('dialog[open]')
      ) {
        e.preventDefault();
        if (needsReview()) return;
        const active = adapter.current?.canvas.getActiveObject();
        if (active && 'exitEditing' in active && typeof active.exitEditing === 'function')
          active.exitEditing();
        void p.save();
        return;
      }
      const target = e.target as HTMLElement;
      const active = adapter.current?.canvas.getActiveObject() as unknown as { isEditing?: boolean };
      if (
        target.closest('input,textarea,select,[contenteditable="true"]') ||
        active?.isEditing ||
        document.querySelector('dialog[open]')
      )
        return;
      const s = useEditor.getState(),
        cmd = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();
      if (cmd && key === 'z') {
        e.preventDefault();
        if (e.shiftKey) s.redo();
        else s.undo();
        return;
      }
      if (cmd && key === 'y') {
        e.preventDefault();
        s.redo();
        return;
      }
      if (key === 'escape' && s.solo) {
        useEditor.setState({ solo: undefined });
        return;
      }
      if (key === 'escape') {
        setDrawer(null);
        s.select([]);
        return;
      }
      if (quick) return;
      if (!cmd && !e.altKey && !e.shiftKey && ['v', 't', 'u'].includes(key)) {
        e.preventDefault();
        if (needsReview()) return;
        if (key === 'v') moveTool();
        else {
          setTool(key === 't' ? 'text' : 'shapes');
          if (matchMedia('(max-width: 940px)').matches) setDrawer('tool');
        }
        return;
      }
      if (cmd && (key === '0' || key === '1')) {
        e.preventDefault();
        if (key === '0') fit();
        else changeZoom(1);
        return;
      }
      if (
        cmd &&
        (e.code === 'BracketLeft' || e.code === 'BracketRight') &&
        s.selected.length === 1 &&
        !s.groupChild
      ) {
        e.preventDefault();
        const up = e.code === 'BracketRight';
        if (!s.present.elements.find((layer) => layer.id === s.selected[0])?.locked)
          s.reorder(s.selected[0], e.shiftKey ? (up ? 'top' : 'bottom') : up ? 'up' : 'down');
        return;
      }
      if (cmd && e.altKey && key === 'g' && s.selected.length === 1 && !s.groupChild) {
        e.preventDefault();
        const index = s.present.elements.findIndex((el) => el.id === s.selected[0]);
        const layer = s.present.elements[index];
        if (layer && !layer.locked && layer.type !== 'group' && (index > 0 || layer.clipToBelow)) {
          s.patch(layer.id, { clipToBelow: layer.clipToBelow ? undefined : true });
        }
        return;
      }
      if (cmd && key === 'g') {
        e.preventDefault();
        onGroupAction(e.shiftKey ? 'ungroup' : 'group');
        return;
      }
      if (cmd && key === 'a') {
        e.preventDefault();
        s.select(s.present.elements.filter((e) => !e.locked && e.visible).map((e) => e.id));
      }
      if (cmd && (key === 'd' || key === 'j')) {
        e.preventDefault();
        s.duplicate();
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        s.remove();
      }
      if (e.key.startsWith('Arrow')) {
        e.preventDefault();
        const amount = e.shiftKey ? 10 : 1;
        adapter.current?.nudge(
          e.key === 'ArrowRight' ? amount : e.key === 'ArrowLeft' ? -amount : 0,
          e.key === 'ArrowDown' ? amount : e.key === 'ArrowUp' ? -amount : 0,
        );
      }
    };
    const nativeClipboard = (event: ClipboardEvent) =>
      event.defaultPrevented ||
      !!document.querySelector('dialog[open]') ||
      (event.target instanceof Element &&
        !!event.target.closest('input,textarea,select,[contenteditable=true]'));
    const layerType = 'application/x-poster-studio';
    function copy(e: ClipboardEvent) {
      if (quick || nativeClipboard(e) || !e.clipboardData || !useEditor.getState().selected.length) return;
      const key=copyLayers();
      if(!key)return;
      e.preventDefault();
      // Only a marker and a plain text fallback leave the tab.
      e.clipboardData.setData(layerType, key);
      e.clipboardData.setData(
        'text/plain',
        useEditor
          .getState()
          .clipboard.map((layer) => layer.text ?? layer.name)
          .join('\n'),
      );
    }
    function paste(e: ClipboardEvent) {
      if (nativeClipboard(e) || !e.clipboardData) return;
      if (e.clipboardData.files.length) {
        e.preventDefault();
        void drop(e.clipboardData.files);
      } else if (!quick && clipboardSource && e.clipboardData.getData(layerType) === clipboardSource.key) {
        e.preventDefault();
        pasteLayers();
      }
    }
    window.addEventListener('copy', copy);
    window.addEventListener('paste', paste);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('copy', copy);
      window.removeEventListener('paste', paste);
    };
  }, [quick, p.save, onGroupAction, needsReview,copyLayers,pasteLayers]);
  useEffect(() => {
    const handler = (e: ErrorEvent) => {
      setNotice(e.error instanceof Error ? e.error.message : e.message);
    };
    window.addEventListener('error', handler);
    return () => window.removeEventListener('error', handler);
  }, []);
  function changeZoom(z: number) {
    adapter.current?.zoom(z);
  }
  function stepZoom(step: number) {
    const engine = adapter.current;
    if (engine) engine.zoom(engine.canvas.getZoom() + step);
  }
  function fit() {
    if (workspace.current && adapter.current)
      viewZoom.setState(adapter.current.fit(workspace.current.clientWidth, workspace.current.clientHeight));
  }
  async function leave() {
    if (needsReview()) return;
    if (await p.save()) {
      nav('/projects');
      return;
    }
    if (confirm('项目仍有未保存的修改。要保留本地草稿并退出吗？')) nav('/projects');
  }
  async function importSmaller() {
    const engine = adapter.current;
    if (!pending || !engine || resizing) return;
    setResizing(true);
    try {
      const smaller = await resizeForImport(pending.file, pending.size);
      if (engine === adapter.current) await drop([smaller], pending.targetId);
    } catch (e) {
      if (engine === adapter.current) setNotice(message(e));
    } finally {
      setPendingImages((items) => items.filter((item) => item !== pending));
      setResizing(false);
    }
  }
  async function drop(files: FileList | File[], targetId?: string) {
    const engine = adapter.current;
    if (!engine) return;
    setDropping(false);
    const state = useEditor.getState();
    const targets = state.present.elements.filter(
      (e) => e.type === 'image' && !e.locked && e.visible && e.editable && e.role,
    );
    const target = targetId
      ? targets.find((e) => e.id === targetId)
      : targets.find((e) => state.selected.includes(e.id)) ?? targets[0];
    if (quick && (!target || files.length > 1)) {
      setNotice(!target ? '当前设计没有可替换的图片。' : '快速编辑每次只能替换一张图片。');
      return;
    }
    if (quick && isCodeLayer(target) && !confirm('替换将移除此层的 Code 源码与参数，是否继续？')) return;
    for (const file of Array.from(files)) {
      try {
        const a = await upload(file);
        if (engine !== adapter.current) return;
        if (quick && target) {
          if (useEditor.getState().present !== state.present) throw Error('画稿已变化，请重新替换。');
          useEditor.getState().patch(target.id, {
            src: a.url,
            assetId: a.id,
            intrinsicWidth: a.width,
            intrinsicHeight: a.height,
          });
        } else {
          const d = useEditor.getState().present;
          useEditor.getState().add(placedImage(d, a));
        }
      } catch (e) {
        if (engine !== adapter.current) return;
        if (e instanceof ImageSizeError) {
          setPendingImages((items) => [...items, { file, size: e, targetId: quick ? target?.id : undefined }]);
        } else setNotice(message(e));
      }
    }
  }
  if (p.loading)
    return (
      <div className="boot">
        <Spinner />
        正在打开设计…
      </div>
    );
  if (!p.project)
    return (
      <div className="boot">
        <ErrorBox error={p.error} />
        <button onClick={() => nav('/projects')}>返回项目</button>
        <button onClick={() => void p.load()}>重试</button>
      </div>
    );
  return (
    <div className="editor">
      <EditorToolbar
        project={p}
        pendingProposal={pendingProposal}
        requestSave={() => needsReview() ? Promise.resolve(false) : p.save()}
        leave={leave}
        quick={quick}
        openRaw={openRaw}
        user={user}
        open={setModal}
      />
      {pendingProposal && reviewReminder && (
        <Dialog title="AI 方案尚未应用" onClose={() => setReviewReminder(false)}>
          <p>当前预览还没有写入画稿。请在 AI 面板点击「接受」保存所选修改，或点击「放弃」保留原稿。</p>
          <footer>
            <button className="primary" onClick={() => { setReviewReminder(false); setDrawer('tool'); }}>
              返回审阅
            </button>
          </footer>
        </Dialog>
      )}
      {pending && (
        <div className="editor-alert" role="alert">
          <AlertCircle size={16} />
          <span>{pending.file.name} · {pending.size.message}可导入 {pending.size.targetWidth}×{pending.size.targetHeight} 副本，原图不变。</span>
          <button disabled={resizing} onClick={importSmaller}>{resizing ? '正在导入…' : '缩小后导入'}</button>
          <button disabled={resizing} onClick={() => setPendingImages((items) => items.slice(1))}>关闭</button>
        </div>
      )}
      {(p.error || notice || canvasNotice) && (
        <div className={`editor-alert ${p.externalUpdate ? 'editor-external-update' : ''}`} role="alert">
          <AlertCircle size={16} />
          <span>{p.error || notice || canvasNotice}</span>
          {!p.error && !notice && problemLayer && (
            <button
              onClick={() => {
                store.select([problemLayer]);
                if (!quick) setTool('layers');
              }}
            >
              定位问题图层
            </button>
          )}
          {!p.error && !notice && problemLayer && (
            <button
              onClick={() => {
                setCanvasNotice('');
                void adapter.current?.setDocument(store.present, true);
              }}
            >
              重试图片
            </button>
          )}
          {p.status === 'conflict' ? (
            <>
              <button
                onClick={async () => {
                  await p.keepMine();
                  setNotice('已保留我的修改，可通过恢复稿继续编辑。');
                }}
              >
                保留我的修改
              </button>
              <button
                onClick={async () => {
                  await p.inspectLatest();
                  await p.keepMine();
                  setModal('recovery');
                }}
              >
                {directory||user === localUser ? '查看本机最新版本' : '查看服务器最新版本'}
              </button>
              <button onClick={() => void p.load()}>重新加载最新版本</button>
              <button
                onClick={async () => {
                  await p.keepMine();
                  setModal('recovery');
                }}
              >
                放弃本地修改
              </button>
              <button
                onClick={async () => {
                  try {
                    const copy = await p.saveCopy();
                    nav(`/editor/${copy.id}`);
                  } catch (e) {
                    setNotice(message(e));
                  }
                }}
              >
                另存为新项目
              </button>
            </>
          ) : p.status === 'error' ? (
            <button onClick={() => void p.save()}>重试保存</button>
          ) : (
            <button onClick={() => notice ? setNotice('') : setCanvasNotice('')}>关闭</button>
          )}
        </div>
      )}
      {p.previewWarning && (
        <div className="editor-alert" role="alert">
          <AlertCircle size={16} />
          <span>{p.previewWarning}</span>
        </div>
      )}
      {p.recoveryWarning && (
        <div className="editor-alert" role="alert">
          <AlertCircle size={16} />
          <span>{p.recoveryWarning}</span>
          <button onClick={() => p.downloadRecovery()}>下载恢复稿</button>
        </div>
      )}
      <div
        onPointerDownCapture={(event) => {
          if (event.target instanceof HTMLInputElement && event.target.type === 'range' && !event.target.closest('.code-panel'))
            useEditor.setState({ sliderRevision: useEditor.getState().revision });
        }}
        className={
          'editor-body ' +
          (tool === 'layers' ? 'layer-focus ' : '') +
          (quick ? 'quick-mode ' : '') +
          (drawer ? 'show-' + drawer : '')
        }
      >
        <aside className="tool-rail" aria-label="设计工具">
          {!quick && (
            <button
              aria-label="AI 局部编辑"
              title={'AI 设计助手 · ' + (remote ? presence.label : paired ? '本机已连接' : mcp.channel ? '本机已连接，打开以共享当前画稿' : '本机 MCP')}
              aria-pressed={tool === 'assistant'}
              className={
                'ai-action' +
                (tool === 'assistant' ? ' active' : '') +
                ((remote ? presence.client : mcp.channel) ? ' has-mcp' : '')
              }
              onClick={() => {
                if (tool === 'assistant' && (!matchMedia('(max-width: 940px)').matches || drawer === 'tool'))
                  moveTool();
                else {
                  setTool('assistant');
                  setDrawer('tool');
                }
              }}
            >
              <Sparkles size={20} />
              <span>AI</span>
            </button>
          )}
          {!quick &&
            tools.map(([Icon, key, label]) => (
              <button
                key={key}
                title={key === 'text' ? '文字 · T' : key === 'shapes' ? '图形 · U' : label}
                className={tool === key ? 'active' : ''}
                onClick={() => chooseTool(key)}
              >
                <Icon size={21} />
                <span>{label}</span>
              </button>
            ))}
          <button
            className="property-tool"
            onClick={() => setDrawer((d) => (d === 'properties' ? null : 'properties'))}
          >
            <SlidersHorizontal size={20} />
            <span>{quick ? '编辑内容' : '属性'}</span>
          </button>
        </aside>
        {!quick && (tool === 'assistant' || (paired && !remote) || openedAssistant===id) && (
          <AssistantPanel
            codeKey={identity === codeKey ? identity : ''}
            closeCode={() => {
              changeTool(previous.current?.tool ?? null);
              setDrawer(previous.current?.drawer ?? null);
              previous.current = undefined;
              setCodeKey('');
            }}
            collapsed={tool !== 'assistant'}
            reveal={() => { setTool('assistant'); setDrawer('tool'); }}
            fillRequest={fillRequest} clearFill={()=>requestFill(undefined)}
            toolRequest={toolRequest}
            clearToolRequest={()=>requestTool(undefined)}
            userId={user.id}
            onAdjust={id => {focusTone({id});setTab('adjust');if(matchMedia('(max-width: 940px)').matches)setDrawer('properties')}}
            key={id}
            project={p.project}
            status={p.status}
            save={p.save}
            close={moveTool}
            viewport={adapter.current?.viewRect()}
            host={workspace.current}
            presence={presence}
            remote={!directory && remote}
            setPaired={setPaired}
            setPendingProposal={setPendingProposal}
            turns={turns}
            setTurns={setTurns}
          />
        )}
        {!quick && tool && tool !== 'assistant' && (
          <aside className="tool-panel" key={tool}>
            <button className="icon close-drawer" aria-label="关闭工具" onClick={() => setDrawer(null)}>
              <X size={18} />
            </button>
            {tool === 'boards' ? (
              <BoardsPanel rulers={rulers} toggle={() => setRulers(!rulers)} />
            ) : (
              <ToolPanel tool={tool} user={user} onGroupAction={onGroupAction} />
            )}
          </aside>
        )}
        <div className="workspace-column">
          {!quick ? (
            <OptionsBar move={moveTool} style={() => setTab('effects')} />
          ) : (
            <div className="canvas-label">
              <span>
                <MousePointer2 size={12} /> 快速编辑 · 布局保护已开启
              </span>
              <span>
                {store.present.canvas.width} × {store.present.canvas.height} px
              </span>
            </div>
          )}
          <div
            className={`canvas-workspace ${dropping ? 'is-dropping' : ''}`}
            aria-label="画布工作区"
            title="双指滑动平移 · 捏合或 Ctrl/⌘/Alt + 滚轮缩放 · 空格拖动"
            ref={workspace}
            onContextMenuCapture={(e) => {
              if (quick || (e.target as Element).closest('.proposal-preview')) return;
              e.preventDefault();
              openLayerMenu(adapter.current?.layerAt(e.nativeEvent) ?? '', e.clientX, e.clientY);
            }}
            onDragOver={(e) => {
              e.preventDefault();
              setDropping(true);
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropping(false);
            }}
            onDrop={(e) => {
              e.preventDefault();
              void drop(e.dataTransfer.files);
            }}
          >
            <div className="canvas-stage">
              <canvas ref={canvasEl} />
            </div>
            {dropping && (
              <div className="drop-overlay">
                <Image size={35} />
                <b>{quick ? '拖放以替换产品图片' : '释放鼠标，添加产品图片'}</b>
              </div>
            )}
          </div>
          <footer className="canvas-footer">
            <span>
              <Move size={13} />{' '}
              {store.selected.length
                ? `已选 ${store.selected.length} 个图层`
                : `${store.present.elements.length} 个图层`}
            </span>
            <div>
              <button className="icon" title="缩小" onClick={() => stepZoom(-0.1)}>
                <Minus size={14} />
              </button>
              <ZoomSelect source={viewZoom} changeZoom={changeZoom} />
              <button className="icon" title="放大" onClick={() => stepZoom(0.1)}>
                <Plus size={14} />
              </button>
              <button onClick={fit}>
                <Scan size={14} />
                适应画布
              </button>
              <button onClick={() => changeZoom(1)}>100%</button>
            </div>
            <button className="edit-selected" onClick={() => setDrawer('properties')}>
              {quick
                ? '编辑内容'
                : selectedLayer?.type === 'text'
                  ? '编辑文字'
                  : selectedLayer?.type === 'image'
                    ? '编辑图片'
                    : selectedLayer
                      ? '编辑图层'
                      : '设计属性'}
            </button>
          </footer>
        </div>
        {quick ? (
          <aside className="properties-panel quick-panel">
            <button className="icon close-drawer" aria-label="关闭属性" onClick={() => setDrawer(null)}>
              <X size={18} />
            </button>
            <div className="panel-title">编辑内容</div>
            <QuickPanel />
          </aside>
        ) : (
          <Inspector
            backgroundOpen={tool==='background' && drawer!=='properties'}
            onFill={id=>{requestFill(id);setTool('assistant');setDrawer('tool')}}
            onProgram={id=>{
              requestTool(id);
              if (identity) setCodeKey(identity);
              changeTool('assistant');
              setDrawer('tool');
            }}
            onMatch={()=>{setTool('assistant');setDrawer('tool')}}
            toneFocus={toneFocus}
            tab={tab}
            setTab={setTab}
            close={() => setDrawer(null)}
            onGroupAction={onGroupAction}
            focused={tool === 'layers'}
          />
        )}
      </div>
      {!quick && (
        <LayerMenu
          copy={()=>{if(copyLayers())setNotice('已复制。在本标签页打开目标设计，右击图层或空白处选择“粘贴图层”。')}}
          paste={pasteLayers}
          review={() => {
            setTool('assistant');
            setDrawer('tool');
          }}
        />
      )}
      {modal === 'recovery' && <ProjectRecoveryDialog project={p} onClose={() => setModal(null)} />}{' '}
      {modal === 'export' && (
        <ExportDialog design={store.present} name={p.name} onClose={() => setModal(null)} />
      )}{' '}
      {modal === 'preview' && <PreviewDialog design={store.present} onClose={() => setModal(null)} />}{' '}
      {modal === 'history' && (
        <HistoryDialog project={p.project} onRestore={p.adopt} onClose={() => setModal(null)} />
      )}{' '}
      {modal === 'template' && <SaveTemplateDialog design={store.present} onClose={() => setModal(null)} />}
    </div>
  );
}
