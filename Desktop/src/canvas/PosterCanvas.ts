import { imageRect } from './imageRect';
import {proportionalSides} from './proportionalSides';
import {renderPortrait} from "../portrait/render";
import {grade} from './tone';
import {catalogImage} from '../services/catalog';
import {directory} from '../services/directory';

import { applyBrushMask } from './brushMask';
import {drawGuides,snapResize,snapLayers,type Alignment} from './smartGuides';
import {attachLayerEffects,needsComposite,linkClippingLayers} from './layerEffects';
import {isLocalImage,localBlob} from '../services/localWorkspace';
import { StaticCanvas, FabricObject, FabricImage, Textbox, Rect, Ellipse, Line, Group, LayoutManager, FixedLayout, ActiveSelection, Gradient, Shadow, Polygon, Point } from 'fabric';
import {CanvasViewport} from './CanvasViewport';
import { WorkspaceCanvas, ZoomImageGroup } from './zoomRendering';
import {clampZoom} from './view-math';
import { cloneDesign, walkElements, displayText, FONT_CATALOG, BUNDLED_FONT_FAMILIES, type DesignDocument, type DesignElement, type ShapeGradientFill } from '@poster/design-schema';
export type CanvasCallbacks={change:(doc:DesignDocument)=>void;selection:(ids:string[])=>void;error:(message:string,elementId?:string)=>void;viewport?:(zoom:number)=>void};
type ModelObject=FabricObject & {modelId?:string};
const previews=new Map<string,{image:HTMLImageElement;refs:number}>();
export async function previewImage(blob:Blob,assetId?:string) {
 const src="/api/assets/"+(assetId??"local-"+crypto.randomUUID())+"/file";
 let entry=previews.get(src);
 if(!entry){
  const url=URL.createObjectURL(blob);
  const image=new Image();
  try {image.src=url;await image.decode();} finally {URL.revokeObjectURL(url);}
  // Another caller may have decoded this asset during the await.
  entry=previews.get(src)??{image,refs:0};
  previews.set(src,entry);
 }
 entry.refs++;
 let released=false;
 return {src,release:()=>{
  if(released)return;
  released=true;
  if(--entry.refs===0&&previews.get(src)===entry)previews.delete(src);
 }};
}
const images=new Map<string,HTMLImageElement>();
// Bound the decoded pixel working set as well as the number of entries.
// A single large original can stay hot until a different image is requested.
let cachedPixels = 0;
function evict(src: string) {
 const image = images.get(src);
 if (image && images.delete(src)) cachedPixels -= image.naturalWidth * image.naturalHeight;
}
const loadingImages=new Map<string,Promise<HTMLImageElement>>();
export function imageFor(src:string){
 if(directory&&!isLocalImage(src)&&!catalogImage(src))return Promise.reject(Error('工作区仅允许使用本地图片'));
 const cached=previews.get(src)?.image??images.get(src);
 if(cached)return Promise.resolve(cached);
 const loading=loadingImages.get(src);
 if(loading)return loading;
 const job=(async()=>{
   const blob=isLocalImage(src)?await localBlob(src):null;
   const url=blob?URL.createObjectURL(blob):src;
   try{
    return await new Promise<HTMLImageElement>((resolve,reject)=>{
     const image=new Image();
     const timer=window.setTimeout(()=>{image.onload=null;image.onerror=null;image.removeAttribute('src');reject(new Error('图片加载超时，请检查素材权限或网络'));},10000);
     image.onload=()=>{clearTimeout(timer);resolve(image);};
     image.onerror=()=>{clearTimeout(timer);reject(new Error('图片加载失败，请检查素材权限或网络'));};
     image.src=url;
    });
   }finally{if(url!==src)URL.revokeObjectURL(url);}
  })().then(image=>{
   // Evict only completed decodes. A large document may still have many requests queued.
   cachedPixels+=image.naturalWidth*image.naturalHeight;
   while(images.size && (images.size>=60 || cachedPixels>32_000_000))evict(images.keys().next().value!);
   images.set(src,image);
   return image;
  }).finally(()=>loadingImages.delete(src));
 loadingImages.set(src,job);
 return job;
}
/** Batch rendering releases decoded product images once each row has been rasterized. */
export function releasePosterImages(d:DesignDocument){function visit(elements:DesignElement[]){for(const e of elements){if(e.type==='image'&&e.src?.startsWith('/api/assets/'))evict(e.src);if(e.children)visit(e.children);}}visit(d.elements);}
function polygon(points:NonNullable<DesignElement['points']>,width:number,height:number,options:ConstructorParameters<typeof Polygon>[1]={}){
 const object=new Polygon(points.map(p=>({x:p.x*width,y:p.y*height})),options);
 // Model points live in a fixed local rectangle, including inset polygons.
 object.set({width,height,pathOffset:new Point(width/2,height/2)});
 return object;
}
function shapeFill(e:DesignElement){
 if(!e.gradientFill)return e.fill;
 const g:ShapeGradientFill=e.gradientFill,w=e.width,h=e.height;
 if(g.type==='radial'){
  const r=Math.max(w,h)/2;
  return new Gradient({type:'radial',gradientUnits:'pixels',coords:{x1:w/2,y1:h/2,r1:0,x2:w/2,y2:h/2,r2:r},colorStops:g.stops});
 }
 const a=((g.angle??90)*Math.PI)/180;
 return new Gradient({type:'linear',gradientUnits:'pixels',coords:{x1:w/2-Math.cos(a)*w/2,y1:h/2-Math.sin(a)*h/2,x2:w/2+Math.cos(a)*w/2,y2:h/2+Math.sin(a)*h/2},colorStops:g.stops});
}
function canvasFilterFor(fx:NonNullable<DesignElement['imageEffects']>,rasterScale:number):string{
 const parts:string[]=[];
 if(fx.blur&&fx.blur>0)parts.push(`blur(${(fx.blur*rasterScale).toFixed(2)}px)`);
 if(fx.brightness!==undefined&&fx.brightness!==0)parts.push(`brightness(${Math.max(0,1+fx.brightness).toFixed(3)})`);
 if(fx.contrast!==undefined&&fx.contrast!==0)parts.push(`contrast(${Math.max(0,1+fx.contrast).toFixed(3)})`);
 if(fx.saturation!==undefined&&fx.saturation!==0)parts.push(`saturate(${Math.max(0,1+fx.saturation).toFixed(3)})`);
 if(fx.hue)parts.push(`hue-rotate(${fx.hue}deg)`);
 if(fx.grayscale)parts.push(`grayscale(${fx.grayscale})`);
 if(fx.sepia)parts.push(`sepia(${fx.sepia})`);
 return parts.length?parts.join(' '):'none';
}
function adjustTones(ctx:CanvasRenderingContext2D,fx:NonNullable<DesignElement['imageEffects']>){
 const {temperature=0,highlights=0,shadows=0}=fx;
 if(!temperature&&!highlights&&!shadows)return;
 // Limit additional memory during full resolution renders.
 const {width,height}=ctx.canvas;
 for(let y=0;y<height;y+=128){
  const strip=ctx.getImageData(0,y,width,Math.min(128,height-y)),p=strip.data;
  for(let i=0;i<p.length;i+=4){
   const light=(p[i]*.2126+p[i+1]*.7152+p[i+2]*.0722)/255;
   const shift=85*(shadows*(1-light)**2+highlights*light**2);
   p[i]+=shift+temperature*35;p[i+1]+=shift;p[i+2]+=shift-temperature*35;
  }
  ctx.putImageData(strip,0,y);
 }
}
// Keep large interactive source previews backed by async-decoded ImageBitmaps
// so Fabric group cache rebuilds do not stall the main thread re-decoding PNGs.
// Export/thumbnail paths pass interactive=false and never touch this cache.
class PreviewBitmapCache {
  private static readonly MIN_PIXELS = 1_000_000;
  private static readonly MAX_PIXELS = 64_000_000;
  private static readonly MAX_ENTRIES = 60;
  private entries = new Map<string, { image: HTMLImageElement; bitmap: ImageBitmap; pixels: number }>();
  private pending = new Map<string, Promise<CanvasImageSource>>();
  private activeDocSrcs = new Set<string>();
  private activeRuns = new Map<number, Set<string>>();
  private totalPixels = 0;
  private reservedPixels = 0;
  private disposed = false;

