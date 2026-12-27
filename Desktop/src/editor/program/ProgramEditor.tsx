import { downloadTool } from './files';
import { HtmlPanel } from './HtmlPanel';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CodeXml, Star, GripHorizontal, Maximize, Columns2, PanelsTopLeft, X, RotateCcw } from 'lucide-react';
import { programSchema, type Program, type DesignDocument, findDesignElement } from '@poster/design-schema';
import { Curve } from '../TonePanel';
import { ProposalPreview } from '../ProposalPreview';
import { useEditor } from '../../stores/editorStore';
import { message } from '../../services/api';
import { favorite } from './ProgramLibrary';
import { renderTask, materialize, type Draft, type Task } from './runtime';
type Control = Program['controls'][number];
function Field({ c, set }: { c: Control; set: (v: Control['value']) => void }) {
  if (c.type === 'curve')
    return (
      <div>
        {c.label}
        <Curve
          preview
          a={{ id: 'program', name: c.label, kind: 'curves', channel: 'rgb', points: c.value }}
          edit={(a) => {
            if (a.kind === 'curves') set(a.points);
          }}
        />
      </div>
    );
  if (c.type === 'slider')
    return (
      <label>
        <span>
          {c.label}
          <output>
            {c.value}
            {c.unit}
          </output>
        </span>
        <input
          aria-label={c.label}
          type="range"
          value={c.value}
          min={c.min}
          max={c.max}
          step={c.step}
          onChange={(e) => set(e.target.valueAsNumber)}
        />
      </label>
    );
  if (c.type === 'point') {
    const move = (el: HTMLElement, x: number, y: number) => {
      const r = el.getBoundingClientRect();
      const norm = (v: number) => Math.max(0, Math.min(1, Math.round(v * 100) / 100));
      set([norm((x - r.left) / r.width), norm((y - r.top) / r.height)]);
    };
    return (
      <div>
        <span>
          {c.label}
          <output>{c.value.map((n) => Math.round(n * 100) + '%').join(' × ')}</output>
        </span>
        <div
          className="program-point"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            move(e.currentTarget, e.clientX, e.clientY);
          }}
          onPointerMove={(e) => {
            if (e.currentTarget.hasPointerCapture(e.pointerId)) move(e.currentTarget, e.clientX, e.clientY);
          }}
        >
          <i style={{ left: c.value[0] * 100 + '%', top: c.value[1] * 100 + '%' }} />
        </div>
        {c.value.map((n, i) => (
          <input
            className="program-coordinate"
            key={i}
            aria-label={c.label + (i ? ' Y' : ' X')}
            type="range"
            value={n}
            min="0"
            max="1"
            step=".01"
            onChange={(e) => {
              const xy = [...c.value] as [number, number];
              xy[i] = e.target.valueAsNumber;
              set(xy);
            }}
          />
        ))}
      </div>
    );
  }
  return (
    <label>
      <span>
        {c.label}
        {c.type === 'select' ? (
          <select aria-label={c.label} value={c.value} onChange={(e) => set(e.target.value)}>
            {c.options.map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        ) : c.type === 'switch' ? (
          <input type="checkbox" checked={c.value} onChange={(e) => set(e.target.checked)} />
        ) : (
          <input
            aria-label={c.label}
            type={c.type}
            value={c.value}
            maxLength={500}
            onChange={(e) => set(e.target.value)}
          />
        )}
      </span>
    </label>
  );
}
export function ProgramFields({ program, update }: { program: Program; update: (p: Program) => void }) {
  return program.controls.map((c, i) => (
    <div className="program-field" key={c.key}>
      {c.group && c.group !== program.controls[i - 1]?.group && <b>{c.group}</b>}
      <Field
        c={c}
        set={(value) => {
          const controls = program.controls.slice();
          controls[i] = { ...c, value } as Control;
          update({ ...program, controls });
        }}
      />
    </div>
  ));
}

