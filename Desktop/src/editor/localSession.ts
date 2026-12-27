import { useSyncExternalStore } from 'react';
import { aiSetting, rememberAI } from '../services/account';
import { APP_VERSION, bridgeVersionStatus } from '../version';
import { type LocalChannel } from './localWindow';

// One transport per authenticated tab. The active document owns all review
// state, previews and pending requests, never the transport.
export type ProjectBinding = { project: string; key: string };
export const hosts = { codex: 'Codex', dsh: 'DSH',claude:'Claude Code',workbuddy:'WorkBuddy',codebuddy:'CodeBuddy',workbuddyDsh:'DSH',agy:'AGY',gemini:'Gemini CLI' } as const;
type ProjectSession = { recovering?: boolean; host: keyof typeof hosts; label: string; model?: string; binding?: ProjectBinding };
function parseProjectSession(value: unknown): ProjectSession | undefined {
  if (!value || typeof value !== 'object') return;
  const { host, binding, model, recovering } = value as ProjectSession;
  if (typeof host !== 'string' || !Object.hasOwn(hosts, host)) return;
  return { host, label: hosts[host], binding, recovering: recovering === true, model: typeof model === 'string' && /^[a-z0-9._/-]{1,100}$/i.test(model) ? model : undefined };
}
type Desktop = {canSaveCodex?:boolean;codexThread?:string;canRemember?:boolean;remember?:boolean;canRefresh?:boolean;refreshing?:boolean;catalog:{host:keyof typeof hosts;version:string;models:string[];loggedIn?:boolean}[];host?:keyof typeof hosts;ready:boolean;starting:boolean;model?:string;error?:string;binding?:ProjectBinding};
function parseDesktop(d:Desktop|undefined):Desktop|undefined{
 if(!d||!Array.isArray(d.catalog)||!d.catalog.every(e=>e&&Object.hasOwn(hosts,e.host)&&typeof e.version==='string'&&Array.isArray(e.models)&&e.models.every(m=>typeof m==='string'))||d.host&&!Object.hasOwn(hosts,d.host))return;
 return d;
}
export function desktopUpdate(ws:LocalChannel,msg:{desktop?:Desktop;error?:string}){
 if(ws!==transport||!connection.desktop||!msg.desktop)return;
 const desktop=parseDesktop(msg.desktop);
 if(!desktop)return;
 const binding=connection.projectSession?.binding;
 publish({...connection,chat:desktop.starting || desktop.host !== connection.desktop.host ? [] : connection.chat,desktop:{...desktop,error:typeof msg.error==='string'?msg.error:undefined},projectSession:parseProjectSession({...desktop,binding})});
}
export type ChatTurn = { reviewId: string; instruction: string; result: string };
function parseChat(value: unknown): ChatTurn[] {
  if (!Array.isArray(value)) return [];
  return value.slice(-100).filter(t => t && typeof t.reviewId === 'string' &&
    typeof t.instruction === 'string' && t.instruction.length <= 1500 &&
    typeof t.result === 'string' && t.result.length <= 16000);
}
export function recordChat(ws: LocalChannel, turn: ChatTurn) {
  if (ws !== transport || !connection.projectSession?.binding) return;
  const chat = connection.chat ?? [];
  if (!chat.some(t => t.reviewId === turn.reviewId))
    publish({ ...connection, chat: [...chat, turn].slice(-100) });
}
export function clearChat() {
  if (!connection.chat?.length) return;
  if (connection.desktop?.canSaveCodex) connection.channel?.send(JSON.stringify({ clearChat: true }));
  publish({ ...connection, chat: [] });
}
type Connection = {
  chat?: ChatTurn[];
  desktop?:Desktop;
  projectSession?: ProjectSession;
  state: 'off' | 'pairing' | 'connected';
  notice: string;
  bridgeVersion: string;
  client?: { name: string; version: string };
  taskReferences: boolean;
  boardContextV1?: boolean;
  programReadVersion?: 1;
  boardWorkspace?: string;
  persistent?: boolean;
  fillProviders?: { agy: boolean };
  channel?: LocalChannel;
};
type Handoff = { boardConsent?:string; owner: string; port: string; proof: string; resume: string; popup: boolean; until: number };
const handoffKey = 'poster:mcp:handoff';
const off: Connection = { state: 'off', notice: '', bridgeVersion: '', taskReferences: false };
let owner = '';
let connection = off;
let transport: LocalChannel | undefined;
let handoff: Omit<Handoff, 'until'> | undefined;
let timeout: number | undefined;
const listeners = new Set<() => void>();
function publish(next: Connection) {
  connection = next;
  listeners.forEach(fn => fn());
}
function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
export function useMcpSession() {
  return useSyncExternalStore(subscribe, () => connection);
}

