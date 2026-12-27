import {directory} from '../services/directory';
import type {RecoveryBackend,RecoveryRecord} from './contract';
const prefix=()=>directory?'poster-directory-recovery:'+directory.marker.account+':'+directory.marker.id+':':'poster-recovery-v2:';
const legacy=new Map<string,{key:string;raw:string}>();
function local(){return window.localStorage;}
export function writeRecoveryNow(record:RecoveryRecord){local().setItem(prefix()+record.id,JSON.stringify(record));}
const localBackend:RecoveryBackend={
 name:'本地恢复存储',
 async readAll(){
  const storage=local(),rows:string[]=[];
  for(let i=0;i<storage.length;i++){
   const key=storage.key(i);if(!key)continue;const raw=storage.getItem(key);if(raw===null)continue;
   if(key.startsWith(prefix())){rows.push(raw);continue;}
   if(directory)continue;
   const match=key.match(/^poster-draft:([^:]+):([^:]+)$/);if(!match)continue;
   try{const old=JSON.parse(raw);const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(key+'|'+raw));const id='legacy-'+Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
    const record={schema:2,id,userId:match[1],projectId:match[2],tabId:'legacy',baseVersion:old.version,name:old.name,design:old.design,createdAt:0,updatedAt:0};legacy.set(id,{key,raw});rows.push(JSON.stringify(record));
   }catch{rows.push(raw);}
  }
  return rows;
 },
 async put(id,raw){local().setItem(prefix()+id,raw);},
 async remove(id){const storage=local();storage.removeItem(prefix()+id);const old=legacy.get(id);if(old&&storage.getItem(old.key)===old.raw){storage.removeItem(old.key);legacy.delete(id);}},
};
let opening:Promise<IDBDatabase>|undefined;
function open(){
 if(opening)return opening;
 opening=new Promise<IDBDatabase>((resolve,reject)=>{
  let settled=false;const request=indexedDB.open('poster-project-recovery',1);
  const timer=window.setTimeout(()=>{settled=true;reject(Error('恢复数据库暂不可用'));},4000);
  request.onupgradeneeded=()=>{const db=request.result;if(!db.objectStoreNames.contains('records'))db.createObjectStore('records',{keyPath:'id'});};
  request.onerror=()=>{clearTimeout(timer);reject(request.error??Error('恢复数据库打开失败'));};
  request.onsuccess=()=>{clearTimeout(timer);const db=request.result;if(settled){db.close();return;}db.onversionchange=()=>{db.close();opening=undefined;};resolve(db);};
 }).catch(error=>{opening=undefined;throw error;});return opening;
}
async function operation<T>(mode:IDBTransactionMode,run:(store:IDBObjectStore)=>IDBRequest<T>):Promise<T>{
 const db=await open();return new Promise<T>((resolve,reject)=>{const tx=db.transaction('records',mode);let value:T;let request:IDBRequest<T>;
  const timer=window.setTimeout(()=>{try{tx.abort();}catch{}reject(Error('恢复数据库操作超时'));},4000);
  try{request=run(tx.objectStore('records'));request.onsuccess=()=>{value=request.result;};}catch(error){clearTimeout(timer);try{tx.abort();}catch{}reject(error);return;}
  tx.oncomplete=()=>{clearTimeout(timer);resolve(value);};tx.onerror=()=>{clearTimeout(timer);reject(tx.error??Error('恢复数据库操作失败'));};tx.onabort=()=>{clearTimeout(timer);reject(tx.error??Error('恢复数据库操作取消'));};
 });
}
const indexedBackend:RecoveryBackend={name:'备用恢复存储',async readAll(){const rows=await operation('readonly',store=>store.getAll());return rows.map((r:{raw:string})=>r.raw);},async put(id,raw){await operation('readwrite',store=>store.put({id,raw}));},async remove(id){await operation('readwrite',store=>store.delete(id));}};
export function recoveryBackends():RecoveryBackend[]{return directory?[localBackend,directory.recovery()]:[localBackend,indexedBackend];}