  startRun(generation: number, srcs: Set<string>) {
    if (this.disposed) return;
    this.activeRuns.set(generation, srcs);
  }

  commitRun(generation: number, srcs: Set<string>) {
    if (this.disposed || !this.activeRuns.has(generation)) return;
    this.activeDocSrcs = srcs;
  }

  finishRun(generation: number) {
    this.activeRuns.delete(generation);
    this.prune();
  }

  private inUse(src: string) {
    if (this.activeDocSrcs.has(src)) return true;
    for (const run of this.activeRuns.values()) if (run.has(src)) return true;
    return false;
  }

  private prune() {
    for (const [src, entry] of this.entries) {
      if (this.disposed || !this.inUse(src)) {
        this.entries.delete(src);
        this.totalPixels -= entry.pixels;
        entry.bitmap.close();
      }
    }
  }

  acquire(src: string, image: HTMLImageElement): Promise<CanvasImageSource> {
    if (this.disposed || typeof createImageBitmap !== 'function') return Promise.resolve(image);
    const pixels = image.naturalWidth * image.naturalHeight;
    if (pixels < PreviewBitmapCache.MIN_PIXELS) return Promise.resolve(image);
    const cached = this.entries.get(src);
    if (cached) return Promise.resolve(cached.image === image ? cached.bitmap : image);
    const existing = this.pending.get(src);
    if (existing) return existing.then(() => {
      const done = this.entries.get(src);
      return !this.disposed && done?.image === image ? done.bitmap : image;
    });
    if (
      this.entries.size + this.pending.size >= PreviewBitmapCache.MAX_ENTRIES ||
      this.totalPixels + this.reservedPixels + pixels > PreviewBitmapCache.MAX_PIXELS
    ) {
      return Promise.resolve(image);
    }
    this.reservedPixels += pixels;
    const job = createImageBitmap(image)
      .then((bitmap): CanvasImageSource => {
        if (this.disposed || !this.inUse(src) || this.entries.has(src)) {
          bitmap.close();
          const current = this.entries.get(src);
          return !this.disposed && current?.image === image ? current.bitmap : image;
        }
        this.entries.set(src, { image, bitmap, pixels });
        this.totalPixels += pixels;
        return bitmap;
      })
      .catch(() => image)
      .finally(() => {
        this.reservedPixels -= pixels;
        this.pending.delete(src);
      });
    this.pending.set(src, job);
    return job;
  }

