import {fitTextBox} from '../canvas/textFit';
import {BATCH_LIMITS,walkElements,type Asset,type BatchIssue,type BatchSpec,type DesignDocument,type DesignElement,type Template} from '@poster/design-schema';
import {Zip,ZipPassThrough} from 'fflate';
import {ensureFonts,exportPoster,objectFor,posterThumbnail,releasePosterImages} from '../canvas/PosterCanvas';
import {batchFilename,listBatchTargets,prepareBatchRow,validateBatchSpec} from './batch-engine';
import type {BatchOutput,BatchPreview,BatchProgress} from './batch-ui-contract';

export function checkAbort(signal?:AbortSignal){if(signal?.aborted)throw new DOMException('操作已取消','AbortError');}
// MessageChannel yields to UI work without background-tab timer clamping.
const yieldUI=()=>new Promise<void>(resolve=>{const channel=new MessageChannel();channel.port1.onmessage=()=>{channel.port1.close();channel.port2.close();resolve();};channel.port2.postMessage(null);});
function unlocked(elements:DesignElement[],active=true):DesignElement[]{return elements.flatMap(e=>{const visible=active&&!e.locked&&e.visible;return [...(visible?[e]:[]),...unlocked(e.children??[],visible)];});}

/** Measure with the same Fabric Textbox and fonts used by editor/export. Never truncate source text. */
export async function fitBatchText(design:DesignDocument,spec:BatchSpec,rowId:string,signal?:AbortSignal):Promise<BatchIssue[]>{
 await ensureFonts(design);checkAbort(signal);
 const issues:BatchIssue[]=[];
 const all=walkElements(design.elements),done=new Set<string>(),valid=new Set(listBatchTargets(design).map(t=>t.elementId));
 for(const binding of spec.bindings){
  const target=all.find(e=>e.id===binding.elementId);
  if(!target||!valid.has(target.id)||target.type!=='text'||done.has(target.id))continue;
  // Layered text effects share content and metrics within their top-level group.
  const root=design.elements.find(e=>walkElements([e]).some(child=>child.id===target.id))!;
  const peers=target.textLink?unlocked([root]).filter(e=>e.type==='text'&&e.textLink===target.textLink):[target];
  const policy=binding.fit??{mode:'shrink',minFontSize:12,maxLines:3,padding:0};
  for(const e of peers){
   if(done.has(e.id)||e.locked)continue;done.add(e.id);checkAbort(signal);
   const padding=policy.padding,boxWidth=e.width-2*padding,boxHeight=e.height-2*padding;
   const report=(code:string,message:string)=>issues.push({severity:'error',code,message,rowId,elementId:e.id});
   if(boxWidth<=0||boxHeight<=0){report('text-box','文字内边距超过文本框尺寸');continue;}
   const angle=e.rotation*Math.PI/180;
   const candidate={...e,x:e.x+padding*(Math.cos(angle)-Math.sin(angle)),y:e.y+padding*(Math.sin(angle)+Math.cos(angle)),width:boxWidth,height:boxHeight};
   const start=e.fontSize??48,min=Math.min(start,policy.minFontSize);
   if(policy.mode==='shrink'&&policy.minFontSize>start){report('text-minimum','最小字号高于模板原字号，请降低最小字号');continue;}
   const result=await fitTextBox(candidate,policy.mode==='shrink'?min:start,policy.maxLines,signal);
   const {size}=result;
   Object.assign(e,{x:candidate.x,y:candidate.y,width:boxWidth,height:boxHeight,fontSize:size});
   if(!result.fits)report('text-overflow',`“${e.name}”文字超出文本框或最多 ${policy.maxLines} 行，请缩短内容、调整映射或降低最小字号`);
  }
  if(peers.length>1){const sharedSize=Math.min(...peers.map(e=>e.fontSize??48));for(const e of peers)e.fontSize=sharedSize;}
 }
 // Check actual visible bounds against every cached group and the canvas.
 type Frame={matrix:DOMMatrix;width:number;height:number};
 async function bounds(elements:DesignElement[],matrix:DOMMatrix,frames:Frame[]):Promise<void>{
  for(const e of elements){
   checkAbort(signal);if(!e.visible)continue;
   if(e.type==='group'){
    const width=e.intrinsicWidth??e.width,height=e.intrinsicHeight??e.height;
    const next=matrix.translate(e.x,e.y).rotate(e.rotation).scale(e.width/width,e.height/height);
    await bounds(e.children??[],next,[...frames,{matrix:next,width,height}]);
   }
   if(!done.has(e.id))continue;
   const o=await objectFor(e);
   try{
    o.setCoords();
    const corners=o.getCoords().map(p=>matrix.transformPoint(p));
    if(frames.some(frame=>corners.some(p=>{const local=frame.matrix.inverse().transformPoint(p);return local.x<-1.5||local.y<-1.5||local.x>frame.width+1.5||local.y>frame.height+1.5;})))issues.push({severity:'error',code:'text-outside',message:`“${e.name}”文字超出画布或所在组的边界`,rowId,elementId:e.id});
   }finally{o.dispose();}
  }
 }
 const identity=new DOMMatrix();await bounds(design.elements,identity,[{matrix:identity,width:design.canvas.width,height:design.canvas.height}]);
 return issues;
}

