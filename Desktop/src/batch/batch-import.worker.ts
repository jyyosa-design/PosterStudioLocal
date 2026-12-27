import {readSheet} from 'read-excel-file/web-worker';
import {Unzip,UnzipInflate,zipSync} from 'fflate';
import type {BatchTable} from '@poster/design-schema';
import {BATCH_LIMITS} from '@poster/design-schema';
import {parseCsv,tableFromCells} from './batch-data';

type WorkerRequest={kind:'csv'|'xlsx';buffer:ArrayBuffer};
type WorkerResponse={ok:true;table:BatchTable}|{ok:false;message:string};

type WorkerScope={
  onmessage:((ev:MessageEvent<WorkerRequest>)=>void)|null;
  postMessage:(message:WorkerResponse)=>void;
};

const scope=globalThis as unknown as WorkerScope;

const XLSX_PUSH_CHUNK=1024;
const XLSX_MAX_FILES=512;
const XLSX_MAX_SINGLE_XML=8*1024*1024;
const XLSX_MAX_TOTAL_XML=16*1024*1024;

function concatChunks(chunks:Uint8Array[],total:number):Uint8Array{
  if(chunks.length===1&&chunks[0].length===total)return chunks[0];
  const out=new Uint8Array(total);
  let off=0;
  for(const chunk of chunks){
    out.set(chunk,off);
    off+=chunk.length;
  }
  return out;
}

function decodeXmlText(bytes:Uint8Array):string{
  if(bytes.length>=4&&bytes[0]===0x3c&&bytes[1]===0&&bytes[3]===0)return new TextDecoder('utf-16le',{fatal:true}).decode(bytes);
  if(bytes.length>=4&&bytes[0]===0&&bytes[1]===0x3c&&bytes[2]===0)return new TextDecoder('utf-16be',{fatal:true}).decode(bytes);
  if(bytes.length>=2&&bytes[0]===0xFF&&bytes[1]===0xFE){
    return new TextDecoder('utf-16le').decode(bytes);
  }
  if(bytes.length>=2&&bytes[0]===0xFE&&bytes[1]===0xFF){
    return new TextDecoder('utf-16be').decode(bytes);
  }
  return new TextDecoder('utf-8').decode(bytes);
}

function hasForbiddenXml(text:string):boolean{
  return /<!DOCTYPE/i.test(text)||/<!ENTITY/i.test(text);
}

function assertSafeZipEntryName(name:string):void{
  if(typeof name!=='string'||name.length===0)throw new Error('ZIP 含空文件名');
  if(name.includes('\0'))throw new Error('ZIP 含非法文件名');
  if(name.includes('\\'))throw new Error('ZIP 含反斜杠路径');
  if(name.startsWith('/'))throw new Error('ZIP 含绝对路径');
  if(/^[a-zA-Z]:/.test(name))throw new Error('ZIP 含绝对路径');
  const segments=name.split('/');
  if(segments.some(seg=>seg==='..'))throw new Error('ZIP 含目录穿越路径');
  if(name.endsWith('/.')||name==='.')throw new Error('ZIP 含非法文件名');
}

function isCollectableXmlPath(name:string):boolean{
  return name.endsWith('.xml')||name.endsWith('.rels');
}

/**
 * Streaming unzip safety gate. Collects only XML/.rels entries, counts real
 * decompressed bytes (never trusts ZIP headers), rejects traversal/DTD bombs.
 */
