export const MAX_SOURCE_IMAGE_EDGE = 24_000;
import {portraitSchema,type Portrait} from './portrait.js';
export * from './portrait.js';
import {rawSourceSchema,type RawSource} from './raw.js';
export * from './raw.js';
import { programSchema, type Program } from './program.js';
export * from './program.js';

// Presentation only. Persisted v1 images remain readable by existing clients.
export function isCodeLayer(layer?: DesignElement) {
  return layer?.type === 'image' && (layer.program?.kind === 'draw' || layer.program?.kind === 'pixels');
}
import { adjustmentsSchema,type Adjustment } from './adjustments.js';
export * from './adjustments.js';
import { brushMaskSchema, type BrushMask } from './brush-mask.js';
export * from './brush-mask.js';
import {layerEffectsSchema,fadeMaskSchema,effectPresetSchema,MAX_EFFECT_PRESETS,builtInEffectPresets,type LayerEffects,type FadeMask,type EffectPreset} from './layer-effects.js';
export * from './layer-effects.js';
export {containedImage,scaleLayerEffects} from './resize.js';
import { z } from 'zod';
import { SUPPORTED_FONT_FAMILIES } from './fonts.js';
import {
  colorSchema,
  blendModeSchema,
  gradientFillSchema,
  imageEffectsSchema,
  pointsSchema,
  type BlendMode,
  type GradientStop,
  type ShapeGradientFill,
  type ImageEffects,
  type DesignPoint,
} from './primitives.js';
// Populated only by the licensed browser workspace. Server schemas retain the fixed font list.
export const workspaceFontFamilies = new Set<string>();
export type Role = 'admin' | 'designer' | 'editor';
export type { BlendMode, GradientStop, ShapeGradientFill, ImageEffects, DesignPoint };
export { blendModeSchema, gradientFillSchema, imageEffectsSchema, pointsSchema };
export interface DesignElement {
  id:string; name:string; type:'text'|'image'|'rect'|'ellipse'|'line'|'group';
  x:number; y:number; width:number; height:number; rotation:number; opacity:number;
  portrait?:Portrait;
  rawSource?:RawSource;
  program?:Program;
  marker?:'red'|'orange'|'green'|'blue'|'violet';
  linkId?:string;
  visible:boolean; locked:boolean; editable:boolean; role?:string;
  blendMode?:BlendMode;
  layerEffects?:LayerEffects;
  fadeMask?:FadeMask;
  adjustments?:Adjustment[];
  brushMask?:BrushMask;
  clipToBelow?:boolean;
  fill:string; fillToken?:string; gradientFill?:ShapeGradientFill; stroke?:string; strokeWidth?:number; radius?:number;
  text?:string; fontFamily?:string; fontSize?:number; fontWeight?:number;
  textAlign?:'left'|'center'|'right'; lineHeight?:number; letterSpacing?:number;
  fontStyle?:'normal'|'italic'; underline?:boolean; linethrough?:boolean;
  textTransform?:'none'|'uppercase'|'lowercase'; textDirection?:'horizontal'|'vertical';
  textGradient?:{from:string;to:string;angle:number};
  textLink?:string;
  src?:string; assetId?:string; fit?:'contain'|'cover'; cropX?:number; cropY?:number;
  flipX?:boolean; flipY?:boolean;
  imageEffects?:ImageEffects;
  points?:DesignPoint[];
  clip?:{type:'ellipse'|'polygon';points?:DesignPoint[]};
  shadow?:{color:string;blur:number;offsetX:number;offsetY:number};
  intrinsicWidth?:number; intrinsicHeight?:number;
  children?:DesignElement[];
}
// Consecutive clipped layers share the nearest independent sibling below.
// Moving a clipped layer to the bottom makes it the base of the stack.
export function clippingBase(layers:DesignElement[],index:number):DesignElement|undefined{
 if(index<=0||!layers[index]?.clipToBelow)return;
 let i=index-1;
 while(i>0&&layers[i].clipToBelow)i--;
 return layers[i];
}
export interface DesignBoard {
  name:string; canvas:DesignDocument['canvas']; theme:Record<string,string>; elements:DesignElement[];
  guides?:Guide[];
}
export type Guide={axis:'x'|'y';value:number};
export interface DesignDocument {
  boardName?:string; boards?:DesignBoard[]; guides?:Guide[];
  version:1; canvas:{width:number;height:number;background:string;gradient?:{from:string;to:string;angle:number}};
  effectPresets?:EffectPreset[];
  theme:Record<string,string>; elements:DesignElement[];
}
const color=colorSchema;
const num=z.number().finite();
type ElementInput = Omit<DesignElement,'rawSource'|'layerEffects'|'fadeMask'|'children'> & {
 rawSource?:z.input<typeof rawSourceSchema>;layerEffects?:z.input<typeof layerEffectsSchema>;fadeMask?:z.input<typeof fadeMaskSchema>;children?:ElementInput[];
};
type DocumentInput = Omit<DesignDocument,'elements'|'effectPresets'|'boards'> & {boards?:(Omit<DesignBoard,'elements'>&{elements:ElementInput[]})[];elements:ElementInput[];effectPresets?:z.input<typeof effectPresetSchema>[]};
export const elementSchema:z.ZodType<DesignElement,z.ZodTypeDef,ElementInput> = z.object({
 marker:z.enum(['red','orange','green','blue','violet']).optional(),linkId:z.string().min(1).max(100).optional(),
 id:z.string().min(1).max(100),name:z.string().max(200),type:z.enum(['text','image','rect','ellipse','line','group']),
 x:num.min(-20000).max(20000),y:num.min(-20000).max(20000),width:num.positive().max(16000),height:num.positive().max(16000),rotation:num.min(-3600).max(3600),opacity:num.min(0).max(1),visible:z.boolean(),locked:z.boolean(),editable:z.boolean(),role:z.string().max(100).optional(),
 blendMode:blendModeSchema.optional(),layerEffects:layerEffectsSchema.optional(),fadeMask:fadeMaskSchema.optional(),clipToBelow:z.boolean().optional(),
 fill:color,fillToken:z.string().max(100).optional(),gradientFill:gradientFillSchema.optional(),stroke:color.optional(),strokeWidth:num.min(0).max(100).optional(),radius:num.min(0).max(8000).optional(),
 text:z.string().max(10000).optional(),fontFamily:z.union([z.enum(SUPPORTED_FONT_FAMILIES),z.string().refine(f=>workspaceFontFamilies.has(f))]).optional(),fontSize:num.min(1).max(2000).optional(),fontWeight:num.min(100).max(900).optional(),textAlign:z.enum(['left','center','right']).optional(),lineHeight:num.min(.5).max(5).optional(),letterSpacing:num.min(-100).max(1000).optional(),
 textLink:z.string().min(1).max(100).optional(),fontStyle:z.enum(['normal','italic']).optional(),underline:z.boolean().optional(),linethrough:z.boolean().optional(),textTransform:z.enum(['none','uppercase','lowercase']).optional(),textDirection:z.enum(['horizontal','vertical']).optional(),textGradient:z.object({from:color,to:color,angle:num.min(-360).max(360)}).optional(),
 src:z.string().max(500).regex(/^\/(demo\/[a-zA-Z0-9_.-]+\.(png|webp)|api\/assets\/[a-zA-Z0-9_-]+\/file)$/).optional(),assetId:z.string().max(100).optional(),fit:z.enum(['contain','cover']).optional(),cropX:num.min(0).max(1).optional(),cropY:num.min(0).max(1).optional(),
 flipX:z.boolean().optional(),flipY:z.boolean().optional(),
 portrait:portraitSchema.optional(),rawSource:rawSourceSchema.optional(),
 program:programSchema.optional(),
 adjustments:adjustmentsSchema.optional(),brushMask:brushMaskSchema.optional(),imageEffects:imageEffectsSchema.optional(),
 points:pointsSchema.optional(),clip:z.object({type:z.enum(['ellipse','polygon']),points:pointsSchema.optional()}).superRefine((clip,c)=>{if(clip.type==='polygon'&&!clip.points)c.addIssue({code:'custom',message:'多边形遮罩缺少顶点'});if(clip.type==='ellipse'&&clip.points)c.addIssue({code:'custom',message:'圆形遮罩不使用多边形顶点'});}).optional(),
 shadow:z.object({color,blur:num.min(0).max(200),offsetX:num.min(-500).max(500),offsetY:num.min(-500).max(500)}).optional(),intrinsicWidth:num.positive().max(MAX_SOURCE_IMAGE_EDGE).optional(),intrinsicHeight:num.positive().max(MAX_SOURCE_IMAGE_EDGE).optional(),children:z.lazy(()=>z.array(elementSchema).max(200)).optional()
}).superRefine((e,c)=>{if(e.rawSource&&e.type!=='image')c.addIssue({code:'custom',message:'RAW 源只适用于图片图层'});if(e.program&&e.program.kind!=='edit'&&e.type!=='image')c.addIssue({code:'custom',message:'生成图形需保存在图片层'});if(e.adjustments&&e.type!=='image'&&e.type!=='group')c.addIssue({code:'custom',message:'调整只适用于图片或图层组'});if(e.brushMask&&e.type!=='image')c.addIssue({code:'custom',message:'画笔蒙版只用于图片图层'});if(e.type==='group'&&(e.layerEffects||e.fadeMask||e.clipToBelow))c.addIssue({code:'custom',message:'请在组内选择具体图层添加样式或蒙版'});if(e.points&&e.type!=='rect')c.addIssue({code:'custom',message:'多边形顶点只能用于图形'});if(e.gradientFill&&!['rect','ellipse'].includes(e.type))c.addIssue({code:'custom',message:'渐变填充只能用于矩形或椭圆图形'});if((e.portrait||e.clip||e.imageEffects||e.flipX||e.flipY)&&e.type!=='image')c.addIssue({code:'custom',message:'图片遮罩、翻转或滤镜只能用于图片'});if(e.type==='image'&&!e.src)c.addIssue({code:'custom',message:'图片缺少素材地址'});if(e.type==='text'&&e.text===undefined)c.addIssue({code:'custom',message:'文字缺少内容'});});
const boardFields={
 guides:z.array(z.object({axis:z.enum(['x','y']),value:num.min(0).max(8000)})).max(100).optional(),
 canvas:z.object({width:num.int().min(64).max(8000),height:num.int().min(64).max(8000),background:color,gradient:z.object({from:color,to:color,angle:num}).optional()}),
 theme:z.record(z.string().max(100),color),elements:z.array(elementSchema).max(500)
};
const boardName=z.string().trim().min(1).max(60);
export const designSchema:z.ZodType<DesignDocument,z.ZodTypeDef,DocumentInput>=z.object({
 ...boardFields,version:z.literal(1),boardName:boardName.optional(),boards:z.array(z.object({...boardFields,name:boardName})).max(7).optional(),
 effectPresets:z.array(effectPresetSchema).max(MAX_EFFECT_PRESETS).optional(),
}).superRefine((d,c)=>{
 const presetIds=new Set(builtInEffectPresets.map(p=>p.id));
 for(const preset of d.effectPresets??[]){
  if(presetIds.has(preset.id))c.addIssue({code:'custom',message:'图层样式 ID 重复'});
  presetIds.add(preset.id);
 }
 let programBytes=0;
 let maskBytes=0;
 let count=0;const ids=new Set<string>();
 function visit(es:DesignElement[],depth:number){for(const e of es){if(e.portrait)maskBytes+=JSON.stringify(e.portrait).length;if(e.program)programBytes+=JSON.stringify(e.program).length;maskBytes+=e.brushMask?.runs.length??0;if(e.adjustments)maskBytes+=JSON.stringify(e.adjustments).length;count++;if(depth>8||ids.has(e.id))c.addIssue({code:'custom',message:'图层 ID 重复或嵌套过深'});ids.add(e.id);if(e.children&&depth<=8)visit(e.children,depth+1);}}
 const names=new Set([d.boardName??'画板 1']);
 for(const board of d.boards??[]){
  if(names.has(board.name))c.addIssue({code:'custom',message:'画板名称重复'});
  names.add(board.name);
 }
 for(const b of [d,...d.boards??[]]){
  count=0;ids.clear();visit(b.elements,0);
  if(count>500)c.addIssue({code:'custom',message:'单个画板最多 500 个图层'});
  if(b.canvas.width*b.canvas.height>24000000)c.addIssue({code:'custom',message:'画布最多 2400 万像素'});
 }
 if(programBytes>512000)c.addIssue({code:'custom',message:'文档工具数据过多，请尝试只保留结果'});
 if(maskBytes>6_000_000)c.addIssue({code:'custom',message:'画笔蒙版数据超过 6 MB，请减少蒙版或画板数量'});
});
export function parseDesign(input:unknown):DesignDocument{
 if(input&&typeof input==='object'&&'elements'in input&&Array.isArray(input.elements)){
  const checkDepth=(elements:unknown[])=>{
  const pending=elements.map(e=>({e,depth:0}));let count=0;
  while(pending.length){const{e,depth}=pending.pop()!;if(++count>500||depth>8)throw new z.ZodError([{code:'custom',path:['elements'],message:'设计文档最多500个图层和8层分组'}]);if(e&&typeof e==='object'&&'children' in e&&Array.isArray(e.children))for(const child of e.children)pending.push({e:child,depth:depth+1});}
  };
  checkDepth(input.elements);
  if('boards' in input&&Array.isArray(input.boards)){
   if(input.boards.length>7)throw new z.ZodError([{code:'custom',path:['boards'],message:'最多 8 个画板'}]);
   for(const board of input.boards)if(board&&Array.isArray(board.elements))checkDepth(board.elements);
  }
 }
 return designSchema.parse(input);
}
export function migrateDesign(input:unknown):DesignDocument{
 if(input&&typeof input==='object'&&!('version'in input))return parseDesign({...input,version:1});return parseDesign(input);
}
export function cloneDesign(design:DesignDocument):DesignDocument{return structuredClone(design);}
export function blankDesign(width=1080,height=1350):DesignDocument{return parseDesign({version:1,canvas:{width,height,background:'#f4f0e9'},theme:{primary:'#bdff41',background:'#f4f0e9',textPrimary:'#17191b'},elements:[]});}
export function elementDefaults(type:DesignElement['type'],patch:Partial<DesignElement>={}):DesignElement{return {id:globalThis.crypto.randomUUID(),name:type==='text'?'文字':type==='image'?'商品图片':'形状',type,x:100,y:100,width:300,height:200,rotation:0,opacity:1,visible:true,locked:false,editable:true,fill:'#bdff41',...(type==='text'?{text:'输入你的标题',fontFamily:'Noto Sans SC',fontSize:64,fontWeight:700,lineHeight:1.2,textAlign:'left' as const}:{}),...patch};}
export interface User {workspaceMode?: "studio" | "local-only";id:string;name:string;email:string;role:Role;workspaceId:string;username?:string|null;disabledAt?:string|null;}
export interface MemberImpact {projects:number;assets:number;personalAssets:number;presets:number;sharedPresets:number;batchDrafts:number;batchJobs:number;history:number;workspaceTemplates:number}
export interface MemberRemovalPreview {member:User;impact:MemberImpact;candidates:User[]}
export interface Project {id:string;name:string;folder:string;design:DesignDocument;thumbnail:string|null;version:number;ownerId:string;createdAt:string;updatedAt:string;}
export type ProjectCard = Omit<Project, 'design'> & { design?: DesignDocument };
export interface Template {id:string;name:string;style:string;category:string;tags:string[];design:DesignDocument;version:number;createdAt:string;}
export interface Asset {sha256?:string;localPath?:string;libraryFolderId?:string;relativePath?:string;creation?:{sha256:string;sourceLabel?:string};id:string;name:string;category:string;scope:'personal'|'workspace';url:string;thumbnailUrl:string;width:number;height:number;size:number;mime:string;ownerId:string;createdAt:string;}
export function assetIdFromSha256(sha256:string):string{
 const h=sha256.trim().toLowerCase();
 if(!/^[a-f0-9]{64}$/.test(h))throw new Error('Invalid SHA-256 digest');
 const variant=((parseInt(h[16],16)&0x3)|0x8).toString(16);
 return `local-${h.slice(0,8)}-${h.slice(8,12)}-5${h.slice(13,16)}-${variant}${h.slice(17,20)}-${h.slice(20,32)}`;
}
export interface ProjectVersion {id:string;projectId:string;version:number;design:DesignDocument;createdAt:string;createdBy:string;}

export * from './presets';
export * from './batch-contract';

export * from './batch-engine';
export * from './batch-jobs-contract';
export * from './batch-jobs-engine';
export * from './fonts.js';
export * from './design-commands.js';
export * from './boards.js';
export * from './review.js';
export * from './creation.js';
export * from './workspace.js';
export * from './experience.js';
