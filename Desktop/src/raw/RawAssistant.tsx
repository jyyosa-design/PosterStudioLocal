import type { Photo } from './catalog';
import type { BatchPlan } from './BatchReview';
import { useState, useEffect } from 'react';
import { Sparkles, Unplug } from 'lucide-react';
import type { RawParams } from '@poster/design-schema';
import { useLocalMcp } from '../editor/useLocalMcp';
import { APP_VERSION, bridgeVersionStatus } from '../version';
import type { RenderResult, DisplayResult } from './engine';
import { labels } from './Develop';

export type Suggestion = { title: string; params: RawParams; selected: RawParams };

function changeLabel(key: keyof RawParams, before: RawParams, after: RawParams) {
  const from = before[key],
    to = after[key];
  const label = labels[key];
  if (key === 'turns') return `旋转 ${before.turns * 90}° → ${after.turns * 90}°`;
  if (typeof from === 'number') return `${label} ${from} → ${to}`;
  if (typeof from === 'boolean') return label + (to ? ' 开启' : ' 关闭');
  if (key === 'masks')
    return (
      '蒙版 ' +
      before.masks.length +
      ' → ' +
      after.masks.length +
      ' · ' +
      after.masks.map((m) => m.name).join('、')
    );
  if (key === 'crop') {
    const [, , w, h] = after.crop;
    return `裁切至 ${Math.round(w * 100)}% × ${Math.round(h * 100)}%`;
  }
  if (key === 'hsl') {
    const count = after.hsl.filter((row, i) => row.some((n, j) => n !== before.hsl[i][j])).length;
    return `HSL · 修改 ${count} 个色段`;
  }
  if (key === 'gradeShadows' || key === 'gradeMidtones' || key === 'gradeHighlights') {
    const [hue, strength] = after[key];
    return `${label}分级 ${hue}° · ${strength}%`;
  }
  if (Array.isArray(to)) return `${label}曲线 · ${to.length} 个控制点`;
  return label;
}

