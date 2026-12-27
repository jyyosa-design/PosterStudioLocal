import { useEffect, useState } from 'react';
import { api, ApiError, isLocalWorkspace } from '../services/api';

export type ClientActivity = {
  name: string;
  ageSeconds: number;
  waiting: boolean;
  canPreview: boolean;
  canPropose: boolean;
};
export function clientLabel(name: string) {
  return /^(dsh|dsh-mcp-client)$/i.test(name) ? 'DSH' : /codex/i.test(name) ? 'Codex' : name;
}
export function useMcpPresence(enabled: boolean, open: boolean) {
  const [clients, setClients] = useState<ClientActivity[]>([]);
  const [state, setState] = useState<'idle' | 'ok' | 'disabled' | 'offline'>('idle');
  useEffect(() => {
    if (!enabled || isLocalWorkspace()) return;
    let live = true,
      timer = 0,
      running = false;
    async function poll() {
      if (running || !live || document.hidden) return;
      clearTimeout(timer);
      running = true;
      try {
        const status = await api<{ clients: ClientActivity[] }>('/selection-reviews/presence');
        if (!live) return;
        setState('ok');
        setClients(status.clients);
      } catch (e) {
        if (!live) return;
        setState(e instanceof ApiError && e.status === 404 ? 'disabled' : 'offline');
        setClients([]);
      } finally {
        running = false;
      }
      if (live) timer = window.setTimeout(poll, open ? 3000 : 12000);
    }
    void poll();
    document.addEventListener('visibilitychange', poll);
    return () => {
      live = false;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', poll);
    };
  }, [enabled, open]);
  const client = clients[0];
  const label = isLocalWorkspace()
    ? '本机项目'
    : state === 'disabled'
      ? 'MCP 未启用'
      : state === 'offline'
        ? '连接状态未知'
        : state === 'idle'
          ? '正在检查连接'
          : !client
            ? '暂无近期 MCP 活动'
            : clientLabel(client.name) +
              ' · ' +
              (client.waiting
                ? '正在等待指令'
                : client.ageSeconds < 60
                  ? '刚刚活跃'
                  : Math.floor(client.ageSeconds / 60) + ' 分钟前活跃');
  return { clients, client, state, label };
}
