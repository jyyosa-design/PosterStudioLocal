import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { type DesignDocument, type DesignElement, type Program } from '@poster/design-schema';
import { useEditor } from '../../stores/editorStore';
import { message } from '../../services/api';
import { checkTask, materialize, renderTask, type Draft } from './runtime';
import { ProgramFields } from './ProgramEditor';
import { HtmlPanel } from './HtmlPanel';
import { rasterizeCode } from '../../stores/layerTree';
import { downloadTool } from './files';
import { favorite } from './ProgramLibrary';

// A value change is the same executable. Schema, HTML, source or shader changes require activation.
export function executable(p: Program) {
  return JSON.stringify({ ...p, controls: p.controls.map(({ value, ...field }) => field) });
}

export function CodePanel({ base, layer, storage, enabled, activate, blocked, valid, report }: {
  base: DesignDocument; layer: DesignElement; storage: string;
  enabled: boolean; activate: () => void; blocked: boolean;
  valid: () => boolean; report: (s: string) => void;
}) {
  const target = layer.id;
  const initial = useRef(layer.program!);
  const [program, setProgram] = useState(layer.program!);
  const current = useRef(program);
  const [error, fail] = useState('');
  const [saved, mark] = useState('');
  const [rendering, setRendering] = useState(false);
  const [ready, setReady] = useState(false);
  const [writing, setWriting] = useState(false);
  const live = useRef(false);
  const wake = useRef<(() => void) | undefined>(undefined);
  const cleanup = useRef<() => void>(() => {});
  const start = useRef<{base: DesignDocument; revision: number} | undefined>(undefined);
  const fields = useRef<HTMLFieldSetElement>(null);
  const pointer = useRef(false);
  const requested = useRef(false);
  const ignored = useRef(false);
  const working = useEditor(s => !!s.programWrite);
  let reason = '';
  try { checkTask(base, {program, target}); } catch (e) { reason = message(e); }
  const disabled = !!reason || blocked || working;

  function restore() {
    cleanup.current();
    start.current = undefined;
    setProgram(current.current = layer.program!);
    setReady(false);
    setRendering(false);
    fail('');
  }
  useLayoutEffect(() => {
    live.current = true;
    restore();
    if (requested.current && enabled && !blocked) {
      requested.current = false;
      change({ ...layer.program! });
    }
    return () => { live.current = false; cleanup.current(); };
  }, [base, blocked, enabled]);

  function change(next: Program) {
    if (disabled || ignored.current) return;
    start.current ??= {base, revision: useEditor.getState().revision};
    setProgram(current.current = next);
    fail('');
    setReady(false);
    setRendering(true);
    if (wake.current) wake.current(); else preview();
  }

  // Preview assets live only in the canvas adapter. Never put a blob URL in history.
  function preview() {
    // At most one Worker and one coalesced next value per gesture. A long drag
    // must paint intermediate frames even when events arrive faster than rendering.
    const controller = new AbortController();
    const {signal} = controller;
    let busy = true;
    let draft: Draft | undefined;
    async function render() {
      const value = current.current;
      try {
        const out = await renderTask(base, {program: value, target}, signal, true);
        if (signal.aborted || base !== useEditor.getState().present) return out.release();
        // Activation validates the executable. Keep the cached layer interactive
        // while idle instead of leaving the canvas in a transient render forever.
        if (value === current.current && JSON.stringify(value) === JSON.stringify(layer.program)) {
          out.release();
          cleanup.current();
          start.current = undefined;
          setRendering(false);
          setReady(true);
          return;
        }
        const last = draft;
        draft = out;
        useEditor.setState({ programPreview: {base, design: out.design} });
        last?.release();
        if (value === current.current) setReady(true);
      } catch (e) {
        if (!signal.aborted && value === current.current) fail(message(e));
      } finally {
        if (!signal.aborted) {
          if (value !== current.current) void render();
          else { busy = false; setRendering(false); }
        }
      }
    }
    wake.current = () => {
      if (!busy && !signal.aborted) {
        busy = true;
        void render();
      }
    };
    const timer = setTimeout(() => void render(), 16);
    cleanup.current = () => {
      clearTimeout(timer);
      controller.abort();
      wake.current = undefined;
      if (draft && useEditor.getState().programPreview?.design === draft.design)
        useEditor.setState({programPreview: undefined});
      draft?.release();
      draft = undefined;
    };
  }

  function cancel() {
    ignored.current = pointer.current;
    restore();
  }
  function finish(force = false) {
    const gesture = start.current;
    if (!gesture || !enabled || disabled || useEditor.getState().programWrite) return;
    const next = current.current;
    if (!force && JSON.stringify(next) === JSON.stringify(layer.program)) return restore();
    start.current = undefined;
    cleanup.current();
    setReady(false);
    setRendering(false);
    setWriting(true);
    // Once released, finish against the captured document even if the user selects a sibling.
    const verify = () => {
      const state = useEditor.getState();
      if (!valid() || gesture.base !== state.present || gesture.revision !== state.revision)
        throw Error('画稿或权限已变化，未写入旧结果。请重新调整。');
      checkTask(gesture.base, {program: next, target});
    };
    async function commit() {
      let draft: Draft | undefined;
      try {
        verify();
        draft = await renderTask(base, {program: next, target}, new AbortController().signal);
        verify();
        const result = await materialize(draft, next, true);
        verify();
        useEditor.getState().commit(result);
        return true;
      } catch (e) {
        if (live.current && useEditor.getState().present === base) {
          start.current = gesture;
          fail(message(e));
        } else report(message(e));
        return false;
      } finally {
        draft?.release();
        if (live.current) setWriting(false);
      }
    }
    const job = commit().finally(() => {
      if (useEditor.getState().programWrite === job) useEditor.setState({programWrite: undefined});
    });
    useEditor.setState({programWrite: job});
  }
  useEffect(() => {
    function end() {
      if (pointer.current) finish();
      pointer.current = ignored.current = false;
    }
    function abort() { if (pointer.current) cancel(); pointer.current = ignored.current = false; }
    function escape(e: KeyboardEvent) { if (e.key === 'Escape' && start.current) { e.stopPropagation(); cancel(); } }
    // Native color pickers emit many input events before a single change.
    const group = fields.current;
    function picked(e: Event) {
      if (e.target instanceof HTMLInputElement && e.target.type === 'color') finish();
    }
    group?.addEventListener('change', picked);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', abort);
    window.addEventListener('keydown', escape, true);
    window.addEventListener('blur', end);
    return () => {
      group?.removeEventListener('change', picked);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', abort);
      window.removeEventListener('keydown', escape, true);
      window.removeEventListener('blur', end);
    };
  });
  return <section className="code-panel program-window" aria-label="图层参数">
    <div className="program-tools">
      <div className="program-scroll" data-preview={ready ? 'ready' : 'idle'}>
        <h3>{program.name}</h3>
        <p>{reason || (program.kind === 'pixels' ? '取样不含本层。底图改变后请重新计算。' : '本机运行 · 调整结束后可一步撤销')}</p>
        {!enabled && !reason && <button className="program-primary" disabled={disabled} onClick={() => {requested.current = true; activate();}}>
          {program.kind === 'pixels' ? '允许取样并运行' : '运行预览'}
        </button>}
        <fieldset ref={fields} disabled={disabled || !enabled}
          onPointerDownCapture={e => {
            ignored.current = false;
            pointer.current = !!(e.target as Element).closest('input[type=range],.program-point,.tone-curve');
          }}
          onKeyDown={e => {
            e.stopPropagation();
            if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.target instanceof HTMLInputElement)
              e.target.blur();
          }}
          onKeyUp={e => { if (e.target instanceof HTMLInputElement && e.target.type === 'range') finish(); }}
          onBlur={() => {if (!pointer.current) finish();}}
          onChange={e => {
            const el = e.target;
            if (el instanceof HTMLSelectElement || (el instanceof HTMLInputElement &&
              (el.type === 'checkbox' || (el.type === 'range' && !pointer.current && !el.matches(':focus'))))) finish();
          }}
          onClick={e => { if ((e.target as Element).closest('button')) finish(); }}>
          {program.html && enabled
            ? <HtmlPanel program={program} update={change} disabled={disabled} finish={() => finish()} cancel={cancel}/>
            : <ProgramFields program={program} update={change}/>}
        </fieldset>
        <div className="program-row">
          <button disabled={working || rendering} onClick={() => {
            try { downloadTool(program); } catch(e) { fail(message(e)); }
          }}>下载工具 JSON</button>
          <button disabled={disabled || rendering || !!error || JSON.stringify(program)!==JSON.stringify(layer.program)}
            onClick={() => {
              if (!confirm('栅格化将保留当前图片和样式，移除此层的源码与参数。可撤销，收藏不受影响。')) return;
              const state = useEditor.getState();
              if (base !== state.present || !valid() || state.programWrite) return;
              try { restore(); state.update(d => rasterizeCode(d, target)); } catch(e) { fail(message(e)); }
            }}>栅格化</button>
        </div>
        {error && <p role="alert">{error} <button disabled={disabled} onClick={() => finish()}>重试</button></p>}
      </div>
      <div className="program-footer">
        <div className="program-row">
          {program.kind === 'pixels' && enabled && <button disabled={disabled}
            onClick={() => {change({...program}); finish(true);}}>重新计算</button>}
          <button disabled={!enabled || disabled} onClick={() => {change(initial.current); finish();}}>重置</button>
          <button disabled={working} onClick={() => {
            try { favorite(storage, program); mark(JSON.stringify(program)); } catch(e) { fail(message(e)); }
          }}>{saved === JSON.stringify(program) ? '已收藏' : '收藏工具'}</button>
          <small role="status">{writing ? '正在应用…' : rendering ? '预览中…' : ready ? '实时预览' : enabled ? '已启用' : '未运行'}</small>
        </div>
      </div>
    </div>
  </section>;
}