const panels = [
  ['sidebar', '侧栏', Columns2],
  ['floating', '浮窗', PanelsTopLeft],
  ['fullscreen', '全屏', Maximize],
] as const;
const labels = { draw: '程序绘图', pixels: '画板像素', edit: '图层操作' };
type Props = {
  conflict: boolean;
  temporary?: boolean;
  sourceOpen?: boolean;
  base: DesignDocument;
  task: Task;
  host: HTMLElement | null;
  storage: string;
  exit: (applied?: boolean) => void;
};
export function ProgramEditor({ sourceOpen, temporary, conflict, base, task, host, storage, exit }: Props) {
  const [program, update] = useState(task.program);
  const [panel, setPanel] = useState<Program['panel']>(sourceOpen ? 'sidebar' : program.panel);
  const [enabled, enable] = useState(false);
  const [keep, setKeep] = useState(true);
  const [copied, setCopied] = useState('');
  const [saved, setSaved] = useState('');
  const [raw, setRaw] = useState<string | undefined>(sourceOpen ? program.code : undefined);
  const sourceBase = useRef(program);
  type Tab = 'code' | 'html' | 'wgsl' | 'json';
  const [tab, selectTab] = useState<Tab>('code');
  const tabs: Partial<Record<Tab, string>> = {
    code: '脚本',
    html: 'HTML',
    ...(program.kind === 'pixels' ? { wgsl: 'WGSL' } : {}),
    json: '完整定义',
  };
  const title = { code: '工具脚本', json: '工具定义 JSON', html: '工具 HTML', wgsl: '像素 WGSL' }[tab];
  const [error, fail] = useState('');
  const [busy, setBusy] = useState(false);
  const [draft, show] = useState<{ out: Draft; program: Program }>();
  const [ready, setReady] = useState<DesignDocument>();
  const [stage, setStage] = useState<HTMLDivElement | null>(null);
  const [position, move] = useState({
    left: Math.max(4, Math.min(64, window.innerWidth - 346)),
    top: Math.max(4, Math.min(98, window.innerHeight - 564)),
  });
  const grab = useRef({ x: 0, y: 0 });
  const live = useRef(true);
  const target = task.target ? findDesignElement(base.elements, task.target) : undefined;
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const signal = controller.signal;
    fail('');
    const timer = setTimeout(async () => {
      try {
        const out = await renderTask(base, { program, target: task.target }, signal);
        if (signal.aborted) {
          out.release();
          return;
        }
        show({ out, program });
      } catch (e) {
        if (!signal.aborted) fail(message(e));
      }
    }, 120);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [base, task, program, enabled]);
  useEffect(() => () => draft?.out.release(), [draft]);
  const canApply =
    enabled && draft && draft.program === program && ready === draft.out.design && raw === undefined && !busy;
  const tool = { ...program, panel: sourceOpen && panel === 'sidebar' ? program.panel : panel };
  async function apply() {
    if (!draft || !canApply || base !== useEditor.getState().present) return;
    setBusy(true);
    try {
      const result = await materialize(draft.out, tool, keep);
      if (!live.current || base !== useEditor.getState().present) throw Error('画板已变化，请重新预览。');
      useEditor.getState().commit(result, task.target ? undefined : [draft.out.id]);
      exit(true);
    } catch (e) {
      if (live.current) {
        fail(message(e));
        setBusy(false);
      }
    }
  }
  function readSource() {
    const old = sourceBase.current;
    const value =
      tab === 'json'
        ? JSON.parse(raw!)
        : {
            ...old,
            [tab]: raw?.trim() ? raw : undefined,
            ...(tab === 'code' && raw !== old.code ? { wgsl: undefined } : {}),
          };
    const next = programSchema.parse(value);
    if (next.kind !== program.kind) throw Error('请保持工具类型不变');
    return next;
  }
  function changeTab(key: Tab) {
    try {
      const next = readSource();
      sourceBase.current = next;
      setRaw(key === 'json' ? JSON.stringify(next, null, 2) : (next[key] ?? ''));
      selectTab(key);
      fail('');
    } catch (e) {
      fail(message(e).slice(0, 180));
    }
  }
  function source() {
    if (raw === undefined) {
      sourceBase.current = tool;
      selectTab('code');
      setRaw(program.code);
      return;
    }
    try {
      const next = readSource();
      setPanel(next.panel);
      update(next);
      enable(true);
      fail('');
      setRaw(undefined);
    } catch (e) {
      fail(message(e).slice(0, 180));
    }
  }
  const selectedHost = panel === 'fullscreen' ? stage : host;
  const content = (
    <section
      className={'program-window program-' + panel}
      aria-label="工具工作区"
      style={panel === 'floating' ? position : undefined}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape' && !busy && raw === undefined) exit();
      }}
    >
      {panel === 'fullscreen' && (
        <div className="program-stage" ref={setStage}>
          {!draft && '运行后可在此对照原稿'}
        </div>
      )}
      <div className="program-tools">
        <div className="program-heading">
          {panel === 'floating' && (
            <span
              aria-label="拖动浮窗"
              className="program-grab"
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                grab.current = { x: e.clientX - position.left, y: e.clientY - position.top };
              }}
              onPointerMove={(e) => {
                if (e.currentTarget.hasPointerCapture(e.pointerId))
                  move({
                    left: Math.max(
                      0,
                      Math.min(
                        innerWidth - e.currentTarget.parentElement!.offsetWidth,
                        e.clientX - grab.current.x,
                      ),
                    ),
                    top: Math.max(
                      0,
                      Math.min(
                        innerHeight - e.currentTarget.parentElement!.parentElement!.offsetHeight,
                        e.clientY - grab.current.y,
                      ),
                    ),
                  });
              }}
            >
              <GripHorizontal size={16} />
            </span>
          )}
          <strong>{labels[program.kind]}</strong>
          {panels.map(([key, label, Icon]) => (
            <button
              key={key}
              title={label}
              aria-label={label}
              aria-pressed={panel === key}
              disabled={busy}
              onClick={() => setPanel(key)}
            >
              <Icon size={15} />
            </button>
          ))}
          <button title="关闭工具" disabled={busy} onClick={() => exit()}>
            <X size={16} />
          </button>
        </div>
        <div className="program-scroll">
          <h3>{program.name}</h3>
          <p>{target ? '更新 · ' + target.name : '新建独立图层'} · 本机执行</p>
          {task.notes?.map((note,i) => <p key={i}>{note}</p>)}
          {task.proposed && <button disabled={busy || raw !== undefined}
            onClick={() => {update(task.proposed!); enable(false);}}>改用提议值并重新预览</button>}
          {target?.program && target.program.kind !== program.kind && <p>应用后会替换原工具定义。</p>}
          {program.kind === 'pixels' && (
            <p>
              读取画板合成像素，生成 {base.canvas.width} × {base.canvas.height} px 的独立效果层。
              {draft?.out.backend}
            </p>
          )}
          {target?.program && !keep && <p role="status">仅保留结果会移除此层原有源码和参数，可撤销。</p>}
          <button disabled={busy || raw !== undefined} onClick={() => {
            try { downloadTool(tool); } catch(e) { fail(message(e)); }
          }}>下载工具 JSON</button>
          <fieldset disabled={busy}>
            {raw === undefined ? (
              program.html && enabled ? (
                <HtmlPanel program={program} update={update} disabled={busy} />
              ) : (
                <ProgramFields program={program} update={update} />
              )
            ) : (
              <>
                <div className="program-row">
                  {(Object.keys(tabs) as Tab[]).map((key) => (
                    <button
                      key={key}
                      aria-pressed={tab === key}
                      disabled={tab === key}
                      onClick={() => changeTab(key)}
                    >
                      {tabs[key]}
                    </button>
                  ))}
                </div>
                <p>
                  {tab === 'json'
                    ? '可修改名称、面板布局、控件和脚本。'
                    : tab === 'html'
                      ? '支持 HTML 和 CSS。用 data-key 绑定参数，清空后恢复默认面板。脚本与外部资源已禁用。'
                      : tab === 'wgsl'
                        ? '填写单个 vec3f 表达式，使用 rgb、uv 和 p_参数名。保留等效 JS 供 CPU 使用。'
                        : 'p 为控件值，w 和 h 为尺寸。' +
                          (program.kind === 'draw'
                            ? '返回路径数组。'
                            : program.kind === 'edit'
                              ? '返回图层操作数组。'
                              : '直接修改 pixels 数组。编辑脚本会清除旧的 WGSL 加速表达式。')}
                </p>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(raw);
                      setCopied(raw);
                    } catch {
                      fail('请选中源码，使用系统复制快捷键。');
                    }
                  }}
                >
                  {copied === raw ? '已复制' : tab === 'json' ? '复制工具定义' : '复制' + tabs[tab]}
                </button>
                <textarea
                  aria-label={title}
                  spellCheck={false}
                  value={raw}
                  onChange={(e) => setRaw(e.target.value)}
                />
              </>
            )}
            <div className="program-row">
              <button onClick={source}>
                <CodeXml size={15} />
                {raw === undefined ? '工具源码' : '更新并运行'}
              </button>
              {raw !== undefined ? (
                <button
                  onClick={() => {
                    setRaw(undefined);
                    fail('');
                  }}
                >
                  放弃编辑
                </button>
              ) : (
                <button
                  onClick={() => {
                    update(structuredClone(task.program));
                    fail('');
                  }}
                >
                  <RotateCcw size={14} />
                  重置
                </button>
              )}
            </div>
          </fieldset>
          {error && <p role="alert">{error}</p>}
        </div>
        <div className="program-footer">
          <div className="program-row">
            <label>
              <input
                type="checkbox"
                checked={keep}
                disabled={busy}
                onChange={(e) => setKeep(e.target.checked)}
              />
              保留可编辑工具
            </label>
            <button
              disabled={!canApply}
              onClick={() => {
                try {
                  favorite(storage, tool);
                  setSaved(JSON.stringify(tool));
                } catch (e) {
                  fail(message(e));
                }
              }}
            >
              <Star size={14} />
              {saved === JSON.stringify(tool) ? '已收藏' : '收藏工具'}
            </button>
          </div>
          <small>
            {temporary
              ? '应用后保存在本机，清理应用数据前请导出。'
              : keep
                ? '源码与参数随作品保存，收藏仅存本机。'
                : '仅保留处理结果，可在应用前单独收藏工具。'}
          </small>
          <div className="program-row">
            <button disabled={busy} onClick={() => exit()}>
              取消
            </button>
            {!enabled || (!canApply && error) ? (
              <button
                className="program-primary"
                disabled={raw !== undefined || busy}
                onClick={() => {
                  update(structuredClone(program));
                  enable(true);
                }}
              >
                {program.kind === 'pixels' ? '允许取样并运行' : '运行预览'}
              </button>
            ) : (
              <button className="program-primary" disabled={conflict || !canApply} onClick={apply}>
                {conflict
                  ? '请先解决版本冲突'
                  : busy
                    ? '正在应用…'
                    : raw !== undefined
                      ? '请先更新代码'
                      : canApply
                        ? '应用到画布'
                        : '正在预览…'}
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
  return (
    <>
      {panel === 'sidebar' ? content : createPortal(content, host?.closest('.editor') ?? document.body)}
      {selectedHost && draft && (
        <ProposalPreview
          host={selectedHost}
          base={base}
          design={draft.out.design}
          ids={[draft.out.id]}
          ready={setReady}
        />
      )}
    </>
  );
}
