import {
  type DesignDocument, type DesignElement, type Asset, type Project,
  migrateDesign, resolveSupportedFontFamily, workspaceFontFamilies, walkElements,
} from '@poster/design-schema';
import { localBlob } from './localWorkspace';
import { api, body, upload } from './api';

const magic='POSTER-1\n';
const maxHeader=48*1024*1024, maxItem=192*1024*1024, maxFile=1024**3;
const ref=(id:string)=>'/api/assets/'+id+'/file';
const layers=(d:DesignDocument)=>[d,...(d.boards??[])].flatMap(b=>walkElements(b.elements));

export async function packPoster(design:DesignDocument) {
  const inventory:{id:string;size:number}[]=[], parts:Blob[]=[];
  const ids=new Set<string>();
  for(const layer of layers(design)){
    if(layer.type==='image'&&!layer.assetId)throw Error('图片尚未保存，请先保存设计');
    for(const id of [layer.assetId,layer.brushMask?.assetId]){
      if(!id||ids.has(id))continue;
      const blob=await localBlob(ref(id));
      if(!blob.size||blob.size>maxItem)throw Error('素材大小超出工程文件限制');
      ids.add(id);
      parts.push(blob);
      inventory.push({id,size:blob.size});
    }
  }
  const header=new TextEncoder().encode(JSON.stringify({design,active:0,inventory}));
  const length=new ArrayBuffer(4);
  new DataView(length).setUint32(0,header.length);
  const result=new Blob([magic,length,header,...parts],{type:'application/octet-stream'});
  if(header.length>maxHeader||result.size>maxFile)throw Error('工程文件过大');
  return result;
}

export async function downloadPoster(name:string,design:DesignDocument) {
  const file=await packPoster(design);
  const a=document.createElement('a');
  a.download=(name.replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').slice(0,60)||'海报')+'.poster';
  a.href=URL.createObjectURL(file);
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),30000);
}

type Entry={id:string;size:number};
export async function readPoster(file:File) {
  if(!file.size||file.size>maxFile)throw Error('工程文件超过 1 GB 或为空');
  const bin=await file.slice(0,9).text()===magic;
  let offset=0;
  if(bin && file.size<13)throw Error('工程头不完整');
  const n=bin?new DataView(await file.slice(9,13).arrayBuffer()).getUint32(0):file.size;
  if(!n||n>maxHeader||n+(bin?13:0)>file.size)throw Error('文件头损坏');
  offset=bin?13:0;
  const header=JSON.parse(await file.slice(offset,offset+n).text());
  offset+=n;
  const media=new Map<string,Blob>();
  const add=(id:string,b:Blob)=>{
    if(typeof id!=='string'||!id||id.length>100||media.has(id)||!b.size||b.size>maxItem||media.size>=8000)
      throw Error('无效或重复的素材');
    media.set(id,b);
  };
  if(bin){
    if(!Array.isArray(header.inventory))throw Error('缺少素材目录');
    for(const {id,size} of header.inventory as Entry[]){
      if(!Number.isSafeInteger(size)||size<=0||offset+size>file.size)throw Error('素材长度错误');
      add(id,file.slice(offset,offset+size));offset+=size;
    }
    if(offset!==file.size)throw Error('文件尾包含多余数据');
  }else if(header.assets){
    for(const [id,text] of Object.entries(header.assets)){
      if(typeof text!=='string')throw Error('图片数据无效');
      add(id,new Blob([Uint8Array.from(atob(text),c=>c.charCodeAt(0))]));
    }
  }
  const input=header.design??header;
  if(!Array.isArray(input?.elements)||!Array.isArray(input.boards??[])||(input.boards?.length??0)>7)
    throw Error('请使用海报工程或设计 JSON');
  const work = new Map<string,Promise<Asset>>();
  const needed=new Set<string>();
  for(const board of [input,...(input.boards??[])]){
    let count=0;
    board.theme??={};
    if(!board.canvas)throw Error('画板数据不完整');
    board.canvas.background??='#ffffff';
    function prepare(items:DesignElement[],depth=0){
      if(depth>8||!Array.isArray(items))throw Error('图层嵌套或结构无效');
      for(const l of items){
        if(++count>500)throw Error('单个画板超过 500 层');
        l.visible??=true;l.locked??=false;l.editable??=true;l.rotation??=0;l.opacity??=1;
        l.name??='图层';l.fill??='#17191b';
        if(l.fontFamily&&!workspaceFontFamilies.has(l.fontFamily))
          l.fontFamily=resolveSupportedFontFamily(l.fontFamily)??'Noto Sans SC';
        if(l.type==='image'){
          const id=l.assetId??l.src?.match(/^\/api\/assets\/([\w-]+)\/file$/)?.[1];
          if(!id||!media.has(id))throw Error('工程缺少图片，请从原应用另存包含素材的 .poster 文件');
          l.assetId=id;
          l.src='/api/assets/pending/file';
          if(String(l.fit)==='stretch')l.fit='contain';
        }
        if(l.assetId)needed.add(l.assetId);
        if(l.brushMask?.assetId)needed.add(l.brushMask.assetId);
        if(l.children)prepare(l.children,depth+1);
      }
    }
    prepare(board.elements);
  }
  if([...needed].some(k=>!media.has(k))||media.size!==needed.size)throw Error('素材与画稿引用不匹配');
  async function restore(id:string){
    const bytes=media.get(id)!;
    const x=new Uint8Array(await bytes.slice(0,12).arrayBuffer());
    const mime=x[0]===137&&x[1]===80?'image/png':x[0]===255&&x[1]===216?'image/jpeg':
      String.fromCharCode(...x.slice(8))==='WEBP'?'image/webp':'';
    if(!mime)throw Error('素材需为 PNG、JPEG 或 WebP');
    return upload(new File([bytes],'工程素材.'+mime.slice(6),{type:mime}),'工程素材');
  }
  const item=(id:string)=>{
    if(!work.has(id))work.set(id,restore(id));
    return work.get(id)!;
  };
  for(const l of layers(input)){
    if(l.type==='image'&&l.assetId){
      const asset=await item(l.assetId);
      l.src=asset.url;l.assetId=asset.id;
    }
    const mask=l.brushMask;
    if(mask?.assetId){
      const asset=await item(mask.assetId);
      mask.assetId=asset.id;mask.runs??='';mask.width??=asset.width;mask.height??=asset.height;
    }
  }
  try{return migrateDesign(input);}catch{throw Error('图层参数超出兼容范围，请在原应用打开原稿并检查图层样式、蒙版或程序参数。');}
}

export async function openPoster(file:File) {
  const design=await readPoster(file);
  return api<Project>('/projects',{method:'POST',body:body({name:file.name.replace(/\.(poster|json)$/i,''),design})});
}