  beginDispose() {
    this.disposed = true;
    this.activeDocSrcs.clear();
    this.activeRuns.clear();
  }

  closeAll() {
    this.prune();
  }
}

// A preview must not bake its zoom into the document or scale a previously
// reduced canvas back up. Fabric supplies the current zoom, DPR and rotation.
function sourcePreview(e: DesignElement, image: HTMLImageElement, source: CanvasImageSource = image) {
  const o = new FabricImage(image, { width: e.width, height: e.height, objectCaching: false });
  const rect = imageRect(e, image);
  o._renderFill = (ctx) => {
    ctx.save();
    ctx.translate(-e.width / 2, -e.height / 2);
    if (e.fit === 'cover') {
      ctx.beginPath();
      ctx.rect(0, 0, e.width, e.height);
      ctx.clip();
    }
    if (e.flipX || e.flipY) {
      ctx.translate(e.flipX ? e.width : 0, e.flipY ? e.height : 0);
      ctx.scale(e.flipX ? -1 : 1, e.flipY ? -1 : 1);
    }
    ctx.imageSmoothingQuality = 'high';
    const drawable = typeof ImageBitmap !== 'undefined' && source instanceof ImageBitmap && source.width === 0 ? image : source;
    ctx.drawImage(drawable, rect.x, rect.y, rect.width, rect.height);
    if (o.group instanceof ZoomImageGroup && o.canvas instanceof WorkspaceCanvas &&
        typeof ImageBitmap !== 'undefined' && drawable instanceof ImageBitmap) {
      o.canvas.prepareZoom(drawable, ctx, rect.width);
    }
    ctx.restore();
  };
  return o;
}

const previewRasterBudget = 12_000_000;
type Viewport = {x:number;y:number;width:number;height:number};

