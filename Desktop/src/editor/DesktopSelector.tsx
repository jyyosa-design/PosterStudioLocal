import { useState } from 'react';
import { useMcpSession, hosts } from './localSession';

export function DesktopSelector({ locked, onSwitch }: { locked: boolean; onSwitch: () => void }) {
  const { desktop, channel } = useMcpSession();
  const [choice, setChoice] = useState('');
  const [saveCodex, setSaveCodex] = useState(true);
  const [model, setModel] = useState('');
  if (!desktop || !channel) return null;
  const entry = desktop.catalog.find((e) => e.host === (choice || desktop.host)) ?? desktop.catalog[0];
  const selectedModel = entry?.host === choice && entry.models.includes(model) ? model : '';
  const disabled = locked || desktop.starting;
  return (
    <div className="m3-card m5-selector">
      <b>桌面连接器 · 独立会话</b>
      {desktop.canRefresh && (
        <button
          type="button"
          disabled={desktop.refreshing}
          onClick={() => channel.send(JSON.stringify({ refreshClients: '' }))}
        >
          {desktop.refreshing ? '正在检测…' : '刷新客户端'}
        </button>
      )}
      {entry ? (
        <>
          <label>
            客户端
            <select
              aria-label="客户端"
              disabled={disabled}
              value={entry.host}
              onChange={(e) => {
                setChoice(e.target.value);
                setModel('');
              }}
            >
              {desktop.catalog.map((e) => (
                <option key={e.host} value={e.host}>
                  {hosts[e.host]} · {e.version} ·{' '}
                  {e.loggedIn === true ? '已登录' : e.loggedIn === false ? '需登录' : '登录待确认'}
                </option>
              ))}
            </select>
          </label>
          <label>
            {entry.host === 'workbuddyDsh' ? '模型（当前服务为 WorkBuddy）' : '模型'}
            <select
              aria-label="模型"
              value={selectedModel}
              disabled={disabled || !entry.models.length}
              onChange={(e) => {
                setChoice(entry.host);
                setModel(e.target.value);
              }}
            >
              <option value="">客户端默认</option>
              {entry.models.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
          </label>
          {entry.host === 'codex' && desktop.canSaveCodex && (
            <label>
              <input type="checkbox" checked={saveCodex} disabled={disabled}
                onChange={e => setSaveCodex(e.target.checked)} />
              保存到 Codex 历史记录
            </label>
          )}
          <p>
            {locked
              ? '请先结束当前任务并处理待审稿。'
              : desktop.starting
                ? '正在建立项目会话…'
                : desktop.ready && desktop.host
                  ? '已连接 ' +
                    hosts[desktop.host] +
                    (desktop.model ? ' · ' + desktop.model : '') +
                    '。新建会话将清空本轮参考图与对话。'
                  : '编辑器独立会话，使用所选客户端的登录及额度。'}
          </p>
          <button
            disabled={disabled}
            onClick={() => {
              onSwitch();
              channel.send(JSON.stringify({ selectHost: { host: entry.host, model: selectedModel, saveCodex: entry.host === 'codex' && !!desktop.canSaveCodex && saveCodex } }));
            }}
          >
            {desktop.ready ? '切换并新开会话' : '连接助手'}
          </button>
        </>
      ) : (
        <p>未发现兼容客户端，请检查安装和版本后重启连接器。</p>
      )}
      {desktop.error && <p role="alert">{desktop.error}</p>}
    </div>
  );
}
