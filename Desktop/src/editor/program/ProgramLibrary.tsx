import {
  ClipboardPaste,
  CodeXml,
  Star,
  Trash2,
  ChevronRight,
  SlidersHorizontal,
  Layers,
  Palette,
  Sparkles,
  FileUp,
} from 'lucide-react';
import { maxToolBytes } from './files';
import { useEffect, useRef, useState } from 'react';
import { programSchema, type DesignElement, type Program } from '@poster/design-schema';
import { contours, tone, duotone } from './examples';
import type { Task } from './runtime';
import './program.css';

function read(key: string): Program[] {
  try {
    return programSchema
      .array()
      .max(40)
      .parse(JSON.parse(localStorage.getItem(key) ?? '[]'));
  } catch {
    return [];
  }
}
export function favorite(key: string, p: Program) {
  const rows = read(key).filter((r) => JSON.stringify(r) !== JSON.stringify(p));
  if (rows.length >= 40) throw Error('本机已收藏 40 个工具，请先移除部分收藏。');
  localStorage.setItem(key, JSON.stringify([programSchema.parse(p), ...rows]));
  window.dispatchEvent(new Event('poster:tools-changed'));
}

export function ProgramLibrary({
  storage,
  layer,
  open,
  disabled,
  expanded = false,
  request,
}: {
  storage: string;
  layer?: DesignElement;
  open: (t: Task) => void;
  disabled: boolean;
  expanded?: boolean;
  request?: () => void;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [items, setItems] = useState(() => read(storage));
  useEffect(() => {
    const refresh = () => setItems(read(storage));
    refresh();
    window.addEventListener('poster:tools-changed',refresh);
    return () => window.removeEventListener('poster:tools-changed',refresh);
  }, [storage]);
  const [input, paste] = useState<string>();
  const [error, fail] = useState('');
  const importDefinition = (text: string) => {
    if (new Blob([text]).size > maxToolBytes) return fail('工具文件过大。');
    let program: Program;
    try {
      program = programSchema.parse(JSON.parse(text));
    } catch {
      fail('工具定义无效，请检查版本、控件和脚本。');
      return;
    }
    fail('');
    launch(program);
  };
  const launch = (program: Program) => {
    if (program.kind === 'edit' && !layer) {
      fail('请先选择一个可编辑的图层。');
      return;
    }
    open({ program, target: program.kind === 'edit' ? layer?.id : undefined });
  };
  const Icons = { draw: Layers, pixels: Palette, edit: SlidersHorizontal };
  return (
    <div className="program-library">
      {layer?.program && (
        <button
          disabled={disabled}
          className="program-reopen"
          onClick={() => open({ program: layer.program!, target: layer.id })}
        >
          <SlidersHorizontal size={15} />
          编辑工具 · {layer.program.name}
        </button>
      )}
      <details open={expanded}>
        <summary>
          <CodeXml size={16} />
          可编程工具 <span>{items.length} 个收藏</span>
          <ChevronRight size={14} />
        </summary>
        <p>本机预览，拖动参数实时调整。应用后可从图层重新打开。</p>
        {request && (
          <div className="program-entry">
            <button disabled={disabled} onClick={request}>
              <Sparkles size={15} /> 让 AI 制作工具 <small>填入提示词</small>
            </button>
          </div>
        )}
        {[...items, ...[contours, tone, duotone]].map((p, i) => {
          const Icon = Icons[p.kind];
          return (
            <div className="program-entry" key={i}>
              <button disabled={disabled} onClick={() => launch(p)}>
                <Icon size={15} /> {p.name} <small>{i < items.length ? <Star size={12} /> : '示例'}</small>
              </button>
              {i < items.length && (
                <button
                  aria-label={'移除收藏 ' + p.name}
                  onClick={() => {
                    const next = items.filter((_, idx) => idx !== i);
                    try {
                      localStorage.setItem(storage, JSON.stringify(next));
                      setItems(next);
                    } catch {
                      fail('本机存储不可用');
                    }
                  }}
                >
                  <Trash2 size={14} />
                </button>
              )}
            </div>
          );
        })}
        <div className="program-entry">
          <button disabled={disabled} onClick={() => fileInput.current?.click()}>
            <FileUp size={14} /> 导入工具 JSON
          </button>
          <input
            hidden
            ref={fileInput}
            type="file"
            accept=".json,application/json"
            onChange={async (e) => {
              const file = e.currentTarget.files?.[0];
              e.currentTarget.value = '';
              if (!file) return;
              if (file.size > maxToolBytes) return fail('工具文件过大。');
              try {
                const text = await file.text();
                if (fileInput.current) importDefinition(text);
              } catch {
                fail('无法读取工具文件。');
              }
            }}
          />
        </div>
        {input === undefined ? (
          <div className="program-entry">
            <button
              disabled={disabled}
              onClick={() => {
                fail('');
                paste('');
              }}
            >
              <ClipboardPaste size={14} />
              粘贴工具定义
            </button>
          </div>
        ) : (
          <>
            <textarea
              aria-label="粘贴工具 JSON"
              placeholder="粘贴工具 JSON，检查后手动运行"
              spellCheck={false}
              value={input}
              onChange={(e) => paste(e.target.value)}
            />
            <div className="program-row">
              <button
                onClick={() => {
                  paste(undefined);
                  fail('');
                }}
              >
                取消
              </button>
              <button
                disabled={disabled || !input.trim()}
                onClick={() => importDefinition(input)}
              >
                打开工具
              </button>
            </div>
          </>
        )}
        {error && <small role="alert">{error}</small>}
      </details>
    </div>
  );
}