export function rememberBinding(ws: LocalChannel, binding: ProjectBinding) {
  if (ws === transport && connection.projectSession && !connection.projectSession.binding)
    publish({...connection,projectSession:{...connection.projectSession,binding}});
}

export function hostAvailability(ws: LocalChannel, state?:string) {
  if(ws !== transport || !connection.projectSession || (state!=='recovering' && state!=='recovered'))return;
  publish({...connection,projectSession:{...connection.projectSession,recovering:state==='recovering'}});
}

function directChannel(port: string): LocalChannel {
  const socket = new WebSocket('ws://127.0.0.1:' + port + '/editor');
  const channel: LocalChannel = {
    send(data) {
      if (socket.readyState === WebSocket.OPEN) socket.send(data);
    },
    close: (suspend) => socket.close(suspend ? 4001 : 1000),
    onclose: null,
    onmessage: null,
  };
  socket.onmessage = (event) => channel.onmessage?.(event);
  socket.onclose = event => channel.onclose?.(event.code);
  return channel;
}

// No document is active in the library, settings, or a newly opened project.
export function standby(ws: LocalChannel) {
  ws.onmessage = e => {
    if (transport !== ws) return;
    let id;
    try { const msg = JSON.parse(e.data); id = msg?.id; hostAvailability(ws,msg?.dispatchReceipt?.state);desktopUpdate(ws,msg); }
    catch { return disconnectMcp('本机服务返回异常'); }
    if (id) ws.send(JSON.stringify({ id, result: { error: '本机已连接，请在目标画稿打开 AI 助手或进入 RAW 调色。' } }));
  };
}

function release(notice: string, suspend?: string) {
  const ws = transport;
  transport = undefined;
  handoff = undefined;
  window.clearTimeout(timeout);
  if (ws) {
    ws.onclose = ws.onmessage = null;
    ws.close(suspend);
  }
  publish({ ...off, notice });
}
export function disconnectMcp(reason = '') {
  try { sessionStorage.removeItem(handoffKey); } catch {}
  release(reason);
}
function open(port: string, proof: string, secret: string, popup: boolean, resume = false, boardConsent?:string, expectedProject?:string) {
  disconnectMcp();
  let ws: LocalChannel;
  try {
    popup = false;
    ws = directChannel(port);
  } catch {
    disconnectMcp('无法连接本机助手，请检查配对码和本机权限');
    return;
  }
  transport = ws;
  publish({ ...off, state: 'pairing' });
  let verified = false;
  timeout = window.setTimeout(() => {
    if (transport === ws) {
      disconnectMcp('连接超时，请检查本机服务和配对码。');
    }
  }, 6000);
  ws.onclose = code => {
    if (transport !== ws) return;
    // One retry for an unclean direct socket loss. Explicit disconnect never reaches this path.
    if (code === 1006 && !popup && connection.channel === ws && connection.projectSession && handoff && handoff.owner === owner) {
      const saved = handoff;
      release('连接中断，正在恢复项目绑定。本轮不会自动重发。');
      timeout = window.setTimeout(() => {
        if (!transport && owner === saved.owner) open(saved.port, saved.proof, saved.resume, false, true, saved.boardConsent);
      }, 350);
      return;
    }
    disconnectMcp(connection.channel === ws ? '本机连接已结束' :
      verified ? '连接失败，请检查配对码或重新获取' :
      '连接失败，请检查本机服务和配对码');
  };
  ws.onmessage = e => {
    if (transport !== ws) return;
    let msg;
    try {
      msg = JSON.parse(e.data);
    } catch {
      return disconnectMcp('本机服务返回异常');
    }
    if (!verified) {
      if (msg?.proof !== proof) return disconnectMcp('配对码不匹配');
      verified = true;
      ws.send(JSON.stringify({
        ...(resume ? { resume: secret } : { secret }),
        programReadVersion: boardConsent && msg.programReadVersion === 1 ? 1 : undefined,
      }));
      return;
    }
    if (msg?.paired !== true) return disconnectMcp('配对失败');
    const desktop=parseDesktop(msg.desktop);
    if(expectedProject && (!desktop?.remember || desktop.binding?.project!==expectedProject))
      return disconnectMcp('连接器返回的项目不匹配，请重新配对。');
    const projectSession = parseProjectSession(desktop??msg.projectSession);
    if (msg.projectSession && !projectSession) return disconnectMcp('未知项目宿主，请更新编辑器。');
    window.clearTimeout(timeout);
    rememberAI('popup', Number(popup));
    if (owner && typeof msg.resume === 'string' && /^[\w-]{16}$/.test(msg.resume))
      handoff = { boardConsent, owner, port, proof, resume: msg.resume, popup };
    standby(ws);
    const bridgeVersion = typeof msg.bridgeVersion === 'string' && /^\d+\.\d+\.\d+$/.test(msg.bridgeVersion) ? msg.bridgeVersion : '';
    const vStatus = bridgeVersionStatus(bridgeVersion);
    publish({
      state: 'connected', channel: ws, notice: vStatus.hint ?? '',
      desktop,projectSession,
      chat: resume && desktop?.binding ? parseChat(msg.chat) : [],
      bridgeVersion,
      client: typeof msg.client?.name === 'string' && typeof msg.client?.version === 'string'
        ? {name:msg.client.name.slice(0,72),version:msg.client.version.slice(0,72)} : undefined,
      boardContextV1:!!boardConsent && msg.boardContextV1 === true,
      boardWorkspace: boardConsent,
      programReadVersion: boardConsent && msg.programReadVersion === 1 ? 1 : undefined,
      persistent: !!handoff, taskReferences: msg.taskReferences === true, fillProviders: msg.fill,
    });
  };
}
export function connectMcp(code: string, popup = aiSetting('popup', 0) === 1, boardConsent?:string) {
  const trimmed = code.trim();
  const match = /(?:^|[\s(【[])(\d{4,5})-([\w-]{16})([\w-]{16})(?=$|[\s)\]】])/.exec(trimmed);
  if (!match || Number(match[1]) > 65535 || Number(match[1]) < 1024) {
    publish({ ...connection, notice: `请粘贴本机助手提供的完整配对码（当前编辑器要求 v${APP_VERSION}）` });
    return;
  }
  open(match[1], match[2], match[3], popup, false, boardConsent);
}

