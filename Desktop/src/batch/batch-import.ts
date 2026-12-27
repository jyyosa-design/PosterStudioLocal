// The external editor runs from a blob URL. Inline this worker so it also starts offline.
import BatchImportWorker from './batch-import.worker?worker&inline';
import type {BatchTable} from '@poster/design-schema';
import {BATCH_LIMITS} from '@poster/design-schema';

type WorkerResponse={ok:true;table:BatchTable}|{ok:false;message:string};
type ImportKind='csv'|'xlsx';

const WORKER_TIMEOUT_MS=20_000;

function detectKind(name:string):ImportKind{
  const lower=name.toLowerCase();
  if(lower.endsWith('.csv'))return 'csv';
  if(lower.endsWith('.xlsx'))return 'xlsx';
  throw new Error('仅支持 .csv 或 .xlsx 文件');
}

function assertFile(file:File):void{
  if(!file||typeof file.size!=='number'){
    throw new Error('导入数据无效');
  }
  const name=typeof file.name==='string'?file.name:'';
  if(name==='')throw new Error('文件名为空');
  detectKind(name);
  if(file.size===0)throw new Error('文件为空');
  if(file.size>BATCH_LIMITS.inputBytes)throw new Error('文件超过 4MB 限制');
}

/**
 * Import a .csv / .xlsx batch file into a BatchTable.
 * Parsing runs in a module Worker (xlsx unzip stays off the UI thread).
 * Timeout is 20s; abort/timeout/error always terminate the worker.
 */
export async function importBatchFile(file:File,signal?:AbortSignal):Promise<BatchTable>{
  if(signal?.aborted)throw new Error('导入已取消');
  assertFile(file);
  const kind=detectKind(file.name);
  let buffer:ArrayBuffer;
  try{
    buffer=await file.arrayBuffer();
  }catch{
    throw new Error('无法读取文件内容');
  }
  if(signal?.aborted)throw new Error('导入已取消');
  if(buffer.byteLength===0)throw new Error('文件为空');
  if(buffer.byteLength>BATCH_LIMITS.inputBytes)throw new Error('文件超过 4MB 限制');

  return new Promise<BatchTable>((resolve,reject)=>{
    let worker:Worker|null=null;
    let settled=false;
    let timer:ReturnType<typeof setTimeout>|null=null;

    function onAbort():void{fail('导入已取消');}
    function cleanup():void{
      if(timer!==null){
        clearTimeout(timer);
        timer=null;
      }
      if(worker!==null){
        worker.terminate();
        worker=null;
      }
      if(signal)signal.removeEventListener('abort',onAbort);
    }
    function fail(message:string):void{
      if(settled)return;
      settled=true;
      cleanup();
      reject(new Error(message));
    }
    function succeed(table:BatchTable):void{
      if(settled)return;
      settled=true;
      cleanup();
      resolve(table);
    }

    try{
      worker=new BatchImportWorker();
    }catch{
      reject(new Error('无法启动导入工作线程'));
      return;
    }

    timer=setTimeout(()=>fail('导入超时（20 秒）'),WORKER_TIMEOUT_MS);
    if(signal)signal.addEventListener('abort',onAbort);

    worker.onmessage=(ev:MessageEvent<WorkerResponse>)=>{
      const data=ev.data;
      if(data&&data.ok===true&&data.table&&Array.isArray(data.table.columns)&&Array.isArray(data.table.rows)){
        succeed(data.table);
        return;
      }
      if(data&&data.ok===false&&typeof data.message==='string'){
        fail(data.message);
        return;
      }
      fail('导入工作线程返回了无法识别的结果');
    };
    worker.onerror=()=>{
      fail('导入工作线程运行失败');
    };
    worker.onmessageerror=()=>{
      fail('导入工作线程通信失败');
    };

    try{
      worker.postMessage({kind,buffer},[buffer]);
    }catch{
      fail('无法向导入工作线程发送数据');
    }
  });
}
