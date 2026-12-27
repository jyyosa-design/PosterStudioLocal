import {maskSurface} from '../canvas/brushMask';
import {maskAlpha} from '@poster/design-schema';
import { matchScene } from '../canvas/matchScene';
import { z } from 'zod';
import { type DesignDocument, type DesignElement } from '@poster/design-schema';
import { analyze, sampleLayer } from '../canvas/analysis';
import { detectFace } from '../portrait/detect';
import { cosPortrait, type Proposal } from '@poster/design-schema';
import { imageFor, exportPoster } from '../canvas/PosterCanvas';
import { boardTree } from './boardReview';
import { pathTo } from '../stores/layerTree';

const unit = z.number().min(0).max(1);
const region = z
  .object({ x: unit, y: unit, width: unit.positive(), height: unit.positive() })
  .strict()
  .refine((r) => r.x + r.width <= 1.000001 && r.y + r.height <= 1.000001);
export const inspectSchema = z
  .object({
    portrait: z.boolean().optional(),
    match: z.enum(['light', 'color', 'blend','smart']).optional(),
    matchOptions:z.object({
      look:z.enum(['natural','cinema','dramatic']).optional(), sample:z.enum(['auto','all','base']).optional(),
      direction:z.enum(['auto','topLeft','topRight','top','left','right']).optional(),
      keepColor:z.boolean().optional(),shadow:z.boolean().optional(),photo:region.optional(),
      referenceId:z.string().min(1).max(100).optional(),
    }).strict().optional(),
    elementId: z.string().min(1).max(100).optional(),
    region: region.optional(),
    proposalKey: z.string().min(1).max(100).optional(),
    trialKey: z.string().min(1).max(100).optional(),
    maskPoints: z.array(z.object({x:z.number().int().nonnegative(),y:z.number().int().nonnegative()}).strict()).min(1).max(32).optional(),
    space: z.enum(['layer','source']).optional(),
    view: z.enum(['composite','transparent','alpha','white','black']).optional(),
  })
  .strict().refine(o=>!o.matchOptions||!!o.match,'matchOptions 需要指定 match')
  .refine(o=>!o.matchOptions?.photo||!o.matchOptions.referenceId,'圈选照片时不能指定下层参考')
  .refine(o=>!o.space || (o.elementId && (o.space!=='source'||(!o.match&&!o.portrait))),'源像素检查需指定单层，不能同时请求人像或光影分析')
  .refine(o=>!o.maskPoints || (o.elementId && !o.space && !o.match && !o.portrait && !o.region && !o.view),'蒙版采样请只指定图层和版本')
  .refine(o=>!(o.trialKey && o.proposalKey),'一次只能检查一张试排或候选')
  .refine(o=>!o.view || o.view==='composite' || o.elementId,'检查透明度请指定独立图层');