export function RawAssistant({
  choices,
  checked,
  inspect,
  review,
  photoId,
  params,
  preview,
  busy,
  proposal,
  show,
  accept,
}: {
  choices: Photo[];
  checked: Photo[];
  inspect: (p: Photo) => Promise<RenderResult>;
  review: (plan: BatchPlan) => void;
  photoId: string;
  params: RawParams;
  preview?: DisplayResult;
  busy: boolean;
  proposal?: Suggestion;
  show: (suggestion?: Suggestion) => void;
  accept: (next: RawParams) => void;
}) {
  const [code, setCode] = useState(''),
    [visual, allow] = useState(false),
    [instruction, type] = useState(''),
    [status, setStatus] = useState('');

  const [scope, setScope] = useState('single');
  const group = scope === 'checked' ? checked : choices;
  const signature = JSON.stringify([photoId, choices.map((p) => p.id), checked.map((p) => p.id)]);
  useEffect(() => {
    setScope('single');
    allow(false);
  }, [signature]);
  const mcp = useLocalMcp({
    group:
      scope !== 'single' && group.length && group.length <= 50
        ? {
            scope,
            photos: group,
            inspect,
            submit: (title, rows) => {
              review({ title, rows });
              setStatus('');
            },
          }
        : undefined,
    raw: true,
    base: params,
    photoId,
    visual,
    blocked: !!proposal || busy || !preview || !photoId,
    histogram: preview?.histogram,
    clipping: preview?.clipping,
    subjectBox: preview?.subjectBox,
    preview: preview && ('frame' in preview ? preview.frame : preview.blob),
    submit(title, next) {
      show({ title, params: next, selected: next });
      setStatus('');
    },
  });
  useEffect(() => {
    setScope('single');
    allow(false);
    setStatus('');
    type('');
    if(mcp.connected) setCode('');
  }, [photoId, mcp.connected]);
  useEffect(() => {
    setStatus('');
  }, [params]);
  const equals = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const keys = proposal
    ? (Object.keys(params) as (keyof RawParams)[]).filter((k) => !equals(proposal.params[k], params[k]))
    : [];
  return (
    <section className="raw-mcp">
      <div className="raw-line">
        <b>
          <Sparkles size={14} />
          AI 调色
        </b>
        {mcp.connected && (
          <button onClick={() => mcp.disconnect()} aria-label="断开 MCP">
            <Unplug size={15} />
          </button>
        )}
      </div>
      {proposal ? (
        <>
          <strong>{proposal.title}</strong>
          <p>勾选要保留的调整，画面随选择更新。</p>
          {keys.map((k) => (
            <label key={k}>
              <input
                type="checkbox"
                checked={equals(proposal.selected[k], proposal.params[k])}
                onChange={(e) =>
                  show({
                    ...proposal,
                    selected: {
                      ...proposal.selected,
                      [k]: e.target.checked ? proposal.params[k] : params[k],
                    },
                  })
                }
              />
              {changeLabel(k, params, proposal.params)}
            </label>
          ))}
          <div className="raw-line">
            <button onClick={() => show()}>放弃</button>
            <button
              className="raw-primary"
              disabled={busy || !preview || equals(proposal.selected, params)}
              onClick={() => {
                accept(proposal.selected);
                show();
              }}
            >
              接受调色
            </button>
          </div>
        </>
      ) : !mcp.connected ? (
        <>
        <p>在本机 AI 客户端中用 poster-local 获取配对码（当前编辑器 v{APP_VERSION}，请核对本地包版本）。</p>
          <input
            aria-label="本机配对码"
            autoComplete="off"
            placeholder={`粘贴配对码（校对 v${APP_VERSION}）`}
            maxLength={96}
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
          <button
            disabled={!code.trim() || mcp.state === 'pairing'}
            onClick={() => {
              mcp.connect(code, mcp.preferPopup);
            }}
          >
            {mcp.preferPopup ? '独立窗口连接' : '连接本机'}
          </button>

        </>
      ) : (
        <>
          <small>
            MCP · 本机已连接{mcp.bridgeVersion ? `（v${mcp.bridgeVersion}）` : ''}
          </small>
          {!bridgeVersionStatus(mcp.bridgeVersion).ok && (
            <small role="status">{bridgeVersionStatus(mcp.bridgeVersion).hint}</small>
          )}
          <select
            aria-label="MCP 调色范围"
            value={scope}
            onChange={(e) => {
              setScope(e.target.value);
              allow(false);
              setStatus('');
            }}
          >
            <option value="single">仅当前照片</option>
            <option value="checked" disabled={!checked.length || checked.length > 50}>
              当前照片与勾选项 · {checked.length}
            </option>
            <option value="folder" disabled={!choices.length || choices.length > 50}>
              当前照片与同级筛选结果 · {choices.length}
            </option>
          </select>
          <p>
            {scope === 'single'
              ? '默认仅分享当前照片的参数。批量调色可勾选或按星级筛选，最多 50 张。'
              : '已授权读取所选照片的文件名、评级及调色参数。需逐张预览确认后才会保存。'}
          </p>
          <label>
            <input
              type="checkbox"
              checked={visual}
              onChange={(e) => {
                allow(e.target.checked);
                setStatus('');
              }}
            />
            附预览和直方图
          </label>
          <textarea
            maxLength={2000}
            placeholder="例如，保留肤色，压低高光"
            value={instruction}
            onChange={(e) => type(e.target.value)}
          />
          <button
            disabled={!instruction.trim() || busy || !photoId || !preview}
            onClick={() => {
              mcp.start(instruction);
              setStatus('等待本机 AI 读取。可对本机 AI 说「读取当前 RAW 任务并提案」。');
            }}
          >
            提交调色需求
          </button>
          <small>{mcp.waiting ? 'AI 正在等候指令' : status}</small>
        </>
      )}
      {mcp.notice && <p>{mcp.notice}</p>}
    </section>
  );
}
