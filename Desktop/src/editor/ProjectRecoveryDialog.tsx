import {useState} from 'react';
import {Dialog,ErrorBox,Empty,Spinner,date} from '../components/ui';
import {TemplatePreview} from '../components/TemplatePreview';
import {message} from '../services/api';
import type {useProject} from './useProject';

export function ProjectRecoveryDialog({project,onClose}:{project:ReturnType<typeof useProject>;onClose:()=>void}){
 const [selected,setSelected]=useState('server');
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[armed,setArmed]=useState('');
 const record=project.recoveries.find(r=>r.id===selected);
 const design=selected==='server'?project.latest?.design:record?.design;
 async function run(action:()=>Promise<unknown>){setBusy(true);setError('');try{await action();}catch(e){setError(message(e));}finally{setBusy(false);}}
 return <Dialog title="项目版本与本地恢复稿" wide onClose={()=>!busy&&onClose()}>
  <p className="hint">重新加载项目会保留恢复稿。恢复旧基准版本的稿件后，自动保存会暂停，可另存新项目。</p>
  <div className="history-layout">
   <div className="version-list">
    <button className={selected==='server'?'active':''} onClick={()=>{setSelected('server');setArmed('');void run(()=>project.inspectLatest());}}>已保存版本 {project.latest?`v${project.latest.version}`:''}</button>
    {project.recoveries.map(r=><button key={r.id} className={selected===r.id?'active':''} onClick={()=>{setSelected(r.id);setArmed('');}}><span><b>{r.name}</b><small>基于 v{r.baseVersion} · {date(new Date(r.updatedAt).toISOString())}</small></span></button>)}
    {!project.recoveries.length&&<Empty>没有本地恢复稿</Empty>}
   </div>
   <div className="version-preview">{design?<TemplatePreview design={design}/>:<Empty>选择版本以预览</Empty>}</div>
  </div>
  <ErrorBox error={error||project.recoveryWarning}/>
  {record&&<p className="hint">恢复稿属于当前账号与项目，仅在本地保留；请单独备份未保存的修改。</p>}
  {record&&armed===record.id&&<p role="alert" className="error">此操作会永久删除选中的本地恢复稿，无法撤销。请先下载备份。</p>}
  <footer className="recovery-actions">
   <label className="recovery-import">导入恢复稿<input type="file" accept=".json,application/json" disabled={busy} onChange={e=>{const f=e.target.files?.[0];if(f)void run(()=>project.importRecovery(f));e.target.value='';}}/></label>
   <button disabled={busy} onClick={onClose}>关闭</button>
   {record&&<><button disabled={busy} onClick={()=>project.downloadRecovery(record)}>下载此稿</button>
    {armed===record.id?<button disabled={busy} onClick={()=>{if(confirm('再次确认：永久放弃这份恢复稿？项目已保存版本不会删除。'))void run(async()=>{if(await project.discardRecovery(record)){setSelected('server');setArmed('');}});}}>确认永久放弃</button>:<button disabled={busy} onClick={()=>setArmed(record.id)}>放弃本地修改</button>}
    <button className="primary" disabled={busy} onClick={()=>void run(async()=>{if(await project.restoreRecovery(record))onClose();})}>{busy?<Spinner/>:'恢复此稿'}</button></>}
  </footer>
 </Dialog>;
}