export async function inspectPixels(
  d: DesignDocument,
  allowed: DesignElement[],
  request: z.infer<typeof inspectSchema>,
  includePreview: boolean,
  sourceAssets:ReadonlySet<string>=new Set(),
  losslessRegion=false,
) {
  let { elementId } = request;
  let area = request.region ?? { x: 0, y: 0, width: 1, height: 1 };
  let canvas: HTMLCanvasElement;
  if (request.match && (!elementId || request.region))
    throw Error('背景匹配需要完整的选区图层，请指定 elementId 并去掉 region。');
  if (request.portrait && (!elementId || request.region || request.match))
    throw Error('人像分析需要单独指定图片 elementId，不能同时指定 region 或 match。');
  let portraitProposal: Proposal | undefined;
  let matching: Awaited<ReturnType<typeof matchScene>> | undefined;
  let sourceWidth=d.canvas.width,sourceHeight=d.canvas.height;
  if(elementId && request.view==='composite' && losslessRegion){
    // Composite is a board crop, not an isolated RGBA layer encoded as JPEG.
    const node=boardTree(d.elements).get(elementId);
    if(!node?.editable || !allowed.some(e=>e.id===elementId))throw Error('无法查看该图层');
    if(request.space==='source'||request.match||request.portrait)
      throw Error('原片和单层分析请使用透明或黑白底视图，合成预览使用画板坐标。');
    const e=node.el,[a,b,c,f,tx,ty]=node.matrix;
    const w=e.children?e.intrinsicWidth||e.width:e.width,h=e.children?e.intrinsicHeight||e.height:e.height;
    const xs:number[]=[],ys:number[]=[];
    for(const x of [area.x,area.x+area.width])for(const y of [area.y,area.y+area.height]){
      xs.push((tx+a*w*x+c*h*y)/sourceWidth);
      ys.push((ty+b*w*x+f*h*y)/sourceHeight);
    }
    const x=Math.max(0,Math.min(...xs)), y=Math.max(0,Math.min(...ys));
    area={x,y,width:Math.min(1,Math.max(...xs))-x,height:Math.min(1,Math.max(...ys))-y};
    if(area.width<=0||area.height<=0)throw Error('范围未覆盖画板');
    elementId=undefined;
    request={...request,space:undefined,elementId:undefined,region:area};
  }
  if (elementId) {
    const layer = allowed.find((el) => el.id === elementId);
    if (
      !layer ||
      pathTo(d.elements, elementId).some((el) => !el.visible || el.opacity === 0 || el.locked || !el.editable)
    )
      throw Error('只能分析本轮选区内可见、未锁定的图层');
    if (request.portrait) {
      if (layer.type !== 'image' || !layer.src) throw Error('人像精修需要图片图层');
      const face = layer.portrait?.face ?? await detectFace(await imageFor(layer.src), AbortSignal.timeout(15000));
      if (!face) throw Error('未识别到人脸，请在「人像」中手动框选并应用。');
      portraitProposal = {
        title: 'COS 轻精修',
        operations: [{type:'set_style', target:{elementId}, style:{portrait:{
          ...cosPortrait, protect:true, ...(layer.portrait?.face ? {} : {face})
        }}}],
      };
    }
    if (request.match) {
      const ref=request.matchOptions?.referenceId;
      if(ref&&!allowed.some(e=>e.id===ref))throw Error('指定参考图层需在授权选区内');
      matching = await matchScene(d,elementId,request.match,request.matchOptions);
    }
    if(request.space==='source'){
      if(layer.type!=='image'||!layer.assetId||!layer.src||!sourceAssets.has(layer.assetId))
        throw Error('源像素回看需要单独授权原片或使用本轮暂存图片');
      const img=await imageFor(layer.src);
      sourceWidth=img.naturalWidth;
      sourceHeight=img.naturalHeight;
      const x=Math.round(sourceWidth*area.x),y=Math.round(sourceHeight*area.y);
      const w=Math.min(sourceWidth-x,Math.max(1,Math.round(sourceWidth*area.width)));
      const h=Math.min(sourceHeight-y,Math.max(1,Math.round(sourceHeight*area.height)));
      if(!w||!h)throw Error('范围未覆盖源像素');
      const k=Math.min(1,1280/Math.max(w,h));
      canvas=document.createElement('canvas');
      canvas.width=Math.max(1,Math.round(w*k));canvas.height=Math.max(1,Math.round(h*k));
      const ctx=canvas.getContext('2d',{willReadFrequently:true})!;
      ctx.drawImage(img,x,y,w,h,0,0,canvas.width,canvas.height);
      const m=layer.brushMask;
      if(m&&!m.disabled){
        const matte=m.assetId?await imageFor('/api/assets/'+m.assetId+'/file'):
          maskSurface(m.width,m.height,maskAlpha(m)).canvas;
        ctx.globalCompositeOperation='destination-in';
        ctx.drawImage(matte,x*m.width/sourceWidth,y*m.height/sourceHeight,w*m.width/sourceWidth,h*m.height/sourceHeight,0,0,canvas.width,canvas.height);
        ctx.globalCompositeOperation='source-over';
      }
      area={x:x/sourceWidth,y:y/sourceHeight,width:w/sourceWidth,height:h/sourceHeight};
    }else{
      sourceWidth=layer.width;
      sourceHeight=layer.height;
      canvas = await sampleLayer(layer, 1280, area);
    }
  } else {
    const w = d.canvas.width,
      h = d.canvas.height;
    const x=Math.min(w-1,Math.round(w*area.x)), y=Math.min(h-1,Math.round(h*area.y));
    const width=Math.min(w-x,Math.max(1,Math.round(w*area.width)));
    const height=Math.min(h-y,Math.max(1,Math.round(h*area.height)));
    area={x:x/w,y:y/h,width:width/w,height:height/h};
    const scale=Math.min(1,1280/Math.max(width,height));
    const bitmap=await createImageBitmap(await exportPoster(d,'png',scale,false,1,{x,y,width,height}));
    try {
      canvas = document.createElement('canvas');
      canvas.width=bitmap.width;
      canvas.height=bitmap.height;
      canvas.getContext('2d')!.drawImage(bitmap,0,0);
    } finally {
      bitmap.close();
    }
  }
  const { hist, ...stats } = analyze(canvas);
  const bins = hist.map((channel) =>
    Array.from({ length: 32 }, (_, i) =>
      Math.round(channel.slice(i * 8, i * 8 + 8).reduce((a, b) => a + b, 0)),
    ),
  );
  const mime = (elementId ? request.view!=='composite' : losslessRegion&&(request.region||d.canvas.background==='transparent')) ? 'image/png' : 'image/jpeg';
  if (includePreview && elementId) {
    const ctx=canvas.getContext('2d')!;
    if(request.view==='alpha') {
      const pixels=ctx.getImageData(0,0,canvas.width,canvas.height),p=pixels.data;
      for(let i=0;i<p.length;i+=4){p[i]=p[i+1]=p[i+2]=p[i+3];p[i+3]=255;}
      ctx.putImageData(pixels,0,0);
    } else if(request.view==='white'||request.view==='black'){
      ctx.globalCompositeOperation='destination-over';
      ctx.fillStyle=request.view;
      ctx.fillRect(0,0,canvas.width,canvas.height);
    }
  }
  return {
    previewMime: includePreview ? mime : undefined,
    viewport: {space:elementId?(request.space??'layer'):'board',sourceWidth,sourceHeight,region:area,width:canvas.width,height:canvas.height,
      scaleX:canvas.width/(elementId?sourceWidth*area.width:Math.round(sourceWidth*area.width)),
      scaleY:canvas.height/(elementId?sourceHeight*area.height:Math.round(sourceHeight*area.height)),
      view: request.view ?? (elementId?'transparent':'composite')},
    analysis: {
      ...stats,
      matching,
      portraitProposal,
      source: elementId ? 'isolated-layer' : 'board',
      ...request,
      width: canvas.width,
      height: canvas.height,
      channels: ['red', 'green', 'blue', 'luma'],
      bins,
    },
    preview: includePreview ? canvas.toDataURL(mime, 0.88).split(',')[1] : undefined,
  };
}
