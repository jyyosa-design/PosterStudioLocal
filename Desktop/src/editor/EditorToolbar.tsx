import { downloadPoster } from '../services/portable';
import { message } from '../services/api';
import { APP_VERSION } from '../version';
import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Bookmark,
  Check,
  Clock,
  Download,
  Eye,
  History,
  MoreHorizontal,
  Redo2,
  Save,
  Undo2,
  SlidersHorizontal,
} from 'lucide-react';
import type { User } from '@poster/design-schema';
import { ThemeToggle } from '../components/ThemeToggle';
import { Spinner } from '../components/ui';

import { useEditor } from '../stores/editorStore';
import type { useProject } from './useProject';

export type EditorModal = 'preview' | 'history' | 'export' | 'template' | 'recovery';
interface Props {
  project: ReturnType<typeof useProject>;
  pendingProposal: boolean;
  requestSave: () => Promise<boolean>;
  user: User;
  quick: boolean;
  openRaw: () => void;
  leave: () => void;
  open: (modal: EditorModal) => void;
}
export function EditorToolbar({ project: p, pendingProposal, requestSave, user, quick, openRaw, leave, open }: Props) {
  const [expanded, setExpanded] = useState(false);
  const store = useEditor();
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!expanded) return;
    const outside = (e: PointerEvent) => {
      if (!menu.current?.contains(e.target as Node)) setExpanded(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExpanded(false);
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', key);
    };
  }, [expanded]);
  const state = store.programWrite && p.status === 'saved' ? 'saving' : pendingProposal && p.status === 'saved' ? 'review' : p.status;
  const label = {
    review: 'AI 预览待接受',
    saved: '已保存到本机',
    dirty: '待保存',
    saving: '保存中',
    error: '保存失败',
    conflict: '版本冲突',
    recovery: '有恢复稿',
  }[state];
  return (
    <header className="editor-top">
      <button className="icon back" title="返回我的设计" aria-label="返回我的设计" onClick={leave}>
        <ArrowLeft size={19} />
      </button>
      <img src="/mark.svg" className="editor-mark" alt="" width="31" height="31" />
      <small className="version-badge editor-version" title={`本地版 0.4.0 · 编辑器 v${APP_VERSION}`}>
        v{APP_VERSION}
      </small>
      <input
        className="project-name"
        aria-label="项目名称"
        title="点击重命名"
        value={p.name}
        maxLength={200}
        onChange={(e) => p.setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
        }}
        onBlur={() => {
          if (!p.name.trim()) p.setName('未命名海报');
        }}
      />
      <span role="status" className={'save-state ' + state} title={label} aria-label={label}>
        {p.status === 'saving' ? (
          <Spinner />
        ) : state === 'saved' ? (
          <Check size={15} />
        ) : (
          <AlertCircle size={15} />
        )}
        <span>{label}</span>
      </span>
      <div className="editor-top-spacer" />
      <div className="undo-buttons">
        <button
          className="icon"
          disabled={!store.past.length}
          title="撤销 ⌘Z"
          aria-label="撤销"
          onClick={store.undo}
        >
          <Undo2 size={18} />
        </button>
        <button
          className="icon"
          disabled={!store.future.length}
          title="重做 ⇧⌘Z"
          aria-label="重做"
          onClick={store.redo}
        >
          <Redo2 size={18} />
        </button>
      </div>
      {user.role !== 'editor' && (
        <div className="mode-switch">
          <button aria-pressed={quick} onClick={openRaw}>
            RAW 处理
          </button>
          <button aria-pressed={!quick}>专业设计</button>
        </div>
      )}
      <div ref={menu} className="edit-options">
        <button
          aria-label="更多操作"
          className="icon"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          <MoreHorizontal size={19} />
        </button>
        {expanded && (
          <div className="popover" onClick={() => setExpanded(false)}>
            {user.role !== 'editor' && (
              <button className="compact-option" onClick={openRaw}>
                <SlidersHorizontal />
                RAW 处理
              </button>
            )}
            <button className="compact-option" onClick={() => void requestSave()}>
              <Save />
              保存设计
            </button>
            <button
              onClick={async () => {
                if (await requestSave()) open('history');
              }}
            >
              <Clock />
              版本历史
            </button>
            <button
              onClick={async () => {
                await p.keepMine();
                await p.inspectLatest();
                open('recovery');
              }}
            >
              <History />
              恢复稿{p.recoveries.length ? ' (' + p.recoveries.length + ')' : ''}
            </button>
            {user.role !== 'editor' && (
              <button onClick={() => open('template')}>
                <Bookmark />
                保存为模板
              </button>
            )}
            <button onClick={async ()=>{
              if(!(await requestSave()))return;
              try{await downloadPoster(p.name,useEditor.getState().present);}
              catch(error){p.setError(message(error));}
            }}><Download/>另存为工程文件</button>
            <ThemeToggle />
          </div>
        )}
      </div>
      <button className="quiet preview-btn" title="预览" aria-label="预览" onClick={() => open('preview')}>
        <Eye size={17} />
        <span>预览</span>
      </button>
      <button
        className="quiet save-btn"
        title="保存"
        aria-label="保存"
        disabled={p.status === 'saving'}
        onClick={() => void requestSave()}
      >
        <Save size={17} />
        <span>保存</span>
      </button>
      <button className="primary export-btn" onClick={() => open('export')}>
        <Download size={16} />
        导出
      </button>
    </header>
  );
}