const projectPrefix='poster:mcp:project:';
function consumeProject(project:string){
  try{
    const key=projectPrefix+project;
    const value=localStorage.getItem(key);
    if(!value)return;
    localStorage.removeItem(key);
    const item=JSON.parse(value);
    if(item.owner===owner && item.project===project && item.until>Date.now() && item.until<=Date.now()+900000 &&
      /^\d{4,5}$/.test(item.port) && +item.port>=1024 && +item.port<=65535 &&
      /^[\w-]{16}$/.test(item.proof) && /^[\w-]{16}$/.test(item.resume))return item as Handoff;
  }catch{}
}
export function restoreProject(account:string,workspace:string|undefined,id:string) {
  // A local editor can have a workspace identity ('local') distinct from
  // the signed-in account. Verify both the project tuple and the actual owner.
  if(!owner||!account||!workspace||transport)return;
  const project=JSON.stringify([account,workspace,id]);
  const saved=consumeProject(project);
  if(saved && saved.boardConsent===workspace)open(saved.port,saved.proof,saved.resume,false,true,workspace,project);
}
function clearProjects(){
  try{
    for(const key of Object.keys(localStorage).filter(key=>key.startsWith(projectPrefix))){
      try{
        const item=JSON.parse(localStorage.getItem(key)||'null');
        if(!item||item.until<=Date.now()||item.owner!==owner)localStorage.removeItem(key);
      }catch{localStorage.removeItem(key)}
    }
  }catch{}
}
function resumeTab() {
  if (!owner || transport) return;
  try {
    const raw = sessionStorage.getItem(handoffKey);
    if (!raw) return;
    sessionStorage.removeItem(handoffKey);
    const saved: Handoff = JSON.parse(raw);
    if (saved.owner === owner && saved.until > Date.now() &&
        /^\d{4,5}$/.test(saved.port) && Number(saved.port) >= 1024 && Number(saved.port) <= 65535 &&
        /^[\w-]{16}$/.test(saved.proof) && /^[\w-]{16}$/.test(saved.resume))
      open(saved.port, saved.proof, saved.resume, saved.popup === true, true, typeof saved.boardConsent==='string'?saved.boardConsent:undefined);
  } catch { /* Storage may be disabled. Manual pairing still works. */ }
}
export function setMcpAccount(id: string) {
  if (!id || (owner && id !== owner)) disconnectMcp();
  owner = id;
  clearProjects();
  resumeTab();
}
window.addEventListener('pagehide', () => {
  // Only write on departure, so tabs opened during editing cannot inherit
  // credentials. The original pairing code is never stored.
  if (handoff) {
    try {
      const project=connection.projectSession?.binding?.project;
      if(!handoff.popup && project && connection.desktop?.remember && handoff.boardConsent){
        localStorage.setItem(projectPrefix+project,JSON.stringify({...handoff,project,until:Date.now()+900000}));
        return release('',handoff.resume);
      }
      sessionStorage.setItem(handoffKey, JSON.stringify({ ...handoff, until: Date.now() + 45_000 }));
      return release('', handoff.resume);
    } catch { /* close normally */ }
  }
  disconnectMcp();
});
window.addEventListener('pageshow', e => { if (e.persisted) resumeTab(); });