function extractSafeXmlFiles(input:Uint8Array):Record<string,Uint8Array>{
  if(input.length===0)throw new Error('文件为空');
  if(input.length<22||input[0]!==0x50||input[1]!==0x4B){
    throw new Error('文件不是有效的 XLSX/ZIP 格式');
  }
  const files:Record<string,Uint8Array>=Object.create(null) as Record<string,Uint8Array>;
  const seen=new Set<string>();
  let fileCount=0;
  let totalBytes=0;
  let failure:Error|null=null;
  const fail=(error:unknown):void=>{
    if(failure)return;
    failure=error instanceof Error?error:new Error(String(error));
  };

  const unzip=new Unzip((file)=>{
    if(failure)return;
    try{
      const name=file.name;
      assertSafeZipEntryName(name);
      if(seen.has(name))throw new Error(`ZIP 含重复路径：${name}`);
      seen.add(name);
      fileCount+=1;
      if(fileCount>XLSX_MAX_FILES)throw new Error('ZIP 文件数超过 512 限制');
      if(!isCollectableXmlPath(name))return;
      if(file.compression!==0&&file.compression!==8){
        throw new Error('ZIP 含不支持的压缩方式');
      }
      const chunks:Uint8Array[]=[];
      let fileSize=0;
      file.ondata=(err,data,final)=>{
        if(failure)return;
        if(err){
          fail(new Error('ZIP 解压失败或已损坏'));
          try{file.terminate();}catch{/* already dead */}
          return;
        }
        if(data&&data.length>0){
          fileSize+=data.length;
          totalBytes+=data.length;
          if(fileSize>XLSX_MAX_SINGLE_XML){
            fail(new Error('ZIP 内单个 XML 解压后超过 8MB'));
            try{file.terminate();}catch{/* already dead */}
            return;
          }
          if(totalBytes>XLSX_MAX_TOTAL_XML){
            fail(new Error('ZIP 内 XML 解压总量超过 16MB'));
            try{file.terminate();}catch{/* already dead */}
            return;
          }
          chunks.push(data);
        }
        if(final){
          const merged=concatChunks(chunks,fileSize);
          if(hasForbiddenXml(decodeXmlText(merged))){
            fail(new Error('XML 含 DTD/ENTITY 声明，已拒绝'));
            return;
          }
          Object.defineProperty(files,name,{
            value:merged,enumerable:true,writable:true,configurable:true
          });
        }
      };
      file.start();
    }catch(error){
      fail(error);
    }
  });
  unzip.register(UnzipInflate);
  try{
    for(let i=0;i<input.length;i+=XLSX_PUSH_CHUNK){
      if(failure)break;
      const end=Math.min(i+XLSX_PUSH_CHUNK,input.length);
      const chunk=input.subarray(i,end);
      if(chunk.length>XLSX_PUSH_CHUNK)throw new Error('内部错误：压缩输入分片超过 1024 字节');
      unzip.push(chunk,end>=input.length);
    }
  }catch(error){
    fail(error);
  }
  if(failure)throw failure;
  if(!files['xl/workbook.xml'])throw new Error('缺少 xl/workbook.xml');
  if(!files['xl/_rels/workbook.xml.rels'])throw new Error('缺少 xl/_rels/workbook.xml.rels');
  return files;
}

function repackSafeZip(files:Record<string,Uint8Array>):Uint8Array{
  const zippable:Record<string,Uint8Array>=Object.create(null) as Record<string,Uint8Array>;
  for(const name of Object.keys(files)){
    Object.defineProperty(zippable,name,{
      value:files[name],enumerable:true,writable:true,configurable:true
    });
  }
  return zipSync(zippable,{level:0});
}

function decodeCsvBuffer(buffer:ArrayBuffer):string{
  const bytes=new Uint8Array(buffer);
  if(bytes.length===0)throw new Error('文件为空');
  if(bytes.length>=3&&bytes[0]===0xEF&&bytes[1]===0xBB&&bytes[2]===0xBF){
    try{
      return new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(3));
    }catch{
      throw new Error('CSV 无法按 UTF-8 解码，请另存为 UTF-8 编码');
    }
  }
  if(bytes.length>=2&&bytes[0]===0xFF&&bytes[1]===0xFE){
    try{
      return new TextDecoder('utf-16le',{fatal:true}).decode(bytes);
    }catch{
      throw new Error('CSV 无法按 UTF-16LE 解码');
    }
  }
  if(bytes.length>=2&&bytes[0]===0xFE&&bytes[1]===0xFF){
    throw new Error('CSV 为 UTF-16BE 编码，仅支持 UTF-8 与带 BOM 的 UTF-16LE');
  }
  try{
    return new TextDecoder('utf-8',{fatal:true}).decode(bytes);
  }catch{
    throw new Error('CSV 无法按 UTF-8 解码，请另存为 UTF-8 编码');
  }
}

async function parseXlsxBuffer(buffer:ArrayBuffer):Promise<BatchTable>{
  const files=extractSafeXmlFiles(new Uint8Array(buffer));
  const safeZip=repackSafeZip(files);
  const blob=new Blob([new Uint8Array(safeZip)],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
  let cells:unknown[][];
  try{
    cells=(await readSheet(blob,1))as unknown as unknown[][];
  }catch(error){
    const message=error instanceof Error?error.message:String(error);
    throw new Error(`无法解析 Excel 工作表：${message}`);
  }
  return tableFromCells(cells);
}

async function handleRequest(request:WorkerRequest):Promise<BatchTable>{
  const {kind,buffer}=request;
  if(!buffer||typeof (buffer as ArrayBuffer).byteLength!=='number'){
    throw new Error('导入数据无效');
  }
  const bytes=new Uint8Array(buffer);
  if(bytes.length===0)throw new Error('文件为空');
  if(bytes.length>BATCH_LIMITS.inputBytes)throw new Error('文件超过 4MB 限制');
  if(kind==='csv')return parseCsv(decodeCsvBuffer(buffer));
  if(kind==='xlsx')return parseXlsxBuffer(buffer);
  throw new Error('仅支持 .csv 或 .xlsx 文件');
}

scope.onmessage=(ev)=>{
  void (async()=>{
    try{
      const table=await handleRequest(ev.data);
      scope.postMessage({ok:true,table});
    }catch(error){
      const message=error instanceof Error?error.message:String(error);
      scope.postMessage({ok:false,message});
    }
  })();
};
