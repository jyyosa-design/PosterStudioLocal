import {useCallback,useEffect,useRef,useState} from 'react';
import {parseDesign,type DesignDocument,type Project,type User} from '@poster/design-schema';
import {useEditor} from '../stores/editorStore';
import {api,body,message,ApiError,isLocalWorkspace} from '../services/api';
import {posterThumbnail} from '../canvas/PosterCanvas';
import {createRecoveryRepository} from '../recovery/recovery-core';
import {recoveryBackends,writeRecoveryNow} from '../recovery/browser-storage';
import type {RecoveryRecord} from '../recovery/contract';
import {startProjectVersionMonitor,type ProjectVersionInfo} from './project-version-monitor';
export type SaveState='saved'|'dirty'|'saving'|'error'|'conflict'|'recovery';
const signature=(design:DesignDocument,name:string)=>JSON.stringify({design,name:name.trim()||'未命名海报'});
let initialized:ReturnType<typeof createRecoveryRepository>|undefined;
export function useProject(id:string,user:User){
 const repository=initialized??=createRecoveryRepository(recoveryBackends());
 const [project,setProject]=useState<Project|null>(null),[name,setNameState]=useState('');
 const [status,setStatus]=useState<SaveState>('saved'),[error,setError]=useState(''),[loading,setLoading]=useState(true);
 const [previewWarning,setPreviewWarning]=useState('');
 const [externalUpdate,setExternalUpdate]=useState<ProjectVersionInfo|null>(null);
 const [recoveryWarning,setRecoveryWarning]=useState(''),[recoveries,setRecoveries]=useState<RecoveryRecord[]>([]),[latest,setLatest]=useState<Project|null>(null);
 const server=useRef<Project|null>(null),title=useRef(''),saved=useRef(''),draft=useRef<RecoveryRecord|null>(null),source=useRef<RecoveryRecord|null>(null);
 const pending=useRef<Promise<boolean>|null>(null),blocked=useRef(false),alive=useRef(true),generation=useRef(0),tabId=useRef(crypto.randomUUID());
 const revision=useEditor(s=>s.revision);
 const refreshRecoveries=useCallback(async()=>{const result=await repository.list(user.id,id);if(alive.current){setRecoveries(result.records);if(result.errors.length)setRecoveryWarning('部分恢复存储读取失败，请保留页面并下载恢复稿。');}return result.records;},[id,user.id]);
 const capture=useCallback(()=>{
  if(!server.current||server.current.id!==id||signature(useEditor.getState().present,title.current)===saved.current)return null;
  if(draft.current&&signature(draft.current.design,draft.current.name)===signature(useEditor.getState().present,title.current))return structuredClone(draft.current);
  const now=Math.max(Date.now(),(draft.current?.updatedAt??0)+1);
  const record:RecoveryRecord={schema:2,id:draft.current?.id??crypto.randomUUID(),userId:user.id,projectId:id,tabId:tabId.current,baseVersion:draft.current?.baseVersion??server.current.version,name:title.current.trim()||'未命名海报',design:structuredClone(useEditor.getState().present),createdAt:draft.current?.createdAt??now,updatedAt:now};draft.current=record;return structuredClone(record);
 },[id,user.id]);
 const persist=useCallback(async(record:RecoveryRecord|null)=>{
  if(!record)return true;
  try{const receipt=await repository.put(record);if(alive.current)setRecoveryWarning(receipt.durable?(receipt.errors.length?'部分恢复存储不可用，已保存到可用存储。建议下载恢复稿备份。':''):'恢复稿暂时仅在此页面内存中；关闭页面前请下载恢复稿。');return receipt.durable;}
  catch(e){if(alive.current)setRecoveryWarning(`恢复稿保存失败：${message(e)}。请立即下载恢复稿。`);return false;}
 },[]);
 const dirty=()=>!!server.current&&signature(useEditor.getState().present,title.current)!==saved.current;
 // Undo followed by redo can bring the canvas back to the saved revision
 // without another write. Retire only this tab's intermediate autosave.
 const settledRecords=useCallback(async()=>{
  const transient=draft.current;
  if(transient&&transient.tabId===tabId.current&&transient.projectId===id&&transient.userId===user.id&&
     !dirty()&&!blocked.current&&!pending.current&&!source.current&&transient.baseVersion===server.current?.version){
   const ack=await repository.remove(user.id,id,transient.id,transient.updatedAt);
   if(ack.removed&&draft.current===transient)draft.current=null;
  }
  return refreshRecoveries();
 },[id,user.id,refreshRecoveries,repository]);
 function displaySaved(records:RecoveryRecord[]){if(dirty()){if(!blocked.current)setStatus('dirty');return;}setStatus(records.length?'recovery':'saved');}
 function applyServer(next:Project){setExternalUpdate(null);const design=parseDesign(next.design);server.current={...next,design};saved.current=signature(design,next.name);title.current=next.name;draft.current=null;source.current=null;setNameState(next.name);setProject({...next,design});useEditor.getState().reset(design);blocked.current=false;setError('');}
 const load=useCallback(async()=>{
  const wasBlocked=blocked.current;blocked.current=true;const current=++generation.current;setLoading(true);
  if(!await persist(capture())){blocked.current=wasBlocked;setLoading(false);setError('无法持久保存恢复稿。请先下载恢复稿，当前设计保持不变。');return;}
  if(pending.current)await pending.current;if(!alive.current||current!==generation.current)return;
  try{const fetched=await api<Project>(`/projects/${id}`);if(!alive.current||current!==generation.current)return;applyServer(fetched);setLatest(fetched);displaySaved(await refreshRecoveries());}
  catch(e){if(alive.current&&current===generation.current){blocked.current=wasBlocked;setError(message(e));setStatus('error');}}
  finally{if(alive.current&&current===generation.current)setLoading(false);}
 },[id,capture,persist,refreshRecoveries]);
 useEffect(()=>{alive.current=true;void load();return()=>{const record=capture();if(record){try{writeRecoveryNow(record);}catch{}void persist(record);}alive.current=false;generation.current++;blocked.current=true;};},[load]);
 const inspectLatest=useCallback(async()=>{try{const next=await api<Project>(`/projects/${id}`);if(alive.current)setLatest(next);return next;}catch(e){if(alive.current)setError(`读取最新版本失败：${message(e)}`);return null;}},[id]);
 const save=useCallback(():Promise<boolean>=>{
  const write=useEditor.getState().programWrite;
  if(write)return write.then(ok=>ok&&save());
  if(pending.current)return pending.current;
  if(blocked.current||!server.current)return Promise.resolve(false);
  if(!dirty())return settledRecords().then(rows=>{if(alive.current)displaySaved(rows);return true;});
  const current=generation.current;
  const run=async()=>{
   try{
    while(alive.current&&current===generation.current&&!blocked.current&&server.current){
     const record=capture();if(!record)break;setStatus('saving');await persist(record);
     const design=structuredClone(record.design),nextName=record.name,sig=signature(design,nextName);
     let thumbnail:string|undefined;try{thumbnail=await posterThumbnail(design);if(alive.current)setPreviewWarning('');}catch(e){if(alive.current)setPreviewWarning(`设计数据可正常保存，缩略图暂未更新：${message(e)}`);}if(!alive.current||current!==generation.current||blocked.current)return false;
     const next=await api<Project>(`/projects/${id}`,{method:'PUT',body:body({design,name:nextName,folder:server.current.folder,thumbnail,version:server.current.version})});
     if(!alive.current||current!==generation.current)return false;
     server.current=next;saved.current=sig;setProject(next);setLatest(next);setError('');
     if(signature(useEditor.getState().present,title.current)===sig){
      const ack=await repository.remove(user.id,id,record.id,record.updatedAt);
      if(!ack.removed)setRecoveryWarning('项目已保存，但部分本地恢复存储未能清理；恢复稿仍保留。');
      if(source.current&&signature(source.current.design,source.current.name)===sig){const sourceAck=await repository.remove(user.id,id,source.current.id,source.current.updatedAt);if(!sourceAck.removed)setRecoveryWarning('项目已保存，原恢复稿仍保留。');}
      draft.current=ack.removed?null:{...record,baseVersion:next.version};source.current=null;break;
     }
     // A newer local edit belongs to the newly acknowledged server base, but is not acknowledged itself.
     if(draft.current)draft.current={...draft.current,baseVersion:next.version};await persist(capture());
    }
    if(alive.current&&current===generation.current)displaySaved(await refreshRecoveries());return alive.current&&current===generation.current&&!dirty();
   }catch(e){
    if(!alive.current||current!==generation.current)return false;
    await persist(capture());
    if(e instanceof ApiError&&e.status===409){blocked.current=true;setStatus('conflict');setError('此设计已有新版本。你的修改已保留，请查看最新版本或另存副本。');void inspectLatest();}
    else{setStatus('error');setError(`保存失败：${message(e)}，未保存修改仍保留。`);}
    void refreshRecoveries();return false;
   }finally{pending.current=null;}
  };const task=run();pending.current=task;return task;
 },[id,user.id,capture,persist,refreshRecoveries,inspectLatest,settledRecords]);
 useEffect(()=>{
  if(!server.current||loading)return;
  if(!dirty()){if(!blocked.current&&!pending.current)void settledRecords().then(displaySaved);return;}
  void persist(capture());if(!blocked.current&&!pending.current)setStatus('dirty');
  const timer=window.setTimeout(()=>{if(!blocked.current)void save();},1200);return()=>clearTimeout(timer);
 },[revision,name,loading,save,capture,persist,refreshRecoveries,settledRecords]);
 useEffect(()=>{
  if(loading||!project||project.id!==id)return;
  return startProjectVersionMonitor({
   currentVersion:()=>server.current?.id===id?server.current.version:null,
   fetchVersion:async signal=>{
    const metadata=await api<ProjectVersionInfo>(`/projects/${id}/version`,{signal});
    // A server write can be acknowledged after its metadata response reaches this tab.
    // Wait for our own save before deciding whether the version came from outside.
    if(pending.current)await pending.current;
    return metadata;
   },
   onNewVersion:async info=>{
    if(!alive.current||!server.current||info.version<=server.current.version)return;
    // Only refresh an idle, clean studio view. Recheck after the network round-trip.
    const idle=()=>!isLocalWorkspace()&&!blocked.current&&!pending.current&&!dirty()&&!draft.current&&
     !document.querySelector('dialog[open],.assistant-panel[data-reviewing],input:focus,textarea:focus,[contenteditable=true]:focus,.canvas-workspace :active')&&
     !useEditor.getState().programWrite&&!useEditor.getState().programPreview&&!useEditor.getState().menu&&useEditor.getState().sliderRevision===undefined;
    if(idle()){
     const start=generation.current,base=server.current;
     const next=await api<Project>('/projects/'+id).catch(()=>null);
     if(!alive.current||generation.current!==start||server.current!==base)return;
     if(next&&next.version>=info.version&&idle()){
      const {selected,groupChild}=useEditor.getState();
      applyServer(next);setLatest(next);useEditor.getState().select(selected,groupChild??undefined);
      displaySaved(await refreshRecoveries());return;
     }
    }
    const record=capture();blocked.current=true;
    setExternalUpdate(info);setStatus('conflict');
    setError(`其他窗口或工作室已更新此项目（最新 v${info.version}）。自动保存已暂停，${record?'当前修改会保留为恢复稿。':'当前画布保持不变。'}请查看或重新加载最新版本。`);
    await persist(record);await refreshRecoveries();
   }
  });
 },[id,loading,project?.id,capture,persist,refreshRecoveries]);
 useEffect(()=>{
  const protect=(e:BeforeUnloadEvent)=>{if(dirty()){const record=capture();if(record)try{writeRecoveryNow(record);}catch{}e.preventDefault();e.returnValue='';}};
  const online=()=>{if(dirty()&&!blocked.current)void save();};
  window.addEventListener('beforeunload',protect);window.addEventListener('online',online);
  return()=>{window.removeEventListener('beforeunload',protect);window.removeEventListener('online',online);};
 },[capture,save]);
 function setName(next:string){title.current=next;setNameState(next);}
 async function restoreRecovery(record:RecoveryRecord){
  if(record.userId!==user.id||record.projectId!==id)return false;
  if(!await persist(capture())){setError('请先下载当前恢复稿，存储恢复前不能切换设计。');return false;}
  const wasBlocked=blocked.current;blocked.current=true;generation.current++;if(pending.current)await pending.current;
  const next=await inspectLatest();if(!next){blocked.current=wasBlocked;return false;}
  const now=Date.now();source.current=structuredClone(record);draft.current={...structuredClone(record),id:crypto.randomUUID(),tabId:tabId.current,createdAt:now,updatedAt:now};
  server.current=next;saved.current=signature(next.design,next.name);title.current=record.name;setNameState(record.name);setProject(next);useEditor.getState().reset(record.design);
  blocked.current=record.baseVersion!==next.version;setStatus(blocked.current?'conflict':'recovery');setError(blocked.current?'恢复稿基于旧版本，自动保存已暂停。请另存副本或保留恢复稿。':'已恢复本地设计，等待安全保存。');await persist(capture());await refreshRecoveries();return true;
 }
 async function discardRecovery(record:RecoveryRecord){
  if(record.userId!==user.id||record.projectId!==id)return false;
  const isCurrent=record.id===draft.current?.id;
  const wasBlocked=blocked.current;
  if(isCurrent){blocked.current=true;generation.current++;if(pending.current)await pending.current;}
  const next=isCurrent?await inspectLatest():null;if(isCurrent&&!next){blocked.current=wasBlocked;return false;}
  const result=await repository.remove(user.id,id,record.id,record.updatedAt);
  if(!result.removed){blocked.current=wasBlocked;setRecoveryWarning('恢复稿已更新或存储不可用，未能删除。请刷新恢复稿列表后重试。');await refreshRecoveries();return false;}
  if(isCurrent&&next)applyServer(next);displaySaved(await refreshRecoveries());return true;
 }
 async function adopt(next:Project){await persist(capture());generation.current++;applyServer(next);setLatest(next);displaySaved(await refreshRecoveries());}
 async function saveCopy(){const design=structuredClone(useEditor.getState().present);await persist(capture());let thumbnail:string|undefined;try{thumbnail=await posterThumbnail(design);}catch{}return api<Project>('/projects',{method:'POST',body:body({...(user.role==='editor'?{sourceProjectId:id,sourceVersion:draft.current?.baseVersion??server.current?.version}:{}),name:`${title.current}（副本）`.slice(0,200),folder:server.current?.folder??'',design,thumbnail})});}
 async function keepMine(){await persist(capture());await refreshRecoveries();}
 async function importRecovery(file:File){if(file.size>10*1024*1024)throw Error('恢复稿不能超过 10 MB');const value=JSON.parse(await file.text()) as RecoveryRecord;if(value.userId!==user.id||value.projectId!==id)throw Error('这份恢复稿不属于当前账号或项目');const now=Date.now();await persist({...value,id:crypto.randomUUID(),tabId:tabId.current,createdAt:now,updatedAt:now});await refreshRecoveries();}
 function downloadRecovery(selected?:RecoveryRecord){const now=Date.now();const record=selected??capture()??{schema:2,id:crypto.randomUUID(),tabId:tabId.current,name:title.current.trim()||'未命名海报',design:useEditor.getState().present,baseVersion:server.current?.version??1,userId:user.id,projectId:id,createdAt:now,updatedAt:now};const blob=new Blob([JSON.stringify(record,null,2)],{type:'application/json'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='海报恢复稿.json';a.click();window.setTimeout(()=>URL.revokeObjectURL(url),10000);}
 return {savedProject:()=>server.current,project,name,setName,status,error,setError,loading,save,load,adopt,saveCopy,latest,inspectLatest,recoveries,refreshRecoveries,restoreRecovery,discardRecovery,keepMine,downloadRecovery,importRecovery,recoveryWarning,previewWarning,externalUpdate};
}
