import { useEffect, useRef, useState } from 'react';
import { connectMcp, useMcpSession } from './localSession';

export function QuickConnect({ workspace }: { workspace: string }) {
  const { state } = useMcpSession();
  const socket = useRef<WebSocket | null>(null);
  const [notice, setNotice] = useState('');
  const [pending, setPending] = useState(false);
  useEffect(() => {
    setPending(false);
    setNotice('');
    return () => {
      const ws = socket.current;
      socket.current = null;
      ws?.close();
    };
  }, [workspace, state]);
  const storageKey = 'poster:connector:trust:v2';
  function request(legacy = false) {
    if (socket.current || state !== 'off') return;
    let saved = '';
    try {
      saved = localStorage.getItem(storageKey) || '';
    } catch {}
    const resume = /^[a-f0-9]{64}$/.test(saved);
    const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    const key = resume ? saved : hex(crypto.getRandomValues(new Uint8Array(32)));
    const mode = resume ? 'resume' : 'new';
    const nonce = String(100000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 900000));
    setPending(true);
    setNotice('正在连接…');
    function open() {
      let ws: WebSocket;
      try {
        ws = new WebSocket('ws://127.0.0.1:41753/poster/connect', legacy ? [] : ['poster-v2']);
      } catch {
        setPending(false);
        setNotice('请允许本地网络访问。');
        return;
      }
      socket.current = ws;
      let challenge = '',
        opened = false,
        received = false;
      const timeout = window.setTimeout(() => ws.close(), 58000);
      const sign = async (label: string) => {
        const enc = new TextEncoder();
        const h = await crypto.subtle.importKey(
          'raw',
          enc.encode(key),
          { name: 'HMAC', hash: 'SHA-256' },
          false,
          ['sign'],
        );
        return hex(
          new Uint8Array(
            await crypto.subtle.sign(
              'HMAC',
              h,
              enc.encode([location.origin, challenge, mode, label].join('|')),
            ),
          ),
        );
      };
      ws.onopen = () => {
        if (socket.current !== ws) return;
        opened = true;
        if (legacy) {
          setNotice('旧版连接器，请核对数字 ' + nonce);
          ws.send(nonce);
        } else
          window.setTimeout(() => {
            if (!challenge && socket.current === ws) ws.close();
          }, 2200);
      };
      ws.onclose = () => {
        clearTimeout(timeout);
        if (socket.current !== ws || received) return;
        socket.current = null;
        setPending(false);
        if (opened && !challenge && !legacy) {
          request(true);
          return;
        }
        if (challenge && resume) {
          try {
            if (localStorage.getItem(storageKey) === key) localStorage.removeItem(storageKey);
          } catch {}
          setNotice('连接已失效，请重新连接。');
        } else setNotice(opened ? '未获授权或已超时。' : '请启动连接器，并允许应用访问本地网络。也可使用配对码。');
      };
      ws.onmessage = async ({ data }) => {
        if (socket.current !== ws || received || typeof data !== 'string') return;
        try {
          if (!legacy && !challenge) {
            if (!/^[a-f0-9]{64}$/.test(data)) return ws.close();
            challenge = data;
            if (!resume) {
              setNotice('请在桌面允许连接。');
            }
            const proof = await sign('web');
            if (socket.current === ws && ws.readyState === 1) ws.send(mode + '.' + proof);
            return;
          }
          received = true;
          const [code, proof] = data.split('.');
          if (!/^\d{4,5}-[\w-]{32}$/.test(code)) throw Error();
          if (legacy) {
            if (!window.confirm('旧版连接器：已在桌面核对 ' + nonce + ' 并允许连接？')) throw Error();
          } else {
            if (proof !== (await sign(code))) throw Error();
            const next = resume ? key : await sign('remember');
            if (socket.current !== ws) return;
            try {
              localStorage.setItem(storageKey, next);
            } catch {}
          }
          if (socket.current !== ws) return;
          socket.current = null;
          ws.close();
          setPending(false);
          setNotice('');
          connectMcp(code, false, workspace);
        } catch {
          if (socket.current !== ws) return;
          socket.current = null;
          ws.close();
          setPending(false);
          setNotice('连接未验证，请重试。');
        }
      };
    }
    open();
  }
  return (
    <>
      <button
        className="primary"
        type="button"
        disabled={pending || state !== 'off'}
        onClick={() => request()}
      >
        {pending ? '正在连接…' : '连接桌面助手'}
      </button>
      {notice && <p role="status">{notice}</p>}

    </>
  );
}