async function prepare(template:Template,spec:BatchSpec,rowId:string,assets:Asset[],signal?:AbortSignal):Promise<BatchPreview>{
 checkAbort(signal);const row=spec.rows.find(r=>r.id===rowId);if(!row)throw Error('找不到商品行');
 const result=prepareBatchRow(template.design,spec,row,assets);
 result.issues.push(...validateBatchSpec(spec).filter(i=>i.rowId===rowId));
 for(const binding of spec.bindings){
  const root=result.design.elements.find(e=>walkElements([e]).some(child=>child.id===binding.elementId));if(!root)continue;
  const elements=unlocked([root]),target=elements.find(e=>e.id===binding.elementId);
  if(target?.type!=='text'||!target.editable||!target.role||!target.textLink)continue;
  for(const peer of elements){
   if(peer.id===target.id||peer.type!=='text'||peer.textLink!==target.textLink)continue;
   const other=spec.bindings.find(b=>b.elementId===peer.id);
   if(other&&(other.column!==binding.column||other.prefix!==binding.prefix||other.suffix!==binding.suffix||JSON.stringify(other.fit)!==JSON.stringify(binding.fit))){result.issues.push({severity:'error',code:'linked-conflict',message:'同一组联动文字需要相同的内容及适配设置',rowId,elementId:peer.id});continue;}
   if(!peer.locked)peer.text=target.text;
  }
 }
 result.issues.push(...await fitBatchText(result.design,spec,rowId,signal));
 return {rowId,design:result.design,issues:result.issues,thumbnail:''};
}
export async function previewBatchRow(template:Template,spec:BatchSpec,rowId:string,assets:Asset[],signal?:AbortSignal):Promise<BatchPreview>{
 const result=await prepare(template,spec,rowId,assets,signal);try{result.thumbnail=await posterThumbnail(result.design);checkAbort(signal);return result;}finally{releasePosterImages(result.design);}
}
export async function generateBatch(template:Template,spec:BatchSpec,assets:Asset[],progress:(p:BatchProgress)=>void,signal?:AbortSignal):Promise<BatchOutput[]>{
 const invalid=validateBatchSpec(spec).filter(i=>i.severity==='error'&&!i.rowId);
 if(invalid.length)throw Error(invalid.map(i=>i.message).join('；'));
 if(new TextEncoder().encode(JSON.stringify(template.design)).length*spec.rows.length>32_000_000)throw Error('模板图层或文字较多，请减少本次商品数量后生成');
 const outputs:BatchOutput[]=[],used=new Set<string>();let bytes=0,success=0,failed=0,designBytes=0;
 const budgetError=new Error('本批商品的文字及图层数据超过 32MB，请减少商品数量');
 // Preflight all rows before rendering output; keep successes when cancelled later.
 for(const row of spec.rows){
  if(signal?.aborted)return outputs;
  await yieldUI();
  try{const p=await prepare(template,spec,row.id,assets,signal);designBytes+=new TextEncoder().encode(JSON.stringify(p.design)).length;if(designBytes>32_000_000)throw budgetError;outputs.push({...p,filename:batchFilename(spec.filenamePattern,row,spec.skuColumn,template.name,spec.format,used)});}
  catch(error){if(error===budgetError)throw error;if(signal?.aborted)return outputs;designBytes+=new TextEncoder().encode(JSON.stringify(template.design)).length;if(designBytes>32_000_000)throw budgetError;outputs.push({rowId:row.id,design:structuredClone(template.design),issues:[],thumbnail:'',filename:'',error:error instanceof Error?error.message:'预检失败'});}
 }
 for(const output of outputs){
  if(signal?.aborted)break;
  await yieldUI();
  try{
   if(output.error)throw Error(output.error);
   const errors=output.issues.filter(i=>i.severity==='error');if(errors.length)throw Error(errors.map(i=>i.message).join('；'));
   const blob=await exportPoster(output.design,spec.format,spec.scale);checkAbort(signal);
   if(bytes+blob.size>BATCH_LIMITS.zipBytes-1_000_000)throw Error('本次导出超过 128MB，请减少商品数量或降低输出倍率');
   bytes+=blob.size;output.blob=blob;
   try{output.thumbnail=await posterThumbnail(output.design);}catch{output.issues.push({severity:'warning',code:'thumbnail-failed',message:'缩略图生成失败，完整图片可正常下载',rowId:output.rowId});}
   success++;
  }catch(error){if(signal?.aborted)break;output.error=error instanceof Error?error.message:'生成失败';failed++;}
  finally{releasePosterImages(output.design);}
  progress({done:success+failed,total:outputs.length,success,failed,rowId:output.rowId});
 }
 return outputs;
}
export async function downloadBatchZip(outputs:BatchOutput[],name:string):Promise<void>{
 const valid=outputs.filter(o=>o.blob&&!o.error);if(!valid.length)throw Error('没有可以打包的成功图片');
 const chunks:Uint8Array<ArrayBuffer>[]=[],names=new Set<string>();let total=0;
 const zip=new Zip((error,data)=>{if(error)throw error;total+=data.length;if(total>BATCH_LIMITS.zipBytes)throw Error('ZIP 超过 128MB 限制');chunks.push(new Uint8Array(data));});
 for(const output of valid){
  if(!output.filename||/[\\/\x00-\x1f]/.test(output.filename)||names.has(output.filename.toLocaleLowerCase()))throw Error('导出文件名无效或重复');
  names.add(output.filename.toLocaleLowerCase());const entry=new ZipPassThrough(output.filename);zip.add(entry);entry.push(new Uint8Array(await output.blob!.arrayBuffer()),true);await yieldUI();
 }
 zip.end();const url=URL.createObjectURL(new Blob(chunks,{type:'application/zip'}));
 const a=document.createElement('a');a.href=url;a.download=`${name.replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').slice(0,100)||'批量海报'}.zip`;a.click();setTimeout(()=>URL.revokeObjectURL(url),10_000);
}
