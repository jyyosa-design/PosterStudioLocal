import {effectPadding,needsComposite} from '../canvas/layerEffects';
import {StaticCanvas,Group,util,type FabricObject} from 'fabric';
import {hasAdjustments,cloneDesign,type DesignDocument,type DesignElement} from '@poster/design-schema';
import type {Psd,Layer} from 'ag-psd';
import {objectFor,ensureFonts,exportPoster,releasePosterImages} from '../canvas/PosterCanvas';
import {textForPsd} from './text';
import {vectorForPsd} from './vector';
import {writePsdFile} from './codec';
import {PSD_LIMITS} from './limits';
export interface PsdExportReport{layers:number;editableText:number;vectorShapes:number;rasterized:string[];warnings:string[]}
export async function blobPixels(blob:Blob){
 const bitmap=await createImageBitmap(blob);const c=document.createElement('canvas');c.width=bitmap.width;c.height=bitmap.height;
 try{const ctx=c.getContext('2d')!;ctx.drawImage(bitmap,0,0);return ctx.getImageData(0,0,c.width,c.height);}finally{bitmap.close();c.width=c.height=1;}
}
function psdBlendMode(mode:DesignElement['blendMode']):NonNullable<Layer['blendMode']>{
 if(!mode||mode==='normal')return 'normal';
 if(mode==='color-burn')return 'color burn';
 if(mode==='color-dodge')return 'color dodge';
 if(mode==='hard-light')return 'hard light';
 if(mode==='soft-light')return 'soft light';
 return mode;
}
/** Raster previews and individual fallback layers use the established Fabric renderer. */
export async function buildLayeredPsd(design:DesignDocument){
 const d=cloneDesign(design),visible=cloneDesign(d);let bytes=d.canvas.width*d.canvas.height*4;
 const report:PsdExportReport={layers:0,editableText:0,vectorShapes:0,rasterized:[],warnings:['PSD 不嵌入字体；接收电脑需要安装对应字体。复杂效果只在对应图层栅格化。']};
 function reveal(es:DesignElement[]){for(const e of es){e.visible=true;if(e.children)reveal(e.children);}}reveal(visible.elements);
 await ensureFonts(visible);
 const stage=new StaticCanvas(document.createElement('canvas'),{width:d.canvas.width,height:d.canvas.height,renderOnAddRemove:false,enableRetinaScaling:false});
 function budget(n:number){bytes+=n;if(bytes>PSD_LIMITS.decodedBytes)throw Error(`PSD 图层像素总量超过 ${Math.round(PSD_LIMITS.decodedBytes/1_000_000)} MB，请减小画布或减少大图层；原项目不受影响`);}
 async function leaf(e:DesignElement,world:FabricObject):Promise<Layer>{
  const object=await objectFor({...e,visible:true,opacity:1}),m=world.calcTransformMatrix();util.applyTransformToObject(object,m);object.setCoords();
  const bounds=object.getBoundingRect(),s=Math.max(Math.hypot(m[0],m[1]),Math.hypot(m[2],m[3])),pad=Math.ceil(effectPadding(e)*s)+(e.shadow?Math.ceil((e.shadow.blur*2+Math.abs(e.shadow.offsetX)+Math.abs(e.shadow.offsetY))*s)+2:2);
  const left=Math.floor(bounds.left-pad),top=Math.floor(bounds.top-pad),width=Math.max(1,Math.ceil(bounds.left+bounds.width+pad)-left),height=Math.max(1,Math.ceil(bounds.top+bounds.height+pad)-top);
  if(width>16000||height>16000||width*height>32_000_000)throw Error(`图层「${e.name}」尺寸过大，无法生成 PSD`);
  budget(width*height*4);const canvas=new StaticCanvas(document.createElement('canvas'),{width,height,enableRetinaScaling:false,renderOnAddRemove:false});
  let imageData:ImageData;
  try{object.set({left:object.left-left,top:object.top-top});canvas.add(object);canvas.renderAll();imageData=canvas.getContext().getImageData(0,0,width,height);}finally{await canvas.dispose();}
  const matrix=[m[0],m[1],m[2],m[3],m[4]-m[0]*world.width/2-m[2]*world.height/2,m[5]-m[1]*world.width/2-m[3]*world.height/2];
  const layer:Layer={name:e.name,left,top,right:left+width,bottom:top+height,opacity:e.opacity,hidden:!e.visible,blendMode:psdBlendMode(e.blendMode),imageData};
  const text=textForPsd(e,matrix),vector=vectorForPsd(e,matrix);
  if(hasAdjustments(e)){report.rasterized.push(e.name);report.warnings.push(`「${e.name}」的调整已合成到独立像素层，调整参数保留在工作室。`);}
  else if(needsComposite(e)){report.rasterized.push(e.name);report.warnings.push(`「${e.name}」的图层样式和蒙版已合成到独立像素层。`);}
  else if(e.type==='text'&&text.text){layer.text=text.text;report.editableText++;}
  else if(vector){Object.assign(layer,vector);report.vectorShapes++;}
  else if(e.type!=='image'){report.rasterized.push(e.name);report.warnings.push(`「${e.name}」：${text.reason??'复杂形状按单独图层保留外观'}`);}
  if(e.portrait)report.warnings.push('「'+e.name+'」的人像精修和液化已烘焙到图片，保留工程可继续调参。');
  if(e.type==='image'&&(e.clip||e.radius||(e.brushMask&&!e.brushMask.disabled)))report.warnings.push(`「${e.name}」的裁切/遮罩已烘焙到该图片图层，可继续移动和替换。`);
  return layer;
 }
 async function visit(es:DesignElement[],objects:FabricObject[]):Promise<Layer[]>{
  const result:Layer[]=[];
  for(let i=0;i<es.length;i++){
   const e=es[i];report.layers++;
   if(e.type==='group'&&!e.shadow&&!hasAdjustments(e)){result.push({name:e.name,opacity:e.opacity,hidden:!e.visible,blendMode:psdBlendMode(e.blendMode),opened:true,children:await visit(e.children??[],(objects[i] as Group).getObjects())});}
   else{const layer=await leaf(e,objects[i]);if(i>0&&e.clipToBelow)layer.clipping=true;result.push(layer);if(e.type==='group'&&e.shadow)report.warnings.push(`组合「${e.name}」含组合阴影，作为单独图层栅格化。`);}
  }
  // ag-psd 31.x writes children bottom to top, verified in Photoshop 2026.
  return result;
 }
 try{
  const objects=await Promise.all(visible.elements.map(e=>objectFor(e)));stage.add(...objects);
  const children=await visit(d.elements,objects);
  if(d.canvas.background!=='transparent'||d.canvas.gradient){budget(d.canvas.width*d.canvas.height*4);children.unshift({name:'画布背景',left:0,top:0,imageData:await blobPixels(await exportPoster({...d,elements:[]},'png')),blendMode:'normal'});}
  const psd:Psd={width:d.canvas.width,height:d.canvas.height,children,imageData:await blobPixels(await exportPoster(d,'png')),imageResources:{versionInfo:{hasRealMergedData:true,writerName:'Poster Studio Pro',readerName:'Poster Studio Pro',fileVersion:1}}};
  return{psd,report};
 }finally{await stage.dispose();releasePosterImages(visible);}
}
export async function exportLayeredPsd(design:DesignDocument,writer:()=>Worker){const{psd,report}=await buildLayeredPsd(design);return{blob:await writePsdFile(psd,writer()),report};}
