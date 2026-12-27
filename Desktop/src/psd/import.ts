import {blendModeSchema,blankDesign,elementDefaults,parseDesign,type DesignElement,type DesignDocument,type Asset,type Project} from '@poster/design-schema';
import type {Psd,Layer} from 'ag-psd';
import {readPsdFile} from './codec';
import {checkPsdImportSize,inspectPsdHeader,PSD_LIMITS} from './limits';
import {layerPng} from './pixels';
import {importText} from './import-text';
import {importVector} from './import-vector';
import {api,body,upload} from '../services/api';
export interface PsdImportPlan{design:DesignDocument;images:{elementId:string;blob:Blob;name:string}[];warnings:string[];layers:number;editableText:number}
export async function convertPsd(psd:Psd):Promise<PsdImportPlan>{
 const design=blankDesign(psd.width,psd.height);design.canvas.background='transparent';
 const plan:PsdImportPlan={design,images:[],warnings:[],layers:0,editableText:0};
 async function visit(layers:Layer[],depth:number):Promise<DesignElement[]>{
  if(depth>PSD_LIMITS.depth)throw Error('PSD 分组超过 8 层，请先简化分组');
  const result:DesignElement[]=[];let clippingBase:Layer|undefined;
  for(const layer of layers){
   if(++plan.layers>PSD_LIMITS.layers)throw Error('PSD 超过 500 个图层');
   const name=(layer.name??'PSD图层').slice(0,200);if(!layer.clipping)clippingBase=layer;
   const appearance:Partial<DesignElement>={};
   if(layer.blendMode&&!['normal','pass through'].includes(layer.blendMode)){
    const blend=blendModeSchema.safeParse(layer.blendMode.replaceAll(' ','-'));
    if(blend.success)appearance.blendMode=blend.data;
    else plan.warnings.push(`「${name}」混合模式 ${layer.blendMode} 转为普通模式，叠色外观可能变化。`);
   }
   if(layer.clipping&&!layer.children&&result.length&&clippingBase)appearance.clipToBelow=true;
   if(layer.children){
    const children=await visit(layer.children,depth+1);
    result.push(elementDefaults('group',{...appearance,name,x:0,y:0,width:psd.width,height:psd.height,intrinsicWidth:psd.width,intrinsicHeight:psd.height,opacity:layer.opacity??1,visible:!layer.hidden,fill:'transparent',children}));
    if(layer.mask||layer.effects||layer.vectorMask)plan.warnings.push(`组合「${name}」的组合级蒙版/样式尚未重建；组内图层已保留。`);
    continue;
   }
   const source=appearance.clipToBelow?{...layer,clipping:false}:layer;
   const text=importText(source),native=text??(!source.clipping?importVector(source):undefined);
   if(native){Object.assign(native,appearance);try{parseDesign({...design,elements:[native]});result.push(native);if(text)plan.editableText++;continue;}catch{/* Preserve the pixel preview when native geometry cannot fit schema v1. */}}
   const blob=await layerPng(source,source.clipping?clippingBase:undefined);
   if(blob&&layer.imageData){
    const element=elementDefaults('image',{...appearance,name,x:layer.left??0,y:layer.top??0,width:layer.imageData.width,height:layer.imageData.height,intrinsicWidth:layer.imageData.width,intrinsicHeight:layer.imageData.height,opacity:layer.opacity??1,visible:!layer.hidden,fill:'transparent',src:'/api/assets/psd-pending/file',fit:'contain'});
    result.push(element);plan.images.push({elementId:element.id,blob,name});
    if(layer.text||layer.vectorFill||layer.placedLayer||layer.effects||source.clipping)plan.warnings.push(`「${name}」使用该图层的像素预览；原始文字、矢量或复杂样式仅保留像素外观。`);
   }else{
    result.push(elementDefaults('rect',{name:name+'（未转换占位）',x:layer.left??0,y:layer.top??0,width:1,height:1,fill:'transparent',opacity:layer.opacity??1,visible:!layer.hidden}));
    plan.warnings.push(`「${name}」没有可用像素预览，已保留透明占位；调整图层及外部链接不会执行。`);
   }
  }
  return result;
 }
 design.elements=await visit(psd.children??[],0);parseDesign(design);return plan;
}
export async function preparePsdImport(file:File){checkPsdImportSize(file.size);const buffer=await file.arrayBuffer();inspectPsdHeader(buffer);return convertPsd(await readPsdFile(buffer));}
export async function savePsdImport(plan:PsdImportPlan,name:string,onProgress?:(done:number,total:number)=>void){
 const design=structuredClone(plan.design),assets=new Map<string,Asset>();
 for(let i=0;i<plan.images.length;i++){
  const image=plan.images[i];const asset=await upload(new File([image.blob],`${name.slice(0,40)}-${i+1}.png`,{type:'image/png'}),'PSD导入','personal');assets.set(image.elementId,asset);onProgress?.(i+1,plan.images.length);
 }
 function resolve(elements:DesignElement[]){for(const e of elements){const asset=assets.get(e.id);if(asset){e.src=asset.url;e.assetId=asset.id;}if(e.children)resolve(e.children);}}resolve(design.elements);
 return api<Project>('/projects',{method:'POST',body:body({name:name.slice(0,200)||'PSD导入',design:parseDesign(design),folder:''})});
}
