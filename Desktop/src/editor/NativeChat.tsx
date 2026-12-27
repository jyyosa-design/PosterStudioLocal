import { connectMcp, useMcpSession } from './localSession';
import { useState, useRef, useEffect } from 'react';
type Row = { index: number; role: 'assistant' | 'user'; text: string };
export function NativeChat({ visible, workspace }: { visible: boolean; workspace?: string }) {
  const connection = useMcpSession();

  const socket = useRef<WebSocket | undefined>(undefined);
  const [code, setCode] = useState(''),
    [draft, setDraft] = useState(''),
    [linked, setLinked] = useState(false),
    [history, setHistory] = useState(false),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState('');
  const [models, setModels] = useState<{ id: string; efforts: string[] }[]>([]);
  const [model, setModel] = useState('');
  const [effort, setEffort] = useState('');
  const [client, setClient] = useState('');
  const [rows, setRows] = useState<Row[]>([]);
  useEffect(
    () => () => {
      const current = socket.current;
      socket.current = undefined;
      current?.close(1000);
    },
    [],
  );
  function connect(retry?: string) {
    const match = /^SYNC-(\d{4,5})-([\w-]{32})$/.exec(retry || code.trim());
    if (!match || Number(match[1]) > 65535 || Number(match[1]) < 1024)
      return setMessage('请粘贴托盘提供的同步码。');
    try {
      let resume = '';
      const ws = new WebSocket('ws://127.0.0.1:' + match[1] + '/sync');
      socket.current?.close(1000);
      socket.current = ws;
      setCode('');
      setMessage('正在连接…');
      ws.onopen = () => ws.send(JSON.stringify({ secret: match[2] }));
      ws.onclose = () => {
        if (socket.current !== ws) return;
        socket.current = undefined;
        if (resume) {
          connect('SYNC-' + match[1] + '-' + resume);
          return;
        }
        setRows([]);
        setLinked(false);
        setHistory(false);
        setBusy(false);
        setDraft('');
        setMessage('同步已结束。请在托盘中重新选择对话。');
      };
      ws.onmessage = (e) => {
        if (socket.current !== ws) return;
        try {
          const m = JSON.parse(e.data);
          if (m.linked) {
            resume = m.resume;

            setClient(m.host === 'dsh' ? 'DSH' : m.host === 'codex' ? 'Codex' : '');
            setModels(
              Array.isArray(m.models)
                ? m.models.filter(
                    (v: any) =>
                      typeof v?.id === 'string' &&
                      Array.isArray(v.efforts) &&
                      v.efforts.every((x: unknown) => typeof x === 'string'),
                  )
                : [],
            );
            setModel('');
            setEffort('');
            setLinked(true);
            setMessage('');
          }
          if (Array.isArray(m.rows)) {
            setRows(
              m.rows.filter((r: Row) => r && typeof r.text === 'string' && Number.isSafeInteger(r.index)),
            );
            setHistory(!!m.history);
          }
          if (m.sent) {
            setModels([]);
            setModel('');
            setEffort('');
            setDraft('');
            setMessage('已交给原生客户端');
          }
          if (typeof m.busy === 'boolean') setBusy(m.busy);
          if (typeof m.error === 'string') setMessage(m.error);
        } catch {
          ws.close();
        }
      };
    } catch {
      setMessage('无法访问本机连接器。');
    }
  }
  function send(data: object) {
    if (socket.current?.readyState !== 1) return;
    setMessage('');
    socket.current.send(JSON.stringify(data));
  }
  const latest = rows.filter((r) => r.role === 'assistant').at(-1);
  const proposed = latest?.text.match(/(?:^|[\s(【`])(\d{4,5}-[\w-]{32})(?=$|[\s)】`])/)?.[1];
  if (!visible && !linked) return null;
  return (
    <div className="m3-card m5-native">
      <b>原生聊天 · {linked ? client + ' 同步中' : '实验功能'}</b>
      {!linked ? (
        <>
          <p>
            在托盘选择 Codex 或 DSH 对话。新聊天将在首次发送时创建。操作画布还需在同一对话中获取 MCP
            配对码并连接。
          </p>
          <input
            aria-label="原生聊天同步码"
            value={code}
            type="password"
            autoComplete="off"
            placeholder="粘贴 SYNC 同步码"
            onChange={(e) => setCode(e.target.value)}
          />
          <button disabled={!code.trim()} onClick={() => connect()}>
            连接聊天
          </button>
        </>
      ) : (
        <>
          <p>仅同步文字，最近 100 条。这里的消息会发到原生聊天，使用该对话的权限。</p>
          {connection.state === 'connected' && (
            <p>{'画布通道已连接。原生客户端可能共用 MCP，发送前请核对目标聊天。'}</p>
          )}
          {workspace && !history && proposed && connection.state === 'off' && (
            <button
              type="button"
              onClick={() => {
                if (
                  window.confirm(
                    '确认此配对码由你在当前聊天中请求？连接会向相应本机助手共享当前画板及图层。',
                  )
                ) {
                  connectMcp(proposed, false, workspace);
                }
              }}
            >
              使用本聊天的配对码连接画布
            </button>
          )}
          {!history && <button onClick={() => send({ history: true })}>加载更早消息</button>}
          <div className="m5-history">
            {rows.map((r) => (
              <p key={r.index}>
                <b>{r.role === 'user' ? '你' : '助手'}　</b>
                {r.text}
              </p>
            ))}
          </div>
          {!!models.length && (
            <div>
              <label>
                新聊天模型
                <select
                  disabled={busy}
                  value={model}
                  onChange={(e) => {
                    setModel(e.target.value);
                    setEffort('');
                  }}
                >
                  <option value="">跟随 DSH 默认设置</option>
                  {models.map((m) => (
                    <option value={m.id} key={m.id}>
                      {m.id}
                    </option>
                  ))}
                </select>
              </label>
              {!!models.find((m) => m.id === model)?.efforts.length && (
                <label>
                  思考档位
                  <select disabled={busy} value={effort} onChange={(e) => setEffort(e.target.value)}>
                    <option value="">跟随客户端</option>
                    {models
                      .find((m) => m.id === model)
                      ?.efforts.map((v) => (
                        <option key={v}>{v}</option>
                      ))}
                  </select>
                </label>
              )}
            </div>
          )}
          <textarea
            aria-label="原生聊天消息"
            value={draft}
            disabled={busy}
            maxLength={6000}
            placeholder="在原生对话中继续…"
            onChange={(e) => setDraft(e.target.value)}
          />
          <button disabled={busy || !draft.trim()} onClick={() => send({ text: draft, model, effort })}>
            {busy ? '等待本机确认…' : '发送到原生聊天'}
          </button>
          <button
            onClick={() => {
              const ws = socket.current;
              if (ws) {
                ws.onclose = null;
                ws.close(1000);
                socket.current = undefined;
              }
              setRows([]);
              setHistory(false);
              setDraft('');
              setBusy(false);
              setLinked(false);
              setMessage('');
            }}
          >
            断开同步
          </button>
        </>
      )}
      {message && <p role="status">{message}</p>}
    </div>
  );
}