// Only rasterize the intersecting pixels of a plain, unrotated photograph.
// Compositing effects, clipping stacks and masks still need their original local frame.
function imageWindow(e: DesignElement, box?: Viewport) {
 if (!box || e.rotation || e.clip || e.shadow || e.radius || e.clipToBelow || needsComposite(e) ||
     e.adjustments?.length || e.imageEffects || e.portrait || e.brushMask ||
     ![e.x,e.y,e.width,e.height].every(Number.isInteger)) return;
 const left=Math.min(e.width-1,Math.max(0,box.x-e.x)), top=Math.min(e.height-1,Math.max(0,box.y-e.y));
 const width=Math.min(e.width,box.x+box.width-e.x)-left;
 const height=Math.min(e.height,box.y+box.height-e.y)-top;
 return {left,top,width:Math.max(1,width),height:Math.max(1,height)};
}
export async function objectFor(e:DesignElement,rasterScale=1,onImageError?:(element:DesignElement)=>void,rasterBudget=previewRasterBudget,viewport?:Viewport,interactive=false,previewSource?:(src:string,image:HTMLImageElement)=>Promise<CanvasImageSource>):Promise<ModelObject>{
 let o:ModelObject, left=e.x, top=e.y;
 if(!e.visible)o=new Rect({width:e.width,height:e.height,fill:'transparent',strokeWidth:0});
 else if(e.type==='text'){
  o=new Textbox(displayText(e),{width:e.width,fontFamily:canvasFamily(e.fontFamily),fontSize:e.fontSize??48,fontWeight:e.fontWeight??400,fontStyle:e.fontStyle??'normal',underline:e.underline??false,linethrough:e.linethrough??false,textAlign:e.textAlign??'left',lineHeight:e.lineHeight??1.2,charSpacing:e.letterSpacing??0,splitByGrapheme:true,fill:e.fill,stroke:e.stroke,strokeWidth:e.strokeWidth??0,editable:e.textDirection!=='vertical'&&(!e.textTransform||e.textTransform==='none')});
  if(e.textGradient){const g=e.textGradient,a=g.angle*Math.PI/180;o.set('fill',new Gradient({type:'linear',gradientUnits:'pixels',coords:{x1:o.width/2-Math.cos(a)*o.width/2,y1:o.height/2-Math.sin(a)*o.height/2,x2:o.width/2+Math.cos(a)*o.width/2,y2:o.height/2+Math.sin(a)*o.height/2},colorStops:[{offset:0,color:g.from},{offset:1,color:g.to}]}));}
 }
 else if(e.type==='image'){
  try{const image=await imageFor(e.src!);
  if(interactive && !e.clip && !e.radius && !e.imageEffects && !e.portrait &&
     !e.adjustments?.length && (!e.brushMask || e.brushMask.disabled) &&
     !needsComposite(e) && !e.clipToBelow){
   const source=previewSource?await previewSource(e.src!,image):image;
   o=sourcePreview(e,image,source);
  }else{
    const area=imageWindow(e,viewport);
    const {width,height}=area??e;
    rasterScale=Math.min(rasterScale,8192/width,8192/height,Math.sqrt(rasterBudget/(width*height)));
    const c=document.createElement('canvas');
    c.width=Math.max(1,Math.round(width*rasterScale));c.height=Math.max(1,Math.round(height*rasterScale));
    // Keep downsampling identical before and after the first masked adjustment.
    // Chromium can otherwise change resampling when grade() reads the first strip.
    const ctx=c.getContext('2d',rasterScale<1?{willReadFrequently:true}:undefined)!;ctx.scale(c.width/width,c.height/height);
    if(area){left+=area.left;top+=area.top;ctx.translate(-area.left,-area.top);}
    const {width:w,height:h,x:mx,y:my}=imageRect(e,image);
    ctx.save();
    if(e.flipX||e.flipY){ctx.translate(e.flipX?e.width:0,e.flipY?e.height:0);ctx.scale(e.flipX?-1:1,e.flipY?-1:1);}
    if(e.imageEffects)ctx.filter=canvasFilterFor(e.imageEffects,rasterScale);
    ctx.drawImage(e.portrait?renderPortrait(image,e.portrait):image,mx,my,w,h);
    ctx.restore();
    if(e.imageEffects)adjustTones(ctx,e.imageEffects);
    if(e.imageEffects?.tintColor&&e.imageEffects.tintColor!=='transparent'&&(e.imageEffects.tintOpacity??0)>0){
     ctx.save();ctx.globalCompositeOperation='source-atop';ctx.globalAlpha=e.imageEffects.tintOpacity!;ctx.fillStyle=e.imageEffects.tintColor;ctx.fillRect(0,0,e.width,e.height);ctx.restore();
    }
    if(e.brushMask&&!e.brushMask.disabled){
     ctx.save();
     if(e.flipX||e.flipY){ctx.translate(e.flipX?e.width:0,e.flipY?e.height:0);ctx.scale(e.flipX?-1:1,e.flipY?-1:1);}
     if(e.brushMask.assetId){
      const mask=await imageFor('/api/assets/'+e.brushMask.assetId+'/file');
      if(mask.naturalWidth!==e.brushMask.width||mask.naturalHeight!==e.brushMask.height)throw Error('蒙版尺寸不符');
      ctx.globalCompositeOperation='destination-in';
      ctx.drawImage(mask,mx,my,w,h);
     }else applyBrushMask(ctx,e.brushMask,mx,my,w,h);
     ctx.restore();
    }
    if(e.adjustments?.length)grade(ctx,e.adjustments);
    o=new FabricImage(c,{scaleX:width/c.width,scaleY:height/c.height});
    const clipOptions={left:0,top:0,originX:'center' as const,originY:'center' as const,fill:'#000000',strokeWidth:0};
    if(e.clip?.type==='ellipse')o.clipPath=new Ellipse({...clipOptions,rx:c.width/2,ry:c.height/2});
    else if(e.clip?.type==='polygon'&&e.clip.points)o.clipPath=polygon(e.clip.points,c.width,c.height,clipOptions);
    else if(e.radius)o.clipPath=new Rect({...clipOptions,width:c.width,height:c.height,rx:e.radius*rasterScale,ry:e.radius*rasterScale});
  }
  // Fabric probes the rendered alpha at the pointer after scene transforms.
  // Its controls and layer-list selection continue to use the full frame.
  if(interactive && !e.clip && !e.radius)o.perPixelTargetFind=true;
  }catch(error){if(!onImageError)throw new Error(`图片图层「${e.name||e.id}」加载失败，请替换素材后重试`,{cause:error});onImageError(e);o=new Rect({width:e.width,height:e.height,fill:'#e8dfd6',strokeWidth:0});}
 }else if(e.type==='ellipse')o=new Ellipse({rx:e.width/2,ry:e.height/2,fill:shapeFill(e),stroke:e.stroke,strokeWidth:e.strokeWidth??0});
 else if(e.type==='line')o=new Line([0,0,e.width,e.height],{stroke:e.stroke??e.fill,strokeWidth:e.strokeWidth??2});
 else if(e.type==='group'){
  const layers = e.children ?? [];
  const children = await Promise.all(layers.map(child =>
    objectFor(child, rasterScale, onImageError, rasterBudget, undefined, interactive, previewSource)));
  linkClippingLayers(layers, children);
  const iw = e.intrinsicWidth ?? e.width, ih = e.intrinsicHeight ?? e.height;
  const descendants = walkElements(layers);
  const composite = descendants.some(child => child.clipToBelow || needsComposite(child));
  const GroupType = interactive && !composite && !e.clipToBelow && !needsComposite(e) &&
    descendants.some(child => child.type === 'image') ? ZoomImageGroup : Group;
  o = new GroupType(children, {
    width: iw, height: ih, layoutManager: new LayoutManager(new FixedLayout()),
    originX: 'left', originY: 'top', objectCaching: !composite,
  });
  children.forEach((child, i) => child.set({left: layers[i].x - iw/2, top: layers[i].y - ih/2}));
  o.set({scaleX: e.width/iw, scaleY: e.height/ih});
 }else if(e.points)o=polygon(e.points,e.width,e.height,{fill:shapeFill(e),stroke:e.stroke,strokeWidth:e.strokeWidth??0});
 else o=new Rect({width:e.width,height:e.height,rx:e.radius??0,ry:e.radius??0,fill:shapeFill(e),stroke:e.stroke,strokeWidth:e.strokeWidth??0});
 o.set({left,top,angle:e.rotation,opacity:e.opacity,visible:e.visible,globalCompositeOperation:(!e.blendMode||e.blendMode==='normal')?'source-over':e.blendMode,originX:'left',originY:'top',selectable:!e.locked,evented:!e.locked,lockMovementX:e.locked,lockMovementY:e.locked,lockScalingX:e.locked,lockScalingY:e.locked,lockRotation:e.locked,borderColor:'#ff5630',cornerColor:'#ffffff',cornerStrokeColor:'#ff5630',cornerSize:9,touchCornerSize:28,transparentCorners:false,padding:0});
 if(e.shadow)o.shadow=new Shadow(e.shadow);
 attachLayerEffects(o,e,rasterScale);
 o.modelId=e.id;return o;
}
export function background(d:DesignDocument){const g=d.canvas.gradient;if(!g)return d.canvas.background;const a=g.angle*Math.PI/180;return new Gradient({type:'linear',gradientUnits:'pixels',coords:{x1:d.canvas.width/2-Math.cos(a)*d.canvas.width/2,y1:d.canvas.height/2-Math.sin(a)*d.canvas.height/2,x2:d.canvas.width/2+Math.cos(a)*d.canvas.width/2,y2:d.canvas.height/2+Math.sin(a)*d.canvas.height/2},colorStops:[{offset:0,color:g.from},{offset:1,color:g.to}]});}
function nearestBundledWeight(family:string,requested:number){
 const entry=FONT_CATALOG.find(f=>f.family===family);
 if(!entry||!entry.weights.length)return requested;
 return entry.weights.reduce((best,w)=>Math.abs(w-requested)<Math.abs(best-requested)?w:best,entry.weights[0]);
}
function latinFont(family:string){
 return FONT_CATALOG.some(f=>f.family===family&&f.language==='英文');
}
function canvasFamily(family='Noto Sans SC'){
 return latinFont(family)?`"${family}", "Noto Sans SC"`:family;
}
export async function ensureFonts(d:Pick<DesignDocument,'elements'>){
 // The gallery only needs UI fonts. Wait for the complete font-face rules
 // before measuring, drawing or exporting the first real document.
 await import('../fonts');
 const requests=new Map<string,{family:string;text:string}>();
 function add(family:string,requested:number,text:string){
  const key=`${nearestBundledWeight(family,requested)} 32px "${family}"`;
  const prev=requests.get(key);
  requests.set(key,{family,text:(prev?.text??'')+text});
 }
 function visit(elements:DesignElement[]){
  for(const e of elements){
   if(!e.visible)continue;
   if(e.type==='text'&&e.text){
    const family=e.fontFamily??'Noto Sans SC',weight=e.fontWeight??400;
    // FontFaceSet returns an empty list for a valid Latin-only face queried
    // with Han characters. Load that face and the actual CJK fallback.
    add(family,weight,e.text+'A');
    if(latinFont(family)&&/[^\x00-\xff]/.test(e.text))add('Noto Sans SC',weight,e.text);
   }
   if(e.children)visit(e.children);
  }
 }
 visit(d.elements);
 await Promise.all([...requests].map(async([font,{family,text}])=>{
  try{
   const loaded=await document.fonts.load(font,text);
   if(!directory&&!loaded.length&&BUNDLED_FONT_FAMILIES.has(family))throw new Error('missing font');
  }catch{
   // Directory projects remain editable offline when a font subset was not cached.
   // Chromium keeps failed FontFace entries after reconnecting until the page is reloaded.
   if(directory && BUNDLED_FONT_FAMILIES.has(family))return;
   throw new Error(`字体「${family}」加载失败，请检查网络并重试`);}
 }));
 await document.fonts.ready;
}
export class PosterCanvas{
 readonly canvas:WorkspaceCanvas; private doc:DesignDocument|null=null;private generation=0;private signature='';private busy=false; private viewport:CanvasViewport;private get fitScale(){return this.canvas.getZoom();} private guides?:Alignment; private rulers=false; private quick=false;
 private scalingHint?:{object:FabricObject;anchor:Point};
 private syncingSelection=false;
 private imagesFailed=false;
 private previewBitmaps=new PreviewBitmapCache();
 private solo?:string;
 constructor(el:HTMLCanvasElement,private callbacks:CanvasCallbacks){
  this.canvas=new WorkspaceCanvas(el,{preserveObjectStacking:true,selection:true,backgroundColor:'#ffffff',enableRetinaScaling:true,controlsAboveOverlay:true});
  this.viewport=new CanvasViewport(this.canvas,z=>this.callbacks.viewport?.(z));
  this.canvas.on('selection:created',()=>this.selection());this.canvas.on('selection:updated',()=>this.selection());this.canvas.on('selection:cleared',()=>this.selection());
  this.canvas.on('object:modified',({target,action})=>{
   this.guides=undefined;this.scalingHint=undefined;
   this.commit(target,action);
  });
  this.canvas.on('object:moving',({target,e})=>{
   if(!this.doc||!target)return;
   target.setCoords();
   const active=new Set(this.canvas.getActiveObjects());
   const boxes=this.canvas.getObjects().filter(o=>o!==target&&o.visible&&!active.has(o)).map(o=>o.getBoundingRect());
   this.guides=snapLayers(target.getBoundingRect(),boxes,this.doc,this.fitScale,e.altKey);
   target.set({left:target.left+this.guides.x.delta,top:target.top+this.guides.y.delta});target.setCoords();
  });
  this.canvas.on('object:scaling',({target,transform,e})=>{
   this.guides=undefined;
   this.scalingHint = transform.corner && ['ml','mr','mt','mb'].includes(transform.corner)
     && (this.aspectLock || target instanceof Group)
     ? {object:target,anchor:target.getPointByOrigin(transform.originX,transform.originY)} : undefined;
   if(!this.doc||this.quick||e.altKey||target.angle||target.flipX||target.flipY||!transform.corner)return;
   const corner=transform.corner;
   if(corner.includes('m')&&(this.aspectLock||target instanceof Group))return;
   const uniform=target instanceof Group||this.aspectLock||!e.shiftKey;
   const active=new Set(this.canvas.getActiveObjects());
   const boxes=this.canvas.getObjects().filter(o=>o!==target&&o.visible&&!active.has(o)).map(o=>o.getBoundingRect());
   target.setCoords();
   const hit=snapResize(target.getBoundingRect(),boxes,this.doc,this.fitScale,corner,uniform&&!corner.includes('m'));
   target.set({scaleX:target.scaleX*hit.sx,scaleY:target.scaleY*hit.sy,left:target.left+hit.dx,top:target.top+hit.dy});
   target.setCoords();
   this.guides=hit.guides;
  });
  this.canvas.on('mouse:up',()=>{this.scalingHint=undefined;this.guides=undefined;this.canvas.requestRenderAll();});
  this.canvas.on('after:render',({ctx})=>{
   if(!this.doc||this.quick||ctx!==this.canvas.contextContainer)return;
   drawGuides(ctx,this.canvas.viewportTransform,this.canvas.width,this.canvas.height,this.doc.guides??[],this.rulers,this.guides);
   if (this.scalingHint) {
    const {object,anchor}=this.scalingHint;
    const pin=anchor.transform(this.canvas.viewportTransform);
    const center=object.getCenterPoint().transform(this.canvas.viewportTransform);
    const label=Math.round(object.getScaledWidth())+' × '+Math.round(object.getScaledHeight())+' px';
    ctx.save();
    ctx.fillStyle='#ff5127';ctx.strokeStyle='#fff';ctx.lineWidth=2;
    ctx.beginPath();ctx.arc(pin.x,pin.y,5,0,Math.PI*2);ctx.fill();ctx.stroke();
    ctx.font='600 12px system-ui';ctx.textBaseline='middle';ctx.textAlign='center';
    const w=ctx.measureText(label).width+20;
    const x=Math.max(4,Math.min(this.canvas.width-w-4,center.x-w/2));
    const y=Math.max(4,Math.min(this.canvas.height-30,center.y+16));
    ctx.fillStyle='rgba(24,26,31,.92)';ctx.beginPath();ctx.roundRect(x,y,w,26,7);ctx.fill();
    ctx.fillStyle='white';ctx.fillText(label,x+w/2,y+13);ctx.restore();
   }
  });
 }
 setRulers(visible:boolean){this.rulers=visible;this.canvas.requestRenderAll();}
 viewRect(){
  const [zoom,,,,x,y]=this.canvas.viewportTransform;
  return {zoom,left:-x/zoom,top:-y/zoom,width:this.canvas.width/zoom,height:this.canvas.height/zoom};
 }
 layerAt(event:MouseEvent){
  const target=this.canvas.findTarget(event).target as ModelObject|undefined;
  return target?.modelId;
 }
 setSolo(id?:string){
  if(!this.doc||(!id&&!this.solo))return;
  this.solo=id;
  function visit(elements:DesignElement[],objects:FabricObject[],isolate?:string){
   for(const [i,e] of elements.entries()){
    const o=objects[i];if(!o)continue;
    const match=!isolate||e.id===isolate||walkElements(e.children??[]).some(child=>child.id===isolate);
    if(o.visible!==(e.visible&&match))o.set({visible:e.visible&&match,dirty:true});
    if(e.children&&o instanceof Group)visit(e.children,o.getObjects(),e.id===isolate?undefined:isolate);
   }
  }
  visit(this.doc.elements,this.canvas.getObjects(),id);
  this.canvas.requestRenderAll();
 }
 private aspectLock=false;
 setAspectLock(lock:boolean){
  this.aspectLock=lock;
  this.configureHandles();
 }
 private configureHandles(){
  const active=this.canvas.getActiveObject();
  const lock=this.aspectLock||active instanceof Group;
  if(active){proportionalSides(active,lock);active.setCoords();this.canvas.requestRenderAll();}
  this.canvas.uniformScaling=true;
  this.canvas.uniScaleKey=lock?null:'shiftKey';
 }
 private selection(){
  const active=this.canvas.getActiveObject();
  if(active instanceof Group){
   // Group scaling keeps the children in proportion, including rotated layers.
   active.lockScalingFlip=true;
  }
  this.configureHandles();
  if(!this.busy&&!this.syncingSelection)this.callbacks.selection(this.selectedIds);
 }
 get selectedIds(){return this.canvas.getActiveObjects().map(o=>(o as ModelObject).modelId!).filter(Boolean);}
 setQuick(quick:boolean){this.quick=quick;this.applyMode();}
 private applyMode(){
  const layers=new Map(this.doc?.elements.map(e=>[e.id,e]));
  for(const o of this.canvas.getObjects() as ModelObject[]){
   const e=o.modelId && layers.get(o.modelId);
   if(!e)continue;
   const locked=e.locked||this.quick;
   const emptyGroup=e.type==='group'&&!(e.children?.length);
   const selectable=!e.locked&&!emptyGroup&&(!this.quick||(e.editable&&!!e.role&&(e.type==='text'||e.type==='image')));
   o.set({selectable,evented:selectable,hasControls:!locked,lockMovementX:locked,lockMovementY:locked,lockScalingX:locked,lockScalingY:locked,lockRotation:locked});
  }
  this.canvas.requestRenderAll();
 }
 private transient=false;
 async setDocument(d:DesignDocument,force=false,transient=false){
  const signature=JSON.stringify(d);if(!force&&signature===this.signature){
   // An undo may restore the visible document while an image/font is still loading.
   // Invalidate the outstanding render, or it can repaint the abandoned revision.
   this.generation++;this.busy=false;this.transient=transient;return;
  }
  const generation=++this.generation,ids=this.selectedIds;this.busy=true;
  const docSrcs=new Set<string>();
  for(const e of walkElements(d.elements))if(e.type==='image'&&e.src)docSrcs.add(e.src);
  this.previewBitmaps.startRun(generation,docSrcs);
  try{
   await ensureFonts(d);
   if(generation!==this.generation)return;
   let failedImages=false;
   // Image pixels are independent of the top-level transform. Defer all mutations
   // until the frame wins the generation check and the active selection is detached.
   const moves: [FabricImage, DesignElement][]=[];
   const previous=new Map(this.doc?.elements.map(e=>[e.id,e]));
   const existing=new Map((this.canvas.getObjects() as ModelObject[]).map(o=>[o.modelId,o]));
   const previewSource=(src:string,image:HTMLImageElement)=>this.previewBitmaps.acquire(src,image);
   const objects=await Promise.all(d.elements.map(e=>{
    const old=existing.get(e.id);
    const prior=previous.get(e.id);
    if(!force&&!this.imagesFailed&&old&&prior){
     if(this.signature && old instanceof FabricImage && e.type==='image' && !old.group &&
        JSON.stringify({...prior,x:e.x,y:e.y,rotation:e.rotation,opacity:e.opacity})===JSON.stringify(e)){
      moves.push([old,e]);
      return old;
     }
     if(!ids.includes(e.id)&&JSON.stringify(prior)===JSON.stringify(e))return old;
    }
    return objectFor(e,1,failed=>{
     failedImages=true;
     if(generation===this.generation)this.callbacks.error(`图片图层「${failed.name||failed.id}」加载失败，原素材引用已保留，请定位并替换或重试。`,e.id);
    },previewRasterBudget,undefined,true,previewSource);
   }));
   if(generation!==this.generation)return;
   this.imagesFailed=failedImages;
   if(!failedImages)this.callbacks.error('');
   this.canvas.discardActiveObject();
   this.canvas.endPreview();
   this.canvas.clear();
   for(const [image,e] of moves)image.set({left:e.x,top:e.y,angle:e.rotation,opacity:e.opacity});
   this.doc=cloneDesign(d);
   this.transient=transient;
   this.signature=signature;
   this.canvas.backgroundColor='';this.canvas.backgroundImage=new Rect({left:0,top:0,width:d.canvas.width,height:d.canvas.height,fill:background(d),strokeWidth:0,originX:'left',originY:'top'});this.canvas.backgroundImage.canvas=this.canvas;this.canvas.clipPath=new Rect({left:0,top:0,width:d.canvas.width,height:d.canvas.height,fill:'#000',strokeWidth:0,originX:'left',originY:'top'});linkClippingLayers(d.elements,objects);this.canvas.add(...objects);this.previewBitmaps.commitRun(generation,docSrcs);this.applyMode();this.zoom(this.fitScale);this.select(ids);this.canvas.requestRenderAll();}
  catch(e){if(generation===this.generation)this.callbacks.error(e instanceof Error?e.message:'画布加载失败');}finally{this.previewBitmaps.finishRun(generation);if(generation===this.generation)this.busy=false;}
 }
 select(ids:string[]){
  const wanted=new Set(ids);
  const objects=(this.canvas.getObjects() as ModelObject[]).filter(o=>o.modelId&&wanted.has(o.modelId)&&o.selectable&&o.visible);
  const active=this.canvas.getActiveObjects();
  if(active.length===objects.length&&active.every(o=>objects.includes(o)))return;

  this.syncingSelection=true;
  try{
   this.canvas.discardActiveObject();
   if(objects.length===1)this.canvas.setActiveObject(objects[0]);
   if(objects.length>1)this.canvas.setActiveObject(new ActiveSelection(objects,{canvas:this.canvas}));
  }finally{this.syncingSelection=false;}
  this.canvas.requestRenderAll();
 }
 attachWorkspace(host:HTMLElement){this.viewport.attach(host);}
 zoom(value:number){
  const zoom=clampZoom(value,this.fitScale);
  if(!this.viewport.attached&&this.doc){this.canvas.setDimensions({width:Math.round(this.doc.canvas.width*zoom),height:Math.round(this.doc.canvas.height*zoom)});this.viewport.zoomAt(zoom,{x:0,y:0});}
  else this.viewport.zoomAt(zoom);
 }
 fit(width:number,height:number){if(!this.doc)return this.fitScale;return this.viewport.fit(width,height,this.doc.canvas.width,this.doc.canvas.height);}
 private commit(target:FabricObject,action?:string){
  if(this.transient)return;
  if(!this.doc||this.busy)return;
  const d=cloneDesign(this.doc);
  const objects=(target instanceof ActiveSelection?target.getObjects():[target]) as ModelObject[];
  const byId=new Map(d.elements.map(e=>[e.id,e]));

  for(const object of objects){
   const element=object.modelId?byId.get(object.modelId):undefined;
   if(!element)continue;
   if(!action){
    if(object instanceof Textbox&&object.text!==displayText(element))element.text=object.text;
    continue;
   }

   // Clearing an active selection during object:modified can re-enter the
   // same Fabric transform. Read its children's scene transforms in place.
   const {x,y}=object.getXY();
   element.x=x;
   element.y=y;
   if(action==='drag')continue;
   element.rotation=object.getTotalAngle();
   if(action==='rotate')continue;

   const {x:scaleX,y:scaleY}=object.getObjectScaling();
   if(element.type==='group'){
    element.intrinsicWidth??=element.width;
    element.intrinsicHeight??=element.height;
   }
   element.width=Math.max(1,object.width*scaleX);
   element.height=Math.max(1,object.height*scaleY);
   if(object instanceof Textbox)element.fontSize=object.fontSize*scaleY;
  }

  const signature=JSON.stringify(d);
  if(signature===this.signature)return;
  try{
   this.callbacks.change(cloneDesign(d));
   this.doc=d;
   // The transform preview scales pixels. Rebuild the selected appearance
   // after resizing so document-space thickness matches the exported image.
   const resized=action&&action!=='drag'&&action!=='rotate';
   this.signature=resized&&objects.some(o=>{
    const layer=o.modelId&&byId.get(o.modelId);
    return layer&&(layer.type==='image'||(layer.type==='group'&&walkElements(layer.children??[]).some(e=>e.type==='image'))||needsComposite(layer)||layer.clipToBelow||layer.imageEffects);
   })?'':signature;
  }catch(error){
   void this.setDocument(this.doc,true).then(()=>{
    this.callbacks.error(error instanceof Error?error.message:'无法保存图层修改');
   });
  }
 }
 nudge(dx:number,dy:number){
  const target=this.canvas.getActiveObject();
  if(this.quick||this.busy||!target)return;
  target.setXY(target.getXY().add(new Point(dx,dy)));
  target.setCoords();
  this.canvas.requestRenderAll();
  this.commit(target,'drag');
 }
 dispose(){this.generation++;this.previewBitmaps.beginDispose();this.viewport.dispose();void this.canvas.dispose().finally(()=>this.previewBitmaps.closeAll());}
}
export async function exportPoster(d:DesignDocument,format:'png'|'jpeg'|'webp',multiplier=1,transparent=false,quality=.94,
 viewport?:Viewport):Promise<Blob>{
 const box=viewport??{x:0,y:0,...d.canvas};
 const w=Math.max(viewport?1:0,Math.round(box.width*multiplier)),h=Math.max(viewport?1:0,Math.round(box.height*multiplier));if(multiplier<=0||multiplier>4||w<1||h<1||w>16000||h>16000||w*h>32000000)throw new Error('导出限单边 16000 像素、总计 3200 万像素，请降低倍率');
 await ensureFonts(d);
 const el=document.createElement('canvas');const c=new StaticCanvas(el,{width:w,height:h,enableRetinaScaling:false,renderOnAddRemove:false});
 // Use the same rounded pixel bounds as the render service. Fabric otherwise truncates fractional sizes.
 const sx=w/box.width,sy=h/box.height;
 c.setViewportTransform([sx,0,0,sy,-box.x*sx,-box.y*sy]);
 // Keep the interactive canvas light while preserving full-size pixels for 1:1 samples and exports.
 const rasterBudget = multiplier===1 ? Math.min(24_000_000,Math.max(12_000_000,d.canvas.width*d.canvas.height)) : 12_000_000;
 try{c.backgroundColor=transparent&&format==='png'?'transparent':background(d);c.add(...linkClippingLayers(d.elements,await Promise.all(d.elements.map((e,i)=>objectFor(e,Math.max(1,multiplier),undefined,rasterBudget,d.elements[i+1]?.clipToBelow?undefined:viewport)))));c.renderAll();const output=el;return await new Promise<Blob>((resolve,reject)=>output.toBlob(blob=>{if(!blob)return reject(new Error('应用无法导出图片'));if(blob.type!==`image/${format}`)return reject(new Error('当前应用不支持该导出格式'));resolve(blob);},`image/${format}`,quality));}finally{await c.dispose();}
}
export async function posterThumbnail(d:DesignDocument):Promise<string>{const blob=await exportPoster(d,'jpeg',Math.min(400/d.canvas.width,400/d.canvas.height),false,.7);return await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result as string);r.onerror=reject;r.readAsDataURL(blob);});}
