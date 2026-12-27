import { CanvasPolicy, needsReview, type EditGrant } from './canvasPolicy';
import { creationBlocked, checkCreationRound } from '../creation/access';
import { useProjectDispatch } from './useProjectDispatch';
import { boardProposal, boardScope, boardTree, boardText, contextFor, draftScope, evaluateBoard, narrowScope, writable, type BoardSession } from './boardReview';
import {VisionProbe} from '../creation/visionProbe';
import {Generation} from '../creation/generation';
import {checkMatteAccess, readMatte} from '../creation/maskEdit';
import {renderSnapshot, type RenderFile} from '../creation/render';
import { CreationAssets, editableImages, transferChunk } from '../creation/assets';
import { backgroundValueHint, prepareDraft, rememberTrial, type Choice, type RoundDrafts } from '../creation/drafts';
import { offeredFile, maxOffer } from './offeredFile';
import { isLocalWorkspace } from '../services/api';
import { directory } from '../services/directory';
import { listIndexedAssets } from '../services/localAssetLibrary';
import { listWorkspaceAndIndexedAssets } from '../services/localWorkspace';
import { pathTo } from '../stores/layerTree';
import { APP_VERSION } from '../version';
import type { CreativeContext } from './CreativeContext';
import { checkLayout } from './previewChanges';
import { MAX_OPERATIONS_PER_BATCH, SUPPORTED_FONT_FAMILIES } from '@poster/design-schema';
import type {Photo} from '../raw/catalog';
import type {RenderResult} from '../raw/engine';
import { aiSetting } from '../services/account';
import { eligibility } from '../repaint/pixels';
import { checkTask, type Task } from './program/runtime';
import { programSchema, updateProgram, rawParamsSchema, type RawParams } from '@poster/design-schema';
import { inspectPixels, inspectSchema } from './inspectPixels';
import type { LocalChannel } from './localWindow';
import { useMcpSession, connectMcp, disconnectMcp, desktopUpdate, standby } from './localSession';
import { useLayoutEffect, useRef, useState } from 'react';
import {
  applyProposal,
  allowedReviewOperations,
  proposalInputSchema, prepareReviewProposal, reviewCapabilities,
  walkElements,
  type DesignDocument,
  type Proposal,
  type ReviewMode,
} from '@poster/design-schema';
import { exportPoster } from '../canvas/PosterCanvas';
import { useEditor } from '../stores/editorStore';
import { message } from '../services/api';

export type FillDraft = { id: string; prompt?: string; box?: number[] };
export type FillJob = { provider: 'agy'; prompt: string; mask: string; base: string; confirmed: boolean };
type FillReply = { image?: string; error?: string; mime?: string };
type Inputs = {
  boardMode?:boolean;
  saveBoard?: () => Promise<boolean>;
  onFinish?: () => void;
  pendingSave?: () => Promise<boolean>;
  saveFailed?:boolean;
  programGrant?: { target: string; reviewId?: string };
  focusIds?:string[];
  limitIds?:string[];
  revision?:number;
  onScope:(session?:BoardSession)=>void;
  allowDraftTools?:boolean;
  originalId?:string;
  intent?:string;
  onAccess?:()=>void;
  onAsset: (file:File)=>void;
  onCutout: (layer:import('@poster/design-schema').DesignElement)=>void;
  onFill: (draft: FillDraft) => void;
  base: DesignDocument;
  ids: string[];
  whole: boolean;
  visual: boolean;
  allowLayerAnalysis: boolean;
  mode: ReviewMode;
  invalid: string;
  projectId: string;
  dispatchProject?:string;
  version: number;
  blocked: boolean;
  onTask: (task: Task) => void;
  onRead: () => void;
  onChoices: (proposals: Choice[]) => void;
};
export type RawInput = {
  raw: true;
  group?:{scope:string;photos:Photo[];inspect:(p:Photo)=>Promise<RenderResult>;submit:(title:string,rows:Photo[])=>void};
  clipping?: { shadowPercent: number; highlightPercent: number };
  subjectBox?: RawParams['crop'];
  base: RawParams;
  photoId: string;
  visual: boolean;
  blocked: boolean;
  histogram?: number[][];
  preview?: Blob | ImageData;
  submit: (title: string, params: RawParams) => void;
};
type Access = {deadline?:number; callId:string; kind:'original'|'tool'|'generate'|'direct'; elementId?:string; label:string};
type Round = RoundDrafts & {
  interrupted?:boolean;
  finalKey?:string;
  readEpoch?:number;
  pendingAccess?:Access;
  resolveAccess?:(result?:boolean)=>void;
  toolConsent?:boolean;
  refused?:Set<string>;
  probe:VisionProbe;
  revoked:Set<string>;
  workspaceOpened?:boolean;
  render?:RenderFile;
  continuation?:{fromKey:string; title:string; layers:{id:string;name:string;type:string;text?:string}[]};
  generation:Generation;
  id: string;
  version: number;
  instruction: string;
  history: unknown;
  attachments?: CreativeContext;
  read: boolean;
};
type Call = { id: string; name: string; args: Record<string, unknown> };
type Result = Record<string, unknown>;
type Waiting = { id: string; finish: (result?: Result) => void };
function supportsLayerTools(version:string){
  const [major,minor]=version.split('.').map(Number);
  return major>2||major===2&&minor>=5;
}
function connectionSupportsExport(version:string){
  const [major,minor]=version.split('.').map(Number);
  return major>2||major===2&&minor>=1;
}
function previewScale(d: DesignDocument) {
  const { width, height } = d.canvas;
  const major = Math.max(width, height),
    minor = Math.max(1, Math.min(width, height));
  const maxLong = major / minor >= 2.5 ? Math.min(4096, Math.round(Math.sqrt(2_400_000 * (major / minor)))) : 1280;
  return Math.min(1, maxLong / major);
}
function readableRegionsFor(width: number, height: number) {
  const major = Math.max(width, height);
  if (major <= 2560) return undefined;
  const vertical = height >= width;
  const count = Math.min(12, Math.max(2, Math.ceil(major / 1600)));
  const step = 1 / count;
  return Array.from({ length: count }, (_, i) => {
    const start = +(i * step).toFixed(6);
    const size = +(i === count - 1 ? 1 - start : step).toFixed(6);
    return vertical ? { x: 0, y: start, width: 1, height: size } : { x: start, y: 0, width: size, height: 1 };
  });
}
function boardViewport(d:DesignDocument){
  const {width:sourceWidth,height:sourceHeight}=d.canvas;
  const scale=previewScale(d);
  const width=Math.max(1,Math.round(sourceWidth*scale)),height=Math.max(1,Math.round(sourceHeight*scale));
  const readableRegions=readableRegionsFor(sourceWidth,sourceHeight);
  return {space:'board',sourceWidth,sourceHeight,width,height,scaleX:width/sourceWidth,scaleY:height/sourceHeight,view:'composite',
    region:{x:0,y:0,width:1,height:1},...(readableRegions?{readableRegions}:{})};
}
async function thumbnail(d: DesignDocument) {
  const blob = await exportPoster(
    d,
    d.canvas.background==='transparent'?'png':'jpeg',
    previewScale(d),
    false,
    0.83,
  );
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = () => reject(Error('本机预览生成失败'));
    reader.readAsDataURL(blob);
  });
}

async function propose({ base, ids, mode, whole, version }: Inputs, r: Round, args: Record<string, unknown>, trial: boolean) {
  checkCreationRound(r, args, version);
  const parsed = proposalInputSchema.safeParse(args);
  if (!parsed.success) {
    const rawOps = Array.isArray(args.operations)
      ? args.operations
      : typeof args.operationsJson === 'string'
        ? (() => { try { const v = JSON.parse(args.operationsJson); return Array.isArray(v) ? v : undefined; } catch { return undefined; } })()
        : undefined;
    const problems=parsed.error.issues.slice(0,4).map(issue=>{
      const [key,index,...rest]=issue.path;
      const op=key==='operations' && typeof index==='number' && rawOps ? rawOps[index] : undefined;
      if (op?.type==='set_background' && 'color' in op) return '第 '+(Number(index)+1)+' 项 '+backgroundValueHint;
      const field=rest.join('.');
      const opTag=op && typeof op==='object'
        ? ` (operations[${index}]: ${[op.type, op.id && 'id='+op.id, op.assetId && 'assetId='+op.assetId].filter(Boolean).join(', ')})`
        : '';
      const label=key==='operations' && typeof index==='number' ? `第 ${index+1} 项${opTag} ${field}`.trim() : issue.path.join('.');
      const hint=field.includes('imageEffects.') && /brightness|contrast|saturation|shadows|highlights|temperature/.test(field)
        ? '范围 -1 到 1，例如 -6% 请传 -0.06'
        : field.endsWith('gamma') ? '色阶必须填写 gamma，例如 1'
        : field.endsWith('fontFamily') ? '请使用当前选区返回的 fontFamilies 中的字体'
        : issue.code==='unrecognized_keys' && issue.keys.includes('style') ? '创建时请把样式字段放在顶层，或给新层 id 后再用 set_style'
        : issue.message;
      return label+' '+hint;
    });
    throw Error([...new Set(problems)].join('；'));
  }
  const input = parsed.data;
  const key = input.idempotencyKey;
  // Restrict replacement to material already loaded in this document or workspace. Never resolve arbitrary URLs.
  const assets: NonNullable<Proposal['assets']> = Object.create(null);
  Object.assign(assets, r.assets.dimensions());
  if (isLocalWorkspace()) {
    const workspaceAssets = await listWorkspaceAndIndexedAssets().catch(() => []);
    for (const item of workspaceAssets) {
      if (item.width > 0 && item.height > 0) assets[item.id] ??= { width: item.width, height: item.height };
    }
  }
  const allowAllBoardImages = r.board ? r.board.scope.wholeBoard : whole;
  const candidateRoots = allowAllBoardImages
    ? base.elements
    : walkElements(base.elements).filter((e) => ids.includes(e.id));
  for (const e of walkElements(candidateRoots)) {
    if (
      e.type === 'image' &&
      e.assetId &&
      e.src === '/api/assets/' + e.assetId + '/file' &&
      pathTo(base.elements, e.id).every((p) => p.visible && p.opacity > 0 && !p.locked && p.editable)
    ) {
      const w = e.intrinsicWidth ?? Math.round(e.width);
      const h = e.intrinsicHeight ?? Math.round(e.height);
      if (w > 0 && h > 0) assets[e.assetId] ??= { width: w, height: h };
    }
  }
  const p = prepareReviewProposal(input, assets);
  const result = r.board ? boardProposal(base,r.board.scope,p) : applyProposal(base, { ids, mode, wholeBoard: whole }, p);
  if (r.board) {
    const existing=r.trials.get(key)??r.proposals.get(key);
    if(existing&&(existing.creation || JSON.stringify({...existing,assets:undefined})!==JSON.stringify({...p,assets:undefined})))
      throw Error('幂等键已用于其他内容，请更换键');
  }
  if (trial) {
    const trialKey=r.board?key:crypto.randomUUID();
    if(!r.trials.has(trialKey))rememberTrial(r,trialKey,p);
    return {...result,trialKey};
  }
  const previous = r.proposals.get(key);
  if (previous && (previous.creation || JSON.stringify({...previous,assets:undefined}) !== JSON.stringify({...p,assets:undefined}))) throw Error('幂等键已被使用');
  if (!previous && r.proposals.size >= reviewCapabilities.maxProposals) throw Error('每轮最多 4 个方案');
  if(!previous)r.proposals.set(key,p);
  return {...result,trialKey:undefined};
}

