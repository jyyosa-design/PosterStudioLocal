import { useLayoutEffect, useRef, useState } from 'react';
import { recordChat, hostAvailability, rememberBinding, useMcpSession, type ProjectBinding } from './localSession';
import type { LocalChannel } from './localWindow';

const messages = {
  interrupted: '{host} 意外中断，本轮不会重发。请恢复后重新发送。',
  sending: '正在向 {host} 项目会话发送…',
  accepted: '{host} 正在处理任务。',
  read: '{host} 已读取，正在处理。',
  finished: '本轮已结束。',
  busy: '项目会话忙碌，本轮未派发。请稍后重新发送。',
  failed: '{host} 执行失败，请检查本机登录和连接后重新发送。',
  expired: '任务已失效，未重复派发。',
  wrongProject: '该会话已绑定其他项目，请断开并为此项目新建会话。',
  cancelling: '正在中断 {host} 任务…',
  cancelled: '本轮已取消。',
  timeout: '派发或执行超时，已请求中断。不会自动重试。',
};
type Phase = keyof typeof messages;
type Receipt = { note?: string; binding?: ProjectBinding; state: Phase | 'bound' | 'recovering' | 'recovered'; reviewId?: string };
export function useProjectDispatch(project?: string) {
  const { channel, projectSession, desktop } = useMcpSession();
  const [phase, setPhase] = useState<Phase>();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const running = useRef<string | undefined>(undefined);
  const prompt = useRef('');
  const deferred = useRef<string | undefined>(undefined);
  function release(ws: LocalChannel, id: string) {
    // Legacy connectors treat releaseCreation as cancellation. Wait for the final receipt.
    if (id === running.current) deferred.current = id;
    else ws.send(JSON.stringify({releaseCreation:id, keepTurn:true}));
  }
  function cancel() {
    if (!channel || !bound || !running.current) return;
    channel.send(JSON.stringify({dispatch:{action:'cancel',project,key:binding.key,reviewId:running.current}}));
    setPhase('cancelling');
  }
  const binding = projectSession?.binding;
  const bound = !!binding && binding.project === project;
  const enabled = !!projectSession;
  const host = projectSession?.label ?? '本机助手';
  const recovering = !!projectSession?.recovering;
  const unavailable = !!desktop && !desktop.ready || enabled && (!bound || busy || recovering);
  useLayoutEffect(() => {
    running.current = undefined;
    deferred.current = undefined;
    setNote('');
    setPhase(undefined);
    setBusy(false);
  }, [channel,desktop?.host]);
  const [bindFailed, setBindFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  useLayoutEffect(() => {
    setBindFailed(false);
    if (!enabled || !channel || !project || binding || recovering || (desktop && !desktop.ready)) return;
    // Binding is idempotent and never starts a model turn.
    try {
      channel.send(JSON.stringify({ dispatch: { action: 'bind', project } }));
    } catch {
      setBindFailed(true);
      return;
    }
    const timer = window.setTimeout(() => setBindFailed(true), 8000);
    return () => window.clearTimeout(timer);
  }, [enabled, channel, project, binding, recovering, desktop?.ready, desktop?.host, retry]);
  function receive(ws: LocalChannel, msg: Receipt, current?: string) {
    hostAvailability(ws,msg.state);
    if (msg.state==='recovered') return;
    if (msg.state==='recovering') {
      if(running.current) setPhase('interrupted');
      running.current=undefined;
      setBusy(false);
      return;
    }
    if (msg.binding) rememberBinding(ws, msg.binding);
    if (msg.state === 'bound' || !msg.reviewId || msg.reviewId !== running.current) return;
    if (!['sending', 'accepted', 'read', 'cancelling'].includes(msg.state)) {
      running.current = undefined;
      setBusy(false);
    }
    if (deferred.current === msg.reviewId && !running.current) {
      deferred.current = undefined;
      release(ws,msg.reviewId);
    }
    if ((msg.reviewId === current || msg.state === 'finished') && Object.hasOwn(messages, msg.state)) {
      if (msg.state === 'finished') {
        const result = typeof msg.note === 'string' ? msg.note.slice(0, 16000) : '';
        setNote(result);
        recordChat(ws, { reviewId: msg.reviewId, instruction: prompt.current, result });
      }
      setPhase(msg.state);
    }
  }
  function check() {
    if (recovering) throw Error(host + ' 正在恢复，请稍后重新发送。');
    if (unavailable || running.current)
      throw Error(!bound ? '项目连接尚未就绪。' : host + ' 仍在处理上一轮，请稍后再试。');
  }
  function start(reviewId: string, instruction: string) {
    if (!enabled) return;
    check();
    prompt.current = instruction;
    running.current = reviewId;
    setBusy(true);
    setNote('');
    setPhase('sending');
    channel!.send(JSON.stringify({ dispatch: { action: 'start', project, key: binding!.key, reviewId, instruction } }));
  }
  return {
    host,
    recovering,
    model: projectSession?.model,
    enabled,
    bound,
    busy,
    unavailable,
    check,
    start,
    receive,
    phase,
    mismatch: enabled && (!project || (!!binding && !bound)),
    bindFailed,
    retryBind: () => setRetry(n => n + 1),
    cancel,release,
    reset: () => { if(!running.current) setPhase(undefined); },
    label: recovering ? host + ' 意外中断，正在恢复连接。旧任务不会重发。' : phase==='interrupted' ? host + ' 已恢复，本轮已中断。请返回编辑后重新发送。' :
      phase === 'finished' && note
        ? note
        : phase
          ? messages[phase].replace('{host}', host)
          : undefined,
    ended: !!phase && !busy,
  };
}
