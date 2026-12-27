import {parseDesign} from '@poster/design-schema';
import type {RecoveryBackend,RecoveryRecord,RecoveryRepository} from './contract';

function validate(value:unknown):RecoveryRecord{
 const r=value as RecoveryRecord;
 if(!r||typeof r!=='object'||r.schema!==2)throw Error('恢复稿格式不正确');
 for(const key of ['id','userId','projectId','tabId'] as const)if(typeof r[key]!=='string'||!r[key].trim()||r[key].length>100)throw Error('恢复稿标识不正确');
 if(typeof r.name!=='string'||!r.name.trim()||r.name.length>200)throw Error('恢复稿名称不正确');
 if(!Number.isSafeInteger(r.baseVersion)||r.baseVersion<1||!Number.isSafeInteger(r.createdAt)||r.createdAt<0||!Number.isSafeInteger(r.updatedAt)||r.updatedAt<r.createdAt)throw Error('恢复稿版本或时间不正确');
 return structuredClone({schema:2,id:r.id,userId:r.userId,projectId:r.projectId,tabId:r.tabId,baseVersion:r.baseVersion,name:r.name,design:parseDesign(r.design),createdAt:r.createdAt,updatedAt:r.updatedAt});
}

/** Acknowledgements only remove the exact edit they saved. Reading never deletes bytes. */
export function createRecoveryRepository(backends:RecoveryBackend[]):RecoveryRepository{
 const memory=new Map<string,RecoveryRecord>();
 let tail=Promise.resolve();
 function serial<T>(run:()=>Promise<T>):Promise<T>{const next=tail.then(run);tail=next.then(()=>{},()=>{});return next;}
 const owner=(a:RecoveryRecord,b:RecoveryRecord)=>a.userId===b.userId&&a.projectId===b.projectId;
 async function read(){
  const errors:string[]=[];
  for(const backend of backends){
   let raws:string[];
   try{raws=await backend.readAll();}catch{errors.push(`${backend.name}读取失败`);continue;}
   for(const raw of raws){
    let r:RecoveryRecord;
    try{r=validate(JSON.parse(raw));}catch{errors.push(`${backend.name}包含无法读取的恢复稿，原数据仍保留`);continue;}
    const current=memory.get(r.id);
    if(current&&!owner(current,r)){errors.push('恢复稿标识发生归属冲突，原数据仍保留');continue;}
    if(!current||current.updatedAt<r.updatedAt)memory.set(r.id,r);
   }
  }
  return errors;
 }
 return {
  put(input){return serial(async()=>{
   const record=validate(input),errors=await read(),current=memory.get(record.id);
   if(current&&!owner(current,record))throw Error('恢复稿不属于当前账号或项目');
   const newest=current&&current.updatedAt>record.updatedAt?current:record;
   memory.set(newest.id,structuredClone(newest));
   const raw=JSON.stringify(newest);let durable=false;
   for(const backend of backends)try{await backend.put(newest.id,raw);durable=true;}catch{errors.push(`${backend.name}写入失败`);}
   return {durable,errors};
  });},
  list(userId,projectId){return serial(async()=>{const errors=await read();return {records:[...memory.values()].filter(r=>r.userId===userId&&r.projectId===projectId).sort((a,b)=>b.updatedAt-a.updatedAt).map(r=>structuredClone(r)),errors};});},
  remove(userId,projectId,id,expectedUpdatedAt){return serial(async()=>{
   const errors=await read(),record=memory.get(id);
   if(!record||record.userId!==userId||record.projectId!==projectId||(expectedUpdatedAt!==undefined&&record.updatedAt!==expectedUpdatedAt))return {removed:false,errors};
   // Unknown backend contents might contain a later edit. Refuse to acknowledge it blindly.
   if(errors.length)return {removed:false,errors};
   let failed=false;
   for(const backend of backends)try{await backend.remove(id);}catch{failed=true;errors.push(`${backend.name}删除失败，恢复稿仍保留`);}
   if(failed){for(const backend of backends)try{await backend.put(id,JSON.stringify(record));}catch{}return {removed:false,errors};}
   memory.delete(id);return {removed:true,errors};
  });},
 };
}