export function useLocalMcp(input: Inputs | RawInput) {
  const { state, notice, persistent, channel, desktop, bridgeVersion, client, taskReferences, fillProviders } = useMcpSession();
  const dispatch=useProjectDispatch('raw' in input?undefined:input.dispatchProject);
  const policy=useRef(new CanvasPolicy()).current;
  const [,refreshPolicy]=useState(0);
  function choose(grant:EditGrant){
    policy.choose(grant,round.current?.id);
    refreshPolicy(n=>n+1);
  }
  const committing=useRef(false);
  const ownEdit=useRef<{base:DesignDocument;revision:number;project?:string} | undefined>(undefined);
  function ownsChange(){
    const stamp=ownEdit.current,ctx=current.current;
    return !!stamp && !('raw' in ctx) && ctx.dispatchProject===stamp.project &&
      ctx.base===stamp.base && ctx.revision===stamp.revision && !!round.current;
  }
  const project='raw' in input?undefined:input.dispatchProject;
  useLayoutEffect(()=>{
    policy.choose('review');
    policy.checkpoint=undefined;
    refreshPolicy(n=>n+1);
  },[channel,project,dispatch.host,desktop?.host,desktop?.starting]);
  useLayoutEffect(()=>{
    if(policy.grant!=='task')return;
    const expires=window.setInterval(()=>{
      if(policy.expired())choose('review');
    },1000);
    return ()=>clearInterval(expires);
  },[policy.grant]);
  const [access,setAccess]=useState<Access>();
  const [accessExpired,setAccessExpired]=useState(false);
  function expireAccess(r:Round, request:Access) {
    if (r.pendingAccess!==request) return;
    (r.refused??=new Set()).add(request.kind);
    r.pendingAccess=undefined;
    r.resolveAccess?.();
    if(round.current===r){setAccess(undefined);setAccessExpired(true);}
  }
  const [received,setReceived]=useState<string[]>([]);
  function answerAccess(approve:boolean,forProject=false){
    const r=round.current, ctx=current.current;
    if(!r?.board || !access || access!==r.pendingAccess || 'raw' in ctx || ctx.blocked || !socket.current)throw Error('请求已失效或暂不可用，请重新读取任务。');
    checkBoard(r,ctx);
    // A suspended tab can deliver a click before its overdue timer runs.
    if(access.deadline!==undefined && Date.now()>=access.deadline){
      expireAccess(r,access);
      throw Error('授权请求已过期，本次未授权。');
    }
    const {kind,elementId}=access;
    if(!approve)(r.refused??=new Set()).add(kind);
    else if(kind==='direct')choose(forProject?'project':'task');
    else if(kind==='original'){
      if(!elementId||!editableImages(ctx.base).some(e=>e.id===elementId))throw Error('原片已失效');
      r.originalId=elementId;
      r.board={...r.board,scope:{...r.board.scope,originalId:elementId}};
      ctx.onScope(r.board);
    }else if(kind==='generate')grantGeneration(true);
    else r.toolConsent=true;
    r.pendingAccess=undefined;setAccess(undefined);
    r.resolveAccess?.(approve);
  }
  const preferPopup = false;
  const [waiting, setWaiting] = useState(false);
  const socket = useRef<LocalChannel | null>(null);
  const pendingFill = useRef<{ id: string; finish: (reply: FillReply) => void } | undefined>(undefined);
  function sendFill(job: FillJob|{provider:'agy';kind:'text';confirmed:true;prompt:string}, signal: AbortSignal) {
    return new Promise<FillReply>((resolve, reject) => {
      const ws = socket.current;
      if (!ws || !fillProviders?.[job.provider] || pendingFill.current || signal.aborted)
        throw Error('请检查本机连接和生成通道');
      const id = crypto.randomUUID();
      const data = JSON.stringify({ fill: { ...job, id } });
      if (data.length > 15_000_000) throw Error('图片过大，请缩小选区');
      function cancel() {
        finish({ error: '已取消或超时' });
        if (ws === socket.current) ws?.send(JSON.stringify({ fill: { id, cancel: true } }));
      }
      function finish(reply: FillReply) {
        clearTimeout(timer);
        signal.removeEventListener('abort', cancel);
        pendingFill.current = undefined;
        if (reply.error) reject(Error(reply.error));
        else resolve(reply);
      }
      const timer = setTimeout(cancel, 310000);
      signal.addEventListener('abort', cancel, { once: true });
      pendingFill.current = { id, finish };
      try {
        ws.send(data);
      } catch {
        finish({ error: '本机连接发送失败' });
      }
    });
  }
  const [jobStatus,setJobStatus]=useState<ReturnType<Generation['status']>>();
  const [probe,setProbe]=useState<VisionProbe['state']>('untested');
  const generationGrant=useRef(false);
  const [granted,setGranted]=useState(false);
  function grantGeneration(value:boolean){
    generationGrant.current=value;
    setGranted(value);
  }
  const current = useRef(input);
  const cancelled=useRef(new Set<string>());
  const rawRevision = useRef(0);
  const round = useRef<Round | undefined>(undefined);
  const projectAssets = useRef<{ key: string; workspace: unknown; pool: CreationAssets } | undefined>(undefined);
  function acquireAssetPool(ctx: Inputs | RawInput) {
    const key = 'raw' in ctx ? 'raw:' + ctx.photoId : 'design:' + ctx.projectId;
    const saved = projectAssets.current;
    if (saved && saved.key === key && saved.workspace === directory && !saved.pool.signal.aborted) {
      saved.pool.resetRoundTransfer();
      return saved.pool;
    }
    saved?.pool.release();
    const pool = new CreationAssets();
    projectAssets.current = { key, workspace: directory, pool };
    return pool;
  }
  function releaseProjectAssets() {
    projectAssets.current?.pool.release();
    projectAssets.current = undefined;
  }
  const image = useRef<Promise<string> | undefined>(undefined);
  const waiter = useRef<Waiting | undefined>(undefined);
  const selection =
    'raw' in input
      ? JSON.stringify([input.photoId,input.group?.scope,input.group?.photos.map(p=>[p.id,p.stars,p.label])])
      : JSON.stringify([input.boardMode?input.limitIds:input.ids, input.mode, input.whole, input.allowLayerAnalysis,
          input.originalId,input.intent,input.projectId,input.allowDraftTools,input.boardMode,
          input.dispatchProject]);
  useLayoutEffect(() => {
    current.current = input;
  });
  useLayoutEffect(() => {
    image.current = undefined;
    if(committing.current && ownsChange())return;
    clear();
    if ('raw' in input) rawRevision.current++;
  }, [input.base, 'raw' in input || !input.boardMode ? undefined : input.revision,
      'raw' in input || !input.boardMode ? undefined : input.version]);
  useLayoutEffect(()=>{clear();},[selection,input.visual]);
  function clear(){
    dispatch.reset();
    round.current?.resolveAccess?.();
    setAccess(undefined);setAccessExpired(false);setReceived([]);
    grantGeneration(false);
    setProbe('untested');
    setJobStatus(undefined);
    const previous=round.current;
    ownEdit.current=undefined;
    if(previous && policy.end(previous.id))refreshPolicy(n=>n+1);
    round.current=undefined;
    if(previous?.board&&!('raw' in current.current))current.current.onScope(undefined);
    if(previous){
      previous.generation.cancel();
      const activeKey = 'raw' in current.current ? 'raw:' + current.current.photoId : 'design:' + current.current.projectId;
      if (projectAssets.current?.pool === previous.assets && projectAssets.current.key === activeKey && projectAssets.current.workspace === directory) {
        previous.assets.resetRoundTransfer();
      } else {
        previous.assets.release();
      }
      try{if(socket.current)dispatch.release(socket.current,previous.id);}catch{/* peer closed */}
    }
  }
  function start(instruction = '', history: unknown = [], attachments?: CreativeContext) {
    if(instruction)dispatch.check();
    const preserve=!round.current?.board&&generationGrant.current&&!round.current?.generation.status();
    const previousScope=round.current?.board?.scope;
    clear();
    if(preserve)grantGeneration(true);
    const ctx=current.current;
    let board:BoardSession|undefined;
    if(!('raw' in ctx)&&ctx.boardMode){
      const scope={...boardScope(ctx.base,ctx.mode),originalId:ctx.originalId||undefined};
      const limits=previousScope&&!previousScope.wholeBoard?previousScope.ids:ctx.limitIds;
      board={boardSessionId:crypto.randomUUID(),baseDocRevision:ctx.revision!,savedProjectVersion:ctx.version,
        focusIds:[...(ctx.focusIds??[])],scope:limits?narrowScope(ctx.base,scope,{targetIds:limits}):scope};
      ctx.onScope(board);
    }
    const r: Round = {
      board,originalId:'raw' in ctx?undefined:ctx.originalId,revoked:new Set(),
      probe:new VisionProbe(),generation:new Generation(),
      assets:acquireAssetPool(ctx),trials:new Map(),
      id: crypto.randomUUID(),
      instruction,
      history,
      attachments,
      version: 'raw' in current.current ? rawRevision.current : current.current.version,
      read: false,
      proposals: new Map(),
    };
    round.current = r;
    policy.begin(r.id);
    if (instruction) {
      waiter.current?.finish();
      dispatch.start(r.id, r.instruction);
    }
    return r.id;
  }
  // A new instruction invalidates outstanding writes, but keeps the selected
  // branch, approved input and staged files inside the same user task.
  function revise(choice:Choice,instruction:string,newBoardTask=false){
    dispatch.check();
    const previous=round.current;
    const ctx=current.current;
    if(!previous||!instruction.trim()||'raw' in ctx||
       ctx.blocked||!ctx.whole||ctx.mode!=='all'||previous.version!==ctx.version||
       useEditor.getState().present!==ctx.base||!socket.current)
      throw Error('当前方案已失效，请重新读取画板');
    const draft=choice.creation;
    if(!draft&&!previous.board||draft&&draft.assets!==previous.assets)throw Error('无法追改此方案');
    previous.assets.check();
    const parent=draft??boardProposal(ctx.base,previous.board!.scope,choice);
    if(previous.board)evaluateBoard(ctx.base,parent.design,previous.board.scope);
    if(previous.generation.status()?.state==='running')throw Error('请先等待或取消正在进行的生图');
    const fromKey=crypto.randomUUID();
    const changed=new Set('changed' in parent?parent.changed:parent.changedElementIds);
    const readable=boardTree(parent.design.elements);
    const layers=walkElements(parent.design.elements).filter(e=>changed.has(e.id)&&readable.get(e.id)?.visible)
      .map(e=>({id:e.id,type:e.type,name:e.name,text:e.text?.slice(0,120)}));
    grantGeneration(false);
    const board=previous.board&&{...previous.board,focusIds:[...(ctx.focusIds??[])],
      scope:newBoardTask?boardScope(ctx.base,ctx.mode):{...previous.board.scope,originalId:undefined}};
    if(board)evaluateBoard(ctx.base,parent.design,board.scope);
    setAccess(undefined);setAccessExpired(false);setReceived([]);
    // Reference consent ends with this reviewId, including when continuing a candidate.
    const next:Round={...previous,board,attachments:undefined,interrupted:false,resolveAccess:undefined,pendingAccess:undefined,toolConsent:false,refused:undefined,render:undefined,workspaceOpened:false,revoked:new Set(),originalId:undefined,generation:new Generation(),id:crypto.randomUUID(),instruction:instruction.trim(),read:false,
      proposals:new Map(),trials:new Map(),continuation:{fromKey,title:choice.title,layers}};
    previous.assets.resetRoundTransfer();
    next.assets=previous.assets;
    const frozen = draft ?? {design:parent.design,changed:[...changed],count:choice.operations.length,
      notes:[choice.title],labels:new Map(),fingerprint:'parent:'+fromKey};
    rememberTrial(next,fromKey,{...choice,creation:{...frozen,assets:next.assets}});
    // Project-scoped assets remain reusable across rounds; release only the old scratch folder.
    dispatch.release(socket.current,previous.id);
    round.current=next;
    policy.begin(next.id);
    if(board)ctx.onScope(board);
    waiter.current?.finish();
    dispatch.start(next.id, next.instruction);
    return next.id;
  }
  function canReadProgram(ctx: Inputs, board: BoardSession, id: string) {
    const selected = useEditor.getState();
    if (!ctx.boardMode || ctx.mode !== 'all' || board.scope.mode !== 'all' ||
        !ctx.programGrant ||
        selected.selected.length !== 1 || (selected.groupChild ?? selected.selected[0]) !== id ||
        ctx.focusIds?.length !== 1 || ctx.focusIds[0] !== id ||
        board.focusIds.length !== 1 || board.focusIds[0] !== id) return false;
    const tree = boardTree(ctx.base.elements);
    return writable(tree, board.scope).has(id) && !tree.get(id)?.el.linkId;
  }
  function checkBoard(r:Round,ctx:Inputs){
    if(r.board&&(r.board.baseDocRevision!==useEditor.getState().revision||r.version!==ctx.version||
        useEditor.getState().present!==ctx.base||r!==round.current||!socket.current)) {
      const retained = projectAssets.current?.pool.list().length ?? 0;
      throw Error(
        `本轮画板已变更（当前画布 ${ctx.base.canvas.width}×${ctx.base.canvas.height}），请调用 poster_get_active_selection({}) 获取最新 reviewId` +
          (retained ? `；已暂存的 ${retained} 项素材及画稿图层 assetId 保留有效，可直接复用无需重新 stage` : ''),
      );
    }
  }
  function restrict(r:Round,ctx:Inputs,value:unknown){
    const s=r.board;
    if(!s||!r.read)throw Error('请先读取支持 boardContext 的本轮画板');
    const anchor=r.continuation&&r.trials.get(r.continuation.fromKey)?.creation?.design;
    const narrowed=narrowScope(anchor??ctx.base,s.scope,value);
    if(narrowed===s.scope)return;
    const scope=anchor&&s.scope.wholeBoard
      ? draftScope({...narrowed,anchor},anchor,r.assets.dimensions())
      : narrowed;
    const board={...s,scope};
    r.board=board;
    if(r.pendingAccess)expireAccess(r,r.pendingAccess);
    r.render=undefined;
    // Retain compatible branches only. Old keys cannot be reused to recover a revoked branch.
    for(const map of [r.trials,r.proposals])for(const [key,choice] of map){
      try{
        if(choice.creation)evaluateBoard(ctx.base,choice.creation.design,scope);
        else boardProposal(ctx.base,scope,choice);
      }catch{
        map.delete(key);
        r.revoked.add(key);
      }
    }
    if(r.continuation&&!r.trials.has(r.continuation.fromKey))r.continuation=undefined;
    ctx.onScope(board);
    if(!r.finalKey && (!r.continuation||r.proposals.size))ctx.onChoices([...r.proposals.values()]);
  }
  // Bind a fresh board review only after the current edit has been saved.
  // Only a verified direct commit below can advance an existing review.
  async function prepareBoard() {
    const initial = current.current, peer = socket.current;
    if ('raw' in initial || !initial.boardMode) return;
    const failure = '请先处理保存冲突或保存错误，再重新读取画板。';
    if (initial.saveFailed) throw Error(failure);
    if (!initial.pendingSave) return;
    if (!(await initial.pendingSave())) throw Error(failure);
    // The save promise can resolve just before React commits the version.
    for (let i = 0; i < 40; i++) {
      const next = current.current;
      if ('raw' in next || !next.boardMode || peer !== socket.current ||
          initial.projectId !== next.projectId || initial.dispatchProject !== next.dispatchProject ||
          initial.base !== next.base || initial.revision !== next.revision ||
          useEditor.getState().present !== initial.base)
        throw Error('画板已变化，请重新读取。');
      if (next.saveFailed) throw Error(failure);
      if (!next.pendingSave) return;
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    throw Error('画稿仍在保存，请稍后重新读取。');
  }
  // A direct write uses the same scope validator, asset transaction and editor history
  // as manual acceptance. Only our own exact revision may survive the save.
  async function deliver(ctx:Inputs,r:Round,call:Call,key:string,design:DesignDocument,epoch:number){
    const board=r.board, candidate=r.proposals.get(key);
    const manual=()=>{
      if(round.current!==r || socket.current===null || cancelled.current.has(call.id))throw Error('本轮已结束');
      if (policy.mode(r.id)==='draft' && candidate) {
        // A dispatched turn has a final receipt. Native MCP may not, so its explicit submission is final.
        if (dispatch.enabled) r.finalKey=key;
        else ctx.onChoices([candidate]);
      } else ctx.onChoices([...r.proposals.values()]);
      return undefined;
    };
    if(!board || !candidate || !ctx.saveBoard || !isLocalWorkspace() ||
        policy.mode(r.id)!=='direct' || epoch!==policy.epoch || r.readEpoch!==epoch || r.proposals.size!==1 ||
        needsReview(ctx.base,design,evaluateBoard(ctx.base,design,board.scope).impacts.length>0))
      return manual();
    if(committing.current)throw Error('已有写入正在处理。');
    committing.current=true;
    try {
      const apply=(doc:DesignDocument,anchor=board.scope.anchor)=>{
        checkBoard(r,ctx);
        if(cancelled.current.has(call.id)||epoch!==policy.epoch||policy.mode(r.id)!=='direct'||
           r.board!==board||r.pendingAccess||r.interrupted||current.current.blocked||r.proposals.size!==1||
           'raw' in current.current||current.current.saveFailed||current.current.version!==ctx.version)
          throw Error('画布或权限已变化，请重新读取。');
        const verified=evaluateBoard(ctx.base,doc,{...board.scope,anchor});
        if(needsReview(ctx.base,verified.design,!!verified.impacts.length))throw Error('需要用户审阅');
        const store=useEditor.getState();
        if(store.sliderRevision!==undefined)throw Error('请等待用户完成当前编辑。');
        store.commit(verified.design,undefined,verified.design);
        const after=useEditor.getState();
        if(after.revision===store.revision)throw Error('没有可应用的变化');
        ownEdit.current={base:after.present,revision:after.revision,project:ctx.dispatchProject};
        policy.record(r.id,ctx.base,after.present,after.revision);
        refreshPolicy(n=>n+1);
      };
      if(candidate.creation || Object.keys(r.assets.dimensions()).length)
        await r.assets.accept(design,apply,candidate.creation?.labels,board.scope.anchor);
      else apply(design);
      // No transfer or draft from the previous revision can be replayed.
      for(const k of [...r.proposals.keys(),...r.trials.keys()])r.revoked.add(k);
      r.proposals.clear();r.trials.clear();r.read=false;r.render=undefined;r.continuation=undefined;
      const saved=await ctx.saveBoard().catch(()=>false);
      for(let i=0;saved && i<50 && round.current===r && !('raw' in current.current) && current.current.version===r.version;i++)
        await new Promise(resolve=>setTimeout(resolve,20));
      const next=current.current;
      if(!saved||'raw' in next||!ownsChange()||round.current!==r||next.version===r.version||
        useEditor.getState().present!==next.base){
        if(round.current===r){choose('review');clear();}
        return {applied:true,saved,submitted:false,requiresRefresh:true, instruction:'画稿有变动或保存未完成，停止写入，勿重发。'};
      }
      r.version=next.version;
      r.board={...board,baseDocRevision:next.revision!,savedProjectVersion:r.version,
        scope:{...board.scope,anchor:undefined,stagedLayerIds:undefined,
          ids:board.scope.wholeBoard?boardScope(next.base,next.mode).ids:board.scope.ids}};
      next.onScope(r.board);
      return {applied:true,saved:true,submitted:false,reviewId:r.id,expectedVersion:r.version,
        revision:next.revision, instruction:'已应用。下一次修改前用当前 reviewId 重新读取画板，使用新版本和新幂等键。'};
    } finally {committing.current=false;}
  }
  async function invoke(call: Call, ws: LocalChannel): Promise<Result> {
    const grantEpoch=policy.epoch;
    if(round.current && round.current.board && !round.current.read &&
        round.current.revoked.size && call.name!=='poster_get_active_selection')
      throw Error('请先使用当前 reviewId 重新读取已更新的画板。');
    let {name}=call;
    const {id}=call;
    const {narrowScope:restriction,...a}=call.args;
    if (a.textOnly === true && (name !== 'poster_get_active_selection' || 'raw' in current.current ||
        Object.keys(call.args).some(k => !['textOnly', 'reviewId', 'offset'].includes(k))))
      throw Error('只读文案仅支持画板、任务编号与分页。');
    if (a.programElementId !== undefined && (name !== 'poster_get_active_selection' ||
        !a.reviewId || typeof a.programElementId !== 'string' || Object.keys(call.args).length !== 2 ||
        'raw' in current.current)) throw Error('请仅传本轮 reviewId 和单一 programElementId。');
    if(committing.current)throw Error('正在应用修改，请稍后重新读取画板。');
    if(dispatch.enabled&&(!round.current || round.current.interrupted || a.reviewId!==round.current.id || 'raw' in current.current ||
       !current.current.dispatchProject || !round.current.board))throw Error('派发任务已失效');
    if (
      name === 'poster_get_active_selection' &&
      a.waitSeconds &&
      !a.reviewId &&
      (!round.current?.instruction || round.current.id === a.afterReviewId)
    ) {
      if (waiter.current) throw Error('已有等待中的请求');
      const result = await new Promise<Result | undefined>((resolve) => {
        const timer = setTimeout(() => finish({ waiting: true }), Math.min(25, Number(a.waitSeconds)) * 1000);
        function finish(value?: Result) {
          clearTimeout(timer);
          waiter.current = undefined;
          setWaiting(false);
          resolve(value);
        }
        waiter.current = { id, finish };
        setWaiting(true);
      });
      if (result) return result;
    }
    if (a.referenceId !== undefined && name !== 'poster_get_active_selection') throw Error('请单独读取参考图');
    if (a.afterReviewId && a.afterReviewId === round.current?.id) return { waiting: true };
    if (name === 'poster_get_active_selection' && !a.reviewId && !dispatch.enabled &&
        ws === socket.current && !('raw' in current.current) && !current.current.blocked) {
      await prepareBoard();
      if (cancelled.current.has(id)) throw Error('读取已取消');
    }
    const ctx = current.current;
    if(round.current?.pendingAccess && name!=='poster_get_active_selection')
      throw Error('编辑器正在等待用户确认。停止提交，用户回应后再读取本轮任务。');
    if(restriction!==undefined){
      const r=round.current;
      if('raw' in ctx||!r||ctx.blocked||ws!==socket.current||a.reviewId!==r.id||
        (name!=='poster_get_active_selection'&&a.expectedVersion!==r.version))
        throw Error('收窄范围需要当前任务编号和有效的画板');
      checkBoard(r,ctx);
      restrict(r,ctx,restriction);
    }
    if (a.referenceId !== undefined) {
      const r = round.current;
      const ref = r?.attachments?.references.find(item => item.id === a.referenceId);
      if ('raw' in ctx || ws !== socket.current || ctx.blocked || ctx.invalid ||
          useEditor.getState().present !== ctx.base || !r?.read || r.id !== a.reviewId ||
          r.version !== ctx.version || !ref || Object.keys(a).some(k => k !== 'reviewId' && k !== 'referenceId'))
        throw Error('参考图未授权或已失效。请先读取本轮任务，再单独传 reviewId 和 referenceId。');
      setReceived(ids=>ids.includes(ref.id)?ids:[...ids,ref.id]);
      return { reviewId: r.id, referenceId: ref.id, previewSource: 'reference', preview: ref.jpeg };
    }
    if ('raw' in ctx) {
      if (ws !== socket.current || ctx.blocked) throw Error('请先结束 RAW 预览或等待照片加载');
      if (a.reviewId !== undefined && a.reviewId !== round.current?.id)
        throw Error('调色任务已失效，请重新读取');
      if (name === 'poster_propose_raw') {
        const r = round.current;
        if (
          !r?.read ||
          a.reviewId !== r.id ||
          a.expectedVersion !== rawRevision.current ||
          r.version !== rawRevision.current
        )
          throw Error('原片或调色参数已变化，请重新读取');
        if(a.batch!==undefined){
          const group=ctx.group;
          if(!group||!Array.isArray(a.batch)||!a.batch.length||a.batch.length>50||a.params!==undefined)
            throw Error('请先授权本次批量调色，单次最多 50 张');
          if(typeof a.title!=='string'||!a.title.trim()||a.title.length>80)throw Error('请填写方案名称');
          const seen=new Set<string>();
          const rows=a.batch.map(item=>{
            const photo=group.photos.find(p=>p.id===item?.photoId);
            if(!photo||seen.has(photo.id))throw Error('照片重复或不属于本次授权范围');
            seen.add(photo.id);
            const patch=rawParamsSchema.partial().strict().parse(item.params);
            if(['crop','turns','masks','aiDenoise'].some(k=>k in item.params))
              throw Error('批量调色不能修改局部蒙版、裁切、旋转和 AI 降噪');
            const params=rawParamsSchema.parse({...photo.params,...patch});
            if(JSON.stringify(params)===JSON.stringify(photo.params))throw Error('请排除未改变参数的照片');
            return {...photo,params};
          });
          clear();
          group.submit(a.title,rows);
          return {submitted:true,saved:false,count:rows.length,requiresUserPreview:true};
        }
        const patch = rawParamsSchema.partial().strict().parse(a.params);
        const next = rawParamsSchema.parse({ ...ctx.base, ...patch });
        if (JSON.stringify(next) === JSON.stringify(ctx.base)) throw Error('参数没有变化');
        if (typeof a.title !== 'string' || !a.title.trim() || a.title.length > 80)
          throw Error('请填写方案名称');
        clear();
        ctx.submit(a.title, next);
        return { submitted: true, saved: false, requiresUserPreview: true };
      }
      if (name !== 'poster_get_active_selection' || a.inspect)
        throw Error('当前是 RAW 工作区，请读取参数后使用 poster_propose_raw');
      if (!round.current) start();
      const r = round.current!;
      const other=ctx.group?.photos.find(p=>p.id===a.rawPhotoId);
      if(a.rawPhotoId!==undefined&&!other)throw Error('照片不属于本次授权范围');
      let preview: string | undefined;
      const stats=other?(ctx.visual && a.includePreview ? await ctx.group!.inspect(other):undefined):ctx;
      const blob=stats&&('raw' in stats?stats.preview:stats.blob);
      if (ctx.visual && a.includePreview && blob) {
        const bitmap = await createImageBitmap(blob);
        const scale = Math.min(1, 960 / Math.max(bitmap.width, bitmap.height));
        const canvas = new OffscreenCanvas(
          Math.max(1, Math.round(bitmap.width * scale)),
          Math.max(1, Math.round(bitmap.height * scale)),
        );
        try {
          canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        } finally {
          bitmap.close();
        }
        const jpeg = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.87 });
        const bytes = new Uint8Array(await jpeg.arrayBuffer());
        let binary = '';
        for (let i = 0; i < bytes.length; i += 8192)
          binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
        preview = btoa(binary);
      }
      if (ws !== socket.current || round.current !== r) throw Error('照片已变化，请重新读取');
      r.read = true;
      return {
        workspace: 'raw',
        reviewId: r.id,
        expectedVersion: r.version,
        instruction: r.instruction,
        params: other?.params??ctx.base,
        photoId:other?.id??ctx.photoId,
        batch:ctx.group&&!other?{scope:ctx.group.scope,photos:ctx.group.photos.map(p=>({photoId:p.id,name:p.name,stars:p.stars,label:p.label??0}))}:undefined,
        allowPreview: ctx.visual,
        histogram: ctx.visual ? stats?.histogram : undefined,
        clipping: ctx.visual ? stats?.clipping : undefined,
        subjectBox: ctx.visual ? stats?.subjectBox : undefined,
        preview,
        allowedOperations: ['poster_propose_raw'],
      };
    }
    const {base,mode,visual}=ctx;
    if(ctx.boardMode&&name==='poster_get_active_selection'&&!a.reviewId&&!ctx.invalid&&!ctx.blocked&&
        socket.current===ws&&useEditor.getState().present===base){
      const active=round.current;
      if(!active || (active.board?.scope.wholeBoard&&!active.workspaceOpened&&!active.instruction&&!active.proposals.size&&!active.trials.size&&
         !active.generation.status()&&!Object.keys(active.assets.dimensions()).length&&
         JSON.stringify(active.board.focusIds)!==JSON.stringify(ctx.focusIds??[])))start();
    }
    const ids=round.current?.board?.scope.ids??ctx.ids;
    if(round.current)checkBoard(round.current,ctx);
    if(typeof a.idempotencyKey==='string'&&round.current?.revoked.has(a.idempotencyKey))
      throw Error('此键已失效，请重新读取画板并核实已应用的修改，勿重复提交。');
    const scopeAtStart=round.current?.board?.scope;
    const whole=scopeAtStart?.wholeBoard??ctx.whole;
    if (ws !== socket.current || useEditor.getState().present !== base || ctx.blocked)
      throw Error('请先结束当前操作或重新读取');
    if (ctx.invalid) throw Error(ctx.invalid);
    if (a.programElementId !== undefined) {
      const r = round.current;
      const grant = ctx.programGrant;
      if (!r?.read || !r.board || r.id !== a.reviewId || r.interrupted || r.pendingAccess ||
          !grant || grant.reviewId !== r.id || grant.target !== a.programElementId ||
          !canReadProgram(ctx, r.board, grant.target)) throw Error('此层源码未共享或授权已失效。');
      const layer = boardTree(base.elements).get(grant.target)!.el;
      return { reviewId:r.id, expectedVersion:r.version, programTools: {version:1,
        targetProgram:{elementId:layer.id,program:layer.program ? programSchema.parse(layer.program) : null}}};
    }
    const reason=creationBlocked(isLocalWorkspace(),ctx.whole,mode,bridgeVersion);
    const canCreate=!reason;
    if(a.requestAccess==='finishDirect'){
      const r=round.current;
      if(name!=='poster_get_active_selection'||!r?.board||a.reviewId!==r.id||r.pendingAccess||r.proposals.size)
        throw Error('请先处理待审阅的方案或授权。');
      if(policy.end(r.id))refreshPolicy(n=>n+1);
      if(!dispatch.enabled){clear();ctx.onFinish?.();}
      return {ended:true};
    }
    if(a.requestAccess!==undefined){
      const r=round.current,kind=a.requestAccess;
      if(!canCreate||!r?.board||!r.read||name!=='poster_get_active_selection'||r.id!==a.reviewId||
         (kind!=='original'&&kind!=='tool'&&kind!=='generate'&&kind!=='direct')||
         Object.keys(a).some(k=>!['reviewId','requestAccess','accessElementId'].includes(k)))throw Error('请单独提交本轮授权请求');
      if(r.refused?.has(kind))return {access:'denied',instruction:'本轮已拒绝，请使用其他获准方法。'};
      if(kind==='generate'&&(!fillProviders?.agy||r.generation.status()))throw Error('本轮无法使用 AGY');
      if(kind==='tool'&&!visual)throw Error('画面共享已暂停');
      const layer=kind==='original'?editableImages(base).find(e=>e.id===a.accessElementId):undefined;
      if(kind==='original'&&(!layer||r.originalId&&r.originalId!==layer.id))throw Error('请指定本轮可用的一张原片');
      if(kind==='direct'?policy.mode(r.id)==='direct':kind==='original'?!!r.originalId:kind==='tool'?ctx.allowDraftTools||r.toolConsent:generationGrant.current)
        return {access:'granted'};
      if(r.pendingAccess&&(r.pendingAccess.kind!==kind||r.pendingAccess.elementId!==layer?.id))
        throw Error('已有待确认请求，请等待用户回应后再读取任务。');
      if(!r.pendingAccess){
        const request:Access={kind,elementId:layer?.id,label:layer?.name??'',callId:id,deadline:dispatch.enabled?Date.now()+30000:undefined};
        setAccessExpired(false);
        r.pendingAccess=request;
        setAccess(r.pendingAccess);ctx.onAccess?.();
        if(dispatch.enabled){
          const approved=await new Promise<boolean|undefined>(resolve=>{
            const timer=setTimeout(()=>expireAccess(r,request),30000);
            r.resolveAccess=value=>{clearTimeout(timer);r.resolveAccess=undefined;resolve(value);};
          });
          if(r!==round.current||approved===undefined){
            return {access:'denied',reason:'expired',instruction:'已过期，请勿重复请求。'};
          }
          return {access:approved?'granted':'denied',instruction:'请重新读取同一 reviewId，遵守本轮授权。'};
        }
      }
      return {access:'pending',instruction:'已在编辑器请求确认。请停止提交和轮询，用户回应后再读取任务。'};
    }
    const originalId=round.current?round.current.originalId:ctx.originalId;
    const original=canCreate&&originalId?editableImages(base).find(e=>e.id===originalId):undefined;
    if(round.current?.continuation&&round.current.board&&
       (name==='poster_preview_changes'||name==='poster_propose_changes')){
      a.previewOnly=name==='poster_preview_changes';
      name='poster_deliver';
    }
    if(name==='creation_transfer'||name==='poster_deliver'||name==='poster_generate'){
      const r=round.current;
      if(reason)throw Error(reason);
      checkCreationRound(r,a,ctx.version);
      const ensure=()=>{
        checkBoard(r,ctx);
        if(scopeAtStart!==r.board?.scope||round.current!==r||socket.current!==ws||useEditor.getState().present!==base||
          current.current.blocked||'raw' in current.current||current.current.version!==r.version||cancelled.current.has(id))
          throw Error('任务已变化或取消，请重新读取');
      };
      if(name==='poster_generate'){
        const notify=()=>{if(round.current===r)setJobStatus(r.generation.status());};
        return r.generation.handle(a,()=>{
          if(!generationGrant.current||!fillProviders?.agy||pendingFill.current)return false;
          grantGeneration(false);
          return true;
        },async(prompt,signal)=>{
          const result=await sendFill({provider:'agy',kind:'text',confirmed:true,prompt},signal);
          signal.throwIfAborted();
          if(!result.image||result.error)throw Error(result.error||'未获取图像');
          const bytes=Uint8Array.from(atob(result.image),c=>c.charCodeAt(0));
          const staged=await r.assets.stage(new Blob([bytes]),result.mime==='image/png'?'AGY.png':'AGY.jpg',undefined,'AGY 文字生图（模型未核实）');
          return {assetId:staged.assetId,width:staged.width,height:staged.height,sha256:staged.sha256};
        },notify);
      }
      if(name==='creation_transfer'){
        if(a.action==='export_render'||a.action==='export_mask'){
          if(!visual||!r.board)throw Error('需要整板上下文与预览授权');
          const {file,meta}=await renderSnapshot(base,r,a,ctx.allowLayerAnalysis);
          ensure();
          if(file.key&&!r.trials.has(file.key)&&!r.proposals.has(file.key))throw Error('导出来源已过期');
          r.render=file;
          return {ok:true,render:meta};
        }
        if(a.action==='render_chunk'){
          const f=r.render;
          if(!f||!visual||f.key&&!r.trials.has(f.key)&&!r.proposals.has(f.key))throw Error('渲染已过期，请重新导出');
          const part=await transferChunk(a,f.blob,f.id);
          ensure();
          if(f!==r.render)throw Error('渲染已过期');
          return part;
        }
        if(a.action==='discard'){
          if(a.trialKey===r.continuation?.fromKey)throw Error('当前追改底稿不能丢弃');
          if(typeof a.trialKey!=='string'||!r.trials.delete(a.trialKey))throw Error('没有对应的试排');
          return {ok:true};
        }
        if(a.action==='list_assets'){
          const indexed=isLocalWorkspace()?await listIndexedAssets().catch(()=>[]):[];
          const boardAssets=editableImages(base).filter(e=>e.assetId).map(e=>({
            elementId:e.id,name:e.name,assetId:e.assetId!,
            width:e.intrinsicWidth??Math.round(e.width),height:e.intrinsicHeight??Math.round(e.height),
          }));
          return {
            ok:true,
            stagedAssets:r.assets.list(),
            boardAssets,
            libraryAssets:indexed.slice(0,100).map(item=>({
              assetId:item.id,name:item.name,category:item.category,
              width:item.width,height:item.height,sha256:item.sha256,localPath:item.localPath,
            })),
          };
        }
        const result=await r.assets.transfer(a,original);
        ensure();
        if(a.action==='open'){
          r.workspaceOpened=true;
          return {...result,canvas:{width:base.canvas.width,height:base.canvas.height}};
        }
        return result;
      }
      if(a.tool&&(!(ctx.allowDraftTools||r.toolConsent)||!visual))throw Error('需要允许在本轮预览中运行自定义工具和取样');
      if((a.slice||a.copy||a.mask&&typeof a.mask==='object'&&'edit' in a.mask)&&(!visual||!ctx.allowLayerAnalysis))
        throw Error('需要可见图层分析权限');
      const {choice,key,trial}=await prepareDraft(base,r,a);
      const {design,changed:changedElementIds,count}=choice.creation!;
      ensure();
      const linked=r.board?evaluateBoard(base,design,r.board.scope).impacts.length>0:false;
      const layout=await checkLayout(design,changedElementIds);
      const preview=a.includePreview===true&&visual?await thumbnail(design):undefined;
      ensure();
      const existing=r.proposals.get(key)??r.trials.get(key);
      if(existing&&existing!==choice)throw Error('并发交付键冲突，请重新读取');
      if(trial)rememberTrial(r,key,choice);
      else{
        if(!r.proposals.has(key)&&r.proposals.size>=reviewCapabilities.maxProposals)throw Error('每轮最多 4 个方案');
        r.proposals.set(key,choice);
        const applied=await deliver(ctx,r,call,key,design,grantEpoch);
        if(applied)return {...applied,count,changedElementIds,layout};
      }
      const split=choice.creation?.slices;
      const tree=boardTree(design.elements);
      const source=split && tree.get(split.sourceElementId);
      // Resolve frames on the actual returned branch, including later moves.
      const slices=split && {...split,sourceHidden:!!source&&!source.visible,sourceRetained:!!source,
        frames:split.boxes.map(({elementId})=>{
          const node=tree.get(elementId);
          if(!node?.visible)return {elementId,visible:false};
          const {x,y,width,height,rotation}=node.el;
          return {elementId,visible:true,parentId:node.parentId,x,y,width,height,rotation};
        })};
      return {reviewId:r.id,expectedVersion:r.version,requiresLinkDecision:linked,...(trial?{trialKey:key}:{proposalKey:key}),submitted:!trial,
        saved:false,count,slices,maskSamples:visual&&ctx.allowLayerAnalysis?choice.creation?.maskSamples:undefined,changedElementIds,layout,preview,previewMime:preview?.startsWith('iVBOR')?'image/png':undefined,revision:key,viewport:preview?boardViewport(design):undefined,previewSource:preview?(trial?'trial':'proposal'):undefined,
        previewDenied:a.includePreview&&!visual?'未授权画板预览':undefined};
    }
    function imageTarget(){
      const target=a.targetElementId??a.elementId;
      if(typeof target!=='string'||a.elementId!==undefined&&target!==a.elementId)throw Error('请明确指定一个 targetElementId');
      const tree=boardTree(base.elements),node=tree.get(target);
      if(!node?.editable||node.el.type!=='image'||
         (scopeAtStart?!writable(tree,scopeAtStart).has(target):whole||ids.length!==1||ids[0]!==target))
        throw Error('请选择授权范围内可编辑的图片图层');
      const reason=eligibility(base,node.el);
      if(reason)throw Error(reason);
      return node.el;
    }
    if (name==='poster_propose_asset'||name==='poster_propose_cutout') {
      const r=round.current;
      if (!r?.read || r.proposals.size || a.reviewId!==r.id || a.expectedVersion!==r.version ||
          r.version!==ctx.version || mode!=='all')
        throw Error('请先结束审阅，再读取全部属性下的最新选区');
      if (name==='poster_propose_asset') {
        if(r.board&&!whole)throw Error('本轮范围禁止新建图片层，请暂存素材并仅替换获准目标');
        if (!whole || !isLocalWorkspace()) throw Error('仅限本地工作区，需清除选区后重新读取');
        const file=offeredFile(a);
        clear();
        ctx.onAsset(file);
      } else {
        const layer=imageTarget();
        if(r.board&&!whole)throw Error('受限任务请使用 poster_deliver.mask.auto，不可切换到独立抠图流程');
        clear();
        ctx.onCutout(layer);
      }
      return { submitted:true, saved:false, requiresUserPreview:true };
    }
    if (name === 'poster_propose_tool' || name === 'poster_propose_fill') {
      const r = round.current;
      if (
        !r?.read ||
        a.reviewId !== r.id ||
        a.expectedVersion !== r.version ||
        r.version !== ctx.version ||
        r.proposals.size
      )
        throw Error('请重新读取选区并单独提交工具。');
      if (name === 'poster_propose_fill') {
        const {box,prompt}=a;
        const layer=imageTarget();
        if(mode!=='all')throw Error('重绘需要全部属性');
        if(r.board&&!whole)throw Error('此操作需要新增补丁，当前任务仅允许修改指定图层');
        if (
          typeof prompt !== 'string' ||
          !prompt.trim() ||
          prompt.length > 1600 ||
          !Array.isArray(box) ||
          box.length !== 4 ||
          !box.every((v) => Number.isFinite(v) && v >= 0 && v <= 1) ||
          !box[2] ||
          !box[3] ||
          box[0] + box[2] > 1 ||
          box[1] + box[3] > 1
        )
          throw Error('请提供有效的提示词及图层范围内的选区');
        clear();
        ctx.onFill({ id: layer.id, prompt, box });
        return { submitted: true, saved: false, requiresUserPreview: true };
      }
      const parsed = programSchema.safeParse(a.program);
      if (!parsed.success)
        throw Error(
          '工具定义错误：' + parsed.error.issues[0].path.join('.') + ' ' + parsed.error.issues[0].message,
        );
      const program = parsed.data;
      if (
        mode !== 'all' ||
        (!ctx.whole && ids.length !== 1) ||
        (program.kind === 'pixels' && (!ctx.whole || !visual))
      )
        throw Error(program.kind === 'pixels'
          ? '像素工具需要整板写入权限、全部属性和画板预览。请核对本轮权限。'
          : '请检查全部属性模式和选区。');
      const target=typeof a.targetElementId==='string'?a.targetElementId:undefined;
      if(r.board){
        if(!whole)throw Error('受限任务请使用 poster_deliver.tool 指定 edit 目标');
        if(target&&!writable(boardTree(base.elements),r.board.scope).has(target))throw Error('工具目标不可写入');
        if(program.kind==='edit'&&!target)throw Error('需要 targetElementId');
      }
      const task = { program, target: r.board?target:ctx.whole?undefined:ids[0] };
      checkTask(base, task);
      clear();
      const previous = task.target ? boardTree(base.elements).get(task.target)?.el.program : undefined;
      const merged = updateProgram(previous, task.program);
      ctx.onTask({...task, program:merged.program, notes:merged.notes, proposed:merged.preserved ? task.program : undefined});
      return { submitted: true, saved: false, requiresUserPreview: true };
    }
    if (name === 'poster_propose_changes' || name === 'poster_preview_changes') {
      const r = round.current;
      if (!r) throw Error('本轮已结束，请重新读取');
      const trial = name === 'poster_preview_changes';
      const { includePreview, ...params } = a;
      const { design, changedElementIds, warnings, trialKey } = await propose(ctx, r, params, trial);
      const receipt = { saved: false, submitted: !trial, changedElementIds, warnings,
        requiresLinkDecision:!!r.board&&evaluateBoard(base,design,r.board.scope).impacts.length>0,
        proposalKey:trial?undefined:params.idempotencyKey };
      if (!trial) {
        checkBoard(r,ctx);
        const applied=await deliver(ctx,r,call,params.idempotencyKey as string,design,grantEpoch);
        return applied?{...applied,changedElementIds,warnings}:receipt;
      }
      const layout = await checkLayout(design, changedElementIds);
      const preview = includePreview === true && visual ? await thumbnail(design) : undefined;
      checkBoard(r,ctx);
      if (scopeAtStart!==r.board?.scope||ws !== socket.current || round.current !== r || useEditor.getState().present !== base ||
          current.current.blocked || 'raw' in current.current || current.current.version !== r.version)
        throw Error('任务已变化，请重新读取');
      return { ...receipt, trialKey,revision:trialKey,viewport:preview?boardViewport(design):undefined, expectedVersion:r.version, reviewId:r.id, layout, preview, previewMime:preview?.startsWith('iVBOR')?'image/png':undefined, previewSource: preview ? 'trial' : undefined,
        previewDenied: includePreview && !visual ? '未授权画板预览，仅完成结构检查' : undefined };
    }
    if (name !== 'poster_get_active_selection') throw Error('不支持的本机操作，请检查工具名、重新打开设计并更新本机 Skill 后重新配对');
    if (a.reviewId !== undefined && a.reviewId !== round.current?.id) {
      const retained = projectAssets.current?.pool.list().length ?? 0;
      throw Error(
        `任务已失效（当前画布 ${base.canvas.width}×${base.canvas.height}），请不带 reviewId 调用 poster_get_active_selection({}) 重新读取` +
          (retained ? `；已暂存的 ${retained} 项素材与画稿图层 assetId 仍可直接复用，无需重新 stage` : ''),
      );
    }
    if (
      !round.current ||
      (!a.reviewId && round.current.version !== ctx.version && !round.current.proposals.size)
    )
      start();
    const r = round.current!;
    if(a.visualProbe!==undefined){
      if(!a.reviewId||r.version!==ctx.version||!r.read||Object.keys(a).some(key=>key!=='reviewId'&&key!=='visualProbe'))
        throw Error('先读取选区，检查图片传递时只传 reviewId 和 visualProbe');
      const result=r.probe.check(a.visualProbe);
      setProbe(r.probe.state);
      return {reviewId:r.id,...result};
    }
    const parentKey=r.board?r.continuation?.fromKey:undefined;
    const inspect=a.inspect!==undefined?inspectSchema.parse(a.inspect):undefined;
    const candidate=inspect?.trialKey?r.trials.get(inspect.trialKey):inspect?.proposalKey?r.proposals.get(inspect.proposalKey):undefined;
    if ((inspect?.proposalKey||inspect?.trialKey)&&!candidate) throw Error('未找到本轮方案');
    const parent=(parentKey?r.trials.get(parentKey)?.creation?.design:undefined)??base;
    const doc=candidate ? candidate.creation?.design??(r.board?boardProposal(base,r.board.scope,candidate):applyProposal(base,{ids,mode,wholeBoard:ctx.whole},candidate)).design : parent;
    if(r.board&&candidate)evaluateBoard(base,doc,r.board.scope);
    // The layer index and pixels must describe the same revision.
    const reading=r.board?doc:parent;
    const tree=boardTree(reading.elements);
    const board = r.board;
    if (a.textOnly === true) {
      checkBoard(r, ctx);
      if (!board?.scope.wholeBoard || r.interrupted || r.pendingAccess)
        throw Error('请使用当前已共享的整张画板。');
      // Do not set read or readEpoch. Editing still requires a full selection read.
      return boardText(tree, Number(a.offset ?? 0));
    }
    const selected = new Set(ids);
    const visible = [...tree.values()].filter(n => n.visible).map(n => n.el);
    const items = visible.filter(e => selected.has(e.id));
    const allowed = board ? visible : walkElements(items).filter(e => tree.get(e.id)?.visible);
    const writableIds = board && writable(tree, board.scope);
    const context = board ? contextFor(reading, board, a, tree, writableIds) : undefined;
    const imageTargets=writableIds?allowed.filter(e=>e.type==='image'&&writableIds.has(e.id)&&!eligibility(reading,e)):[];
    let inspected: Awaited<ReturnType<typeof inspectPixels>> | undefined;
    let maskSamples;
    if (inspect) {
      if (!visual) throw Error('请先允许画板预览');
      // 1.x clients label all previews as JPEG, including isolated layers.
      if (!inspect.view && inspect.elementId && !(Number(bridgeVersion.split('.')[0])>=2)) inspect.view='composite';
      if (inspect.portrait && mode !== 'all' && mode !== 'style') throw Error('人像精修需要样式权限');
      if (inspect.match && mode !== 'all' && mode !== 'style') throw Error('背景匹配需要样式权限');
      if (inspect.elementId && !ctx.allowLayerAnalysis) throw Error('请先允许单独查看选区图层和像素');
      if(inspect.maskPoints){
        const node=tree.get(inspect.elementId!);
        const matte=node?.el.brushMask;
        if(!board||!node?.editable||node.clipBase||!matte||!writableIds?.has(node.el.id))
          throw Error('只能采样授权范围内的独立可编辑蒙版');
        checkMatteAccess(node.el,r.originalId);
        const {width,height}=matte;
        if(inspect.maskPoints.some(p=>p.x>=width||p.y>=height))throw Error('采样点超出蒙版');
        const surface=await readMatte(matte);
        maskSamples={elementId:node.el.id,width,height,disabled:!!matte.disabled,
          points:inspect.maskPoints.map(({x,y})=>({x,y,value:surface.getImageData(x,y,1,1).data[3]}))};
        surface.canvas.width=0;
      }
      const permitted = new Set(allowed.map(e => e.id));
      const existing = candidate && ctx.whole ? new Set(walkElements(base.elements).map(e => e.id)) : undefined;
      const scoped = walkElements(doc.elements).filter(e => permitted.has(e.id) || (existing && !existing.has(e.id)));
      const sources=new Set(Object.keys(r.assets.dimensions()));
      if(original?.assetId)sources.add(original.assetId);
      inspected = await inspectPixels(doc, scoped, inspect, a.includePreview === true,sources,!!board);
    }
    const preview = inspected
      ? inspected.preview
      : a.includePreview && visual
        ? parentKey ? await thumbnail(reading) : await (image.current ??= thumbnail(base).catch((e) => {
            image.current = undefined;
            throw e;
          }))
        : undefined;
    checkBoard(r,ctx);
    if (board!==r.board||ws !== socket.current || round.current !== r || useEditor.getState().present !== base||cancelled.current.has(id))
      throw Error('画布或选区已变化，请重新读取');
    r.read = true;
    r.readEpoch=policy.epoch;
    ctx.onRead();
    const offset=Number(a.offset??0);
    const media={
      canvasPolicy:board?policy.describe(r.id):undefined,
      maskSamples,preview,
      previewSource: preview ? (inspected?.analysis.proposalKey ? 'proposal' : inspected?.analysis.trialKey?'trial':parentKey?'parent':'current') : undefined,
      previewMime:preview?(inspected?.previewMime??(preview.startsWith('iVBOR')?'image/png':'image/jpeg')):undefined,
      viewport:inspected?.viewport??(preview?boardViewport(base):undefined),
      revision:inspected?.analysis.trialKey??inspected?.analysis.proposalKey??parentKey??r.id,
      previewDenied: a.includePreview === true && !visual ? '请先勾选「附整张画板预览」' : undefined,
    };
    const indexedLibrary = isLocalWorkspace() ? await listIndexedAssets().catch(() => []) : [];
    const stagedList = r.assets.list();
    const layerTools=!!(board&&canCreate&&visual&&ctx.allowLayerAnalysis&&supportsLayerTools(bridgeVersion));
    const creation={enabled:canCreate, protocol:1,
      exportRender:!!(board&&canCreate&&visual&&connectionSupportsExport(bridgeVersion)),
      maskEdit:layerTools,sliceAndCopy:!!(layerTools&&board?.scope.wholeBoard&&board.scope.mode==='all'),autoMask:!!(board&&canCreate), requestAccess:!!board,pendingAccess:r.pendingAccess?.kind,deniedAccess:[...(r.refused??[])],webVersion:APP_VERSION, bridgeVersion, client, visualProbe:r.probe.state,
      reason,
      originalElementId:original?.id, intent:ctx.intent, continuation:r.continuation,
      toolsEnabled:canCreate&&visual&&!!(ctx.allowDraftTools||r.toolConsent),
      generation:{optional:true,appliesTo:'poster_generate',provider:'agy',kind:'text',executable:!!fillProviders?.agy,login:'unknown',model:'unverified',
        remaining:canCreate&&fillProviders?.agy&&generationGrant.current&&!r.generation.status()?1:0,job:r.generation.status()},
      maxOperationsPerBatch:MAX_OPERATIONS_PER_BATCH, retainedTrials:12,
      directBoardAssets:true, stableContentAssetIds:true,
      ...(stagedList.length ? { stagedAssets: stagedList } : {}),
      ...(indexedLibrary.length
        ? {
            libraryAssets: indexedLibrary.slice(0, 60).map((item) => ({
              assetId: item.id,
              name: item.name,
              category: item.category,
              width: item.width,
              height: item.height,
              sha256: item.sha256,
              localPath: item.localPath,
            })),
          }
        : {}),
      imageGeneration:'client-managed, availability unknown. Choose authorized tools independently of generation.remaining.'};
    const grant = ctx.programGrant;
    const canReadTarget = !!(grant && !a.compact && !a.inspect && board &&
      (!grant.reviewId || grant.reviewId === r.id) && !r.interrupted && !r.pendingAccess &&
      canReadProgram(ctx, board, grant.target));
    if (canReadTarget && grant) grant.reviewId = r.id;
    if(a.compact===true)return {...media,reviewId:r.id,expectedVersion:r.version,creation,boardContext:context?.boardContext,
      canvas:base.canvas,allowPreview:visual,allowLayerAnalysis:visual&&ctx.allowLayerAnalysis,proposalCount:r.proposals.size};
    return {
      ...media,creation,boardContext:context?.boardContext,
      designId: ctx.projectId,
      expectedVersion: r.version,
      reviewId: r.id,
      activeBoard: base.boardName,
      instruction: r.instruction,
      history: r.history,
      references: r.attachments?.references.map(({id,width,height},i) => ({
        referenceId:id, number:i+1, width, height, use:'analysis-only',
      })),
      experience: r.attachments?.experience.trim() || undefined,
      fontFamilies: SUPPORTED_FONT_FAMILIES,
      supportsTrial: true,
      maxAssetBytes: whole && mode==='all' && isLocalWorkspace() && !r.proposals.size ? maxOffer : 0,
      canProposeCutout: mode==='all'&&!r.proposals.size&&(board?whole&&imageTargets.length>0:!whole&&items.length===1&&items[0].type==='image'),
      imageTargetIds:board?imageTargets.map(e=>e.id):undefined,
      operationHints: {
        geometry:'boardBounds = [x,y,width,height]. Groups also expose contentBounds. Inspect layout.imageGaps and imageCrops. For full bleed use fit:"cover", cropX/cropY 0..1 (left/top to right/bottom).',
        canvas:'{"type":"resize_canvas","width":1080,"height":8000,"layout":"canvas"} ("fit" scales & centers editable layers, "canvas" keeps coordinates).',
        background:'{"type":"set_background","value":"#051326"}',
        assets:'Existing editable image layers on the board and creation.libraryAssets / creation.stagedAssets can be referenced directly by assetId in add_image / replace_image. For local files pass localPath to poster_workspace(stage) for zero-copy SHA-256 deduplication.',
        imageEffects:'brightness, contrast, saturation, temperature, shadows, highlights: -1..1',
        create:'add_text/add_shape/add_image use top-level properties. add_text supports autoHeight:true (or omit height) to prevent text overflow. Use id then set_style for additional properties.',
        style:'set_style.style.visible is boolean (works on editable layers and groups). levels needs gamma. letterSpacing is 1/1000 em.',
        rotation:'degrees clockwise around top left',
        gradient:'angle in clockwise degrees: 0 = left-to-right, 90 = top-to-bottom (default), 180 = right-to-left, -90/270 = bottom-to-top. textGradient {from,to,angle}. gradientFill {type:"linear"|"radial",angle,stops:[{offset:0,color:"#ffffff"},{offset:1,color:"#141414"}]}',
        masks:'clip {type:"polygon",points:[{x,y}]} 3-32 normalized non-collinear points. fadeMask {type:"linear",angle:90,start:0.25,end:1,invert:false}',
      },
      wholeBoard: whole,
      ids,
      mode,
      allowPreview: visual,
      allowLayerAnalysis: visual && ctx.allowLayerAnalysis,
      analysis: a.previewOnly === true ? undefined : inspected?.analysis,
      canProposeFill:board?mode==='all'&&whole&&imageTargets.length>0&&!r.proposals.size:
        mode === 'all' &&
        !ctx.whole &&
        items.length === 1 &&
        items[0].type === 'image' &&
        !eligibility(base, items[0]),
      programTools:
        mode === 'all'
          ? {
              version: 1,
              canReadTarget: canReadTarget || undefined,
              selectedProgram: !ctx.whole && items.length === 1 ? items[0].program : undefined,
              allowed: board&&!whole?[]:board?
                [...(writableIds?.size?['edit']:[]),'draw',...(visual?['pixels']:[])]:ctx.whole
                ? visual
                  ? ['draw', 'pixels']
                  : ['draw']
                : ids.length === 1
                  ? items[0]?.program?.kind === 'draw'
                    ? ['draw', 'edit']
                    : ['edit']
                  : [],
            }
          : undefined,
      portraitTools:
        'Use inspect:{elementId,portrait:true} with isolated layer permission, then submit analysis.portraitProposal.operations for review. style.portrait updates only supplied fields.',
      toneTools:
        'set_style.style.adjustment: upsert by id. kinds curves, levels, balance, hsl, exposure, gradient. mask uses normalized region center/radius, luminance [0,255], color, edge (inner silhouette width .005 to .12) or brush strokes. inspect:{elementId,match:smart/light/color/blend,matchOptions:{look:natural/cinema/dramatic}} returns analysis.matching.proposal. For a flat photo specify matchOptions.photo normalized x,y,width,height. Preview, inspect, then submit.',
      canvas: base.canvas,
      allowedOperations: allowedReviewOperations({ids, mode, wholeBoard:whole}, base),
      proposalCount: r.proposals.size,
      editorProtocol: reviewCapabilities.editorProtocol,
      nextOffset:context?context.nextOffset:items.length>offset+20?offset+20:undefined,
      outline: context?.outline??allowed.map((e) => ({
        id: e.id,
        name: e.name,
        type: e.type,
        role: e.role,
        locked: e.locked || !e.editable,
        visible: e.visible,
        children: e.children?.filter(c=>tree.get(c.id)?.visible).map((c) => c.id),
        text: e.text?.slice(0, 80),
      })),
      layers: context?.layers??items.slice(offset, offset+20).map(({ src, rawSource,children, brushMask, text, program, portrait, ...e }) => ({
        ...e,
        portrait: portrait && {
          ...portrait,
          face: undefined,
          strokes: undefined,
          hasFace: !!portrait.face,
          strokeCount: portrait.strokes?.length ?? 0,
        },
        text: text?.slice(0, 500),
        mask: !!brushMask,
        children: children?.filter(c=>tree.get(c.id)?.visible).map((c) => c.id),
      })),
    };
  }
  const invokeRef=useRef(invoke);
  useLayoutEffect(()=>{invokeRef.current=invoke;});
  useLayoutEffect(() => {
    if (!channel) return;
    const ws = channel;
    socket.current = ws;
    ws.onmessage = async (e) => {
      if (ws !== socket.current) return;
      let msg;
      try {
        msg = JSON.parse(e.data);
      } catch {
        disconnectMcp('本机服务返回异常');
        return;
      }
      if(msg?.desktop){desktopUpdate(ws,msg);return;}
      if (msg?.dispatchReceipt) {
        const r=round.current, state=msg.dispatchReceipt.state;
        if(r && (state==='recovering'||r.id===msg.dispatchReceipt.reviewId&&['cancelled','cancelling','timeout','interrupted','failed','finished'].includes(state))){
          const final=r.finalKey && r.proposals.get(r.finalKey);
          if(state==='finished' && final && !('raw' in current.current))current.current.onChoices([final]);
          r.finalKey=undefined;
          if(r.pendingAccess)expireAccess(r,r.pendingAccess);
          if(state==='recovering'||state==='interrupted'){
            r.interrupted=true;
            r.toolConsent=false;
            r.originalId=undefined;
            r.generation.cancel();
            grantGeneration(false);
            setAccessExpired(false);
            if(r.board && !('raw' in current.current)){
              r.board={...r.board,scope:{...r.board.scope,originalId:undefined}};
              current.current.onScope(r.board);
            }
          }
          if(policy.end(r.id))refreshPolicy(n=>n+1);
        }
        dispatch.receive(ws,msg.dispatchReceipt,r?.id);
        return;
      }
      if (msg?.fillReply) {
        if (pendingFill.current?.id === msg.fillReply) pendingFill.current?.finish(msg);
        return;
      }
      if (msg?.cancel) {
        const r=round.current;
        if(r?.pendingAccess && r.pendingAccess.callId===msg.cancel)expireAccess(r,r.pendingAccess);
        const set=cancelled.current;
        if(set.size>100)set.clear();
        set.add(msg.cancel);
        if (waiter.current?.id === msg.cancel) waiter.current?.finish({ waiting: true });
        return;
      }
      const result: Result = await invokeRef.current(msg, ws).catch((err) => ({ error: message(err) }));
      if(cancelled.current.delete(msg.id))return;
      const data = JSON.stringify({ id: msg.id, result: ws === socket.current ? result : { error: '已离开当前画稿' } });
      ws.send(
        new Blob([data]).size < (result.previewMime==='image/png'?10_000_000:3_900_000)
          ? data
          : JSON.stringify({ id: msg.id, result: { error: '选区数据过大，请缩小选区' } }),
      );
    };
    return () => {
      clear();
      releaseProjectAssets();
      socket.current = null;
      standby(ws);
      image.current = undefined;
      waiter.current?.finish({ error: '已离开当前画稿' });
      const fill = pendingFill.current;
      if (fill) {
        ws.send(JSON.stringify({ fill: { id: fill.id, cancel: true } }));
        fill.finish({ error: '已离开画稿或断开连接' });
      }
    };
  }, [channel]);
  return {
    prepareBoard, policy, choose, ownsChange,
    restore(){
      const state=useEditor.getState();
      if(!policy.canRestore(state.present,state.revision)||committing.current)return;
      choose('review');
      const before=policy.checkpoint!.before;
      state.commit(before,undefined,before);
      policy.checkpoint=undefined;
    },
    dispatch,probe,jobStatus,granted,grantGeneration,access,accessExpired,answerAccess,received,
    cancelGeneration:()=>{const job=round.current?.generation;job?.cancel();setJobStatus(job?.status());},
    preferPopup,
    persistent,
    bridgeVersion,
    client,
    taskReferences,
    fillProviders,
    sendFill,
    verifyActive:(s:BoardSession)=>{
      const r=round.current,ctx=current.current;
      if(!r||r.board!==s||'raw' in ctx||channel!==socket.current)throw Error('本轮已失效，请重新读取');
      checkBoard(r,ctx);
      return r.assets;
    },
    connect: connectMcp,
    disconnect: disconnectMcp,
    clear,
    start,
    revise,
    notice,
    state,
    waiting,
    connected: state === 'connected',
  };
}
