import {adjustmentSchema,adjustmentsSchema} from './adjustments.js';
import {syncLinks} from './boards.js';
import {fitArtwork,scaleLayerEffects} from './resize.js';
import {builtInEffectPresets, effectsPatchSchema, fadeMaskSchema, mergeEffects, effectKeys} from './layer-effects.js';
import {z} from 'zod';
import {SUPPORTED_FONT_FAMILIES} from './fonts.js';
import {portraitSchema} from './portrait.js';
import {blendModeSchema,gradientFillSchema,imageEffectsSchema,pointsSchema} from './primitives.js';
import {
 parseDesign,
 elementDefaults,
 walkElements,
 instantiatePreset,
 type DesignPreset,
 type DesignDocument,
 type DesignElement,
} from './index.js';

const id=z.string().min(1).max(100),n=z.number().finite(),color=z.string().regex(/^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$|^transparent$/);
const fontFamilySchema=z.enum(SUPPORTED_FONT_FAMILIES);
const gradientAngle=n.min(-360).max(360).describe('0 = left-to-right, 90 = top-to-bottom, 180 = right-to-left, -90/270 = bottom-to-top');
const shadowSchema=z.object({color,blur:n.min(0).max(200),offsetX:n.min(-500).max(500),offsetY:n.min(-500).max(500)}).strict();
const textGradientSchema=z.object({from:color,to:color,angle:gradientAngle}).strict();
const clipSchema=z.object({type:z.enum(['ellipse','polygon']),points:pointsSchema.optional()}).strict();
const canvasGradientSchema=z.object({from:color,to:color,angle:gradientAngle}).strict();

export const targetSchema=z.object({elementId:id.optional(),role:id.optional(),groupId:id.optional()}).strict().refine(v=>!!(v.elementId||v.role),'Specify elementId or role');
const common={
 id:id.optional(),
 name:z.string().max(200).optional(),
 role:id.optional(),
 x:n.default(0),
 y:n.default(0),
 width:n.positive(),
 height:n.positive(),
 rotation:n.optional(),
 opacity:n.min(0).max(1).optional(),
 blendMode:blendModeSchema.optional(),
 shadow:shadowSchema.optional(),
 fill:color.optional(),
 fillToken:id.optional(),
};
const styleSchema=z.object({
 fill:color.optional(),
 fillToken:id.optional(),
 gradientFill:gradientFillSchema.nullable().optional(),
 stroke:color.optional(),
 strokeWidth:n.min(0).max(100).optional(),
 radius:n.min(0).max(8000).optional(),
 opacity:n.min(0).max(1).optional(),
 blendMode:blendModeSchema.optional(),
 shadow:shadowSchema.nullable().optional(),
 fontSize:n.min(1).max(2000).optional(),
 fontFamily:fontFamilySchema.optional(),
 fontWeight:n.min(100).max(900).optional(),
 fontStyle:z.enum(['normal','italic']).optional(),
 underline:z.boolean().optional(),
 linethrough:z.boolean().optional(),
 textTransform:z.enum(['none','uppercase','lowercase']).optional(),
 textDirection:z.enum(['horizontal','vertical']).optional(),
 textGradient:textGradientSchema.nullable().optional(),
 textAlign:z.enum(['left','center','right']).optional(),
 lineHeight:n.min(.5).max(5).optional(),
 letterSpacing:n.min(-100).max(1000).optional(),
 fit:z.enum(['contain','cover']).optional(),
 cropX:n.min(0).max(1).optional(),
 cropY:n.min(0).max(1).optional(),
 flipX:z.boolean().optional(),
 flipY:z.boolean().optional(),
 clip:clipSchema.nullable().optional(),
 adjustment:adjustmentSchema.optional(),
 adjustments:adjustmentsSchema.nullable().optional(),
 portrait:portraitSchema.nullable().optional(),
 imageEffects:imageEffectsSchema.nullable().optional(),
 fadeMask:fadeMaskSchema.nullable().optional(),
 clipToBelow:z.boolean().optional(),
 visible:z.boolean().optional(),
 autoHeight:z.boolean().describe('Recompute text box height automatically to fit wrapped lines').optional(),
}).strict();

export function estimateTextHeight(e:Pick<DesignElement,'text'|'width'|'fontSize'|'lineHeight'|'letterSpacing'|'textDirection'>):number{
 const text=e.text??'',fontSize=e.fontSize??64,lineHeight=e.lineHeight??1.2,extra=fontSize*((e.letterSpacing??0)/1000);
 if(e.textDirection==='vertical'){
  const cols=text.split('\n'),maxChars=Math.max(1,...cols.map(c=>[...c].length));
  return Math.min(16000,Math.max(Math.ceil(fontSize*lineHeight),Math.ceil(maxChars*fontSize*lineHeight+fontSize*0.25)));
 }
 const boxWidth=Math.max(1,e.width);
 let totalLines=0;
 for(const para of text.split('\n')){
  let lineWidth=0,lines=1;
  for(const ch of [...para]){
   const glyph=(ch.codePointAt(0)??0)>0x2e7f?fontSize:fontSize*0.58;
   const step=Math.max(fontSize*0.25,glyph+extra);
   if(lineWidth>0&&lineWidth+step>boxWidth){lines++;lineWidth=step;}
   else lineWidth+=step;
  }
  totalLines+=lines;
 }
 return Math.min(16000,Math.max(Math.ceil(fontSize*lineHeight),Math.ceil(totalLines*fontSize*lineHeight+fontSize*0.25)));
}

export const designOperationSchema=z.discriminatedUnion('type',[
 z.object({type:z.literal('set_layer_effects'),target:targetSchema,presetId:id.optional(),reset:z.boolean().optional(),effects:effectsPatchSchema.optional()}).strict(),
 z.object({type:z.literal('save_effect_preset'),target:targetSchema,presetId:id.trim(),name:z.string().trim().min(1).max(40)}).strict(),
 z.object({type:z.literal('delete_effect_preset'),presetId:id}).strict(),
 z.object({type:z.literal('update_text'),target:targetSchema,value:z.string().max(10000),autoHeight:z.boolean().optional()}).strict(),
 z.object({type:z.literal('replace_image'),target:targetSchema,assetId:id,cropX:n.min(0).max(1).optional(),cropY:n.min(0).max(1).optional()}).strict(),
 z.object({type:z.literal('set_theme_token'),token:id,value:color}).strict(),
 z.object({type:z.literal('set_background'),value:color,gradient:canvasGradientSchema.nullable().optional()}).strict(),
 z.object({type:z.literal('resize_canvas'),layout:z.enum(['canvas','fit']).optional(),width:z.number().int().min(64).max(8000),height:z.number().int().min(64).max(8000)}).strict(),
 z.object({type:z.literal('set_position'),target:targetSchema,x:n,y:n}).strict(),
 z.object({type:z.literal('set_size'),target:targetSchema,width:n.positive(),height:n.positive()}).strict(),
 z.object({type:z.literal('set_rotation'),target:targetSchema,value:n}).strict(),
 z.object({type:z.literal('rename_element'),target:targetSchema,name:z.string().max(200),role:id.nullable().optional()}).strict(),
 z.object({type:z.literal('set_style'),target:targetSchema,style:styleSchema}).strict(),
 z.object({
  type:z.literal('add_text'),
  ...common,
  height:n.positive().optional(),
  autoHeight:z.boolean().describe('Auto-compute height to prevent text overflow (default true when height is omitted)').optional(),
  text:z.string().max(10000),
  fontSize:n.min(1).max(2000).optional(),
  fontFamily:fontFamilySchema.optional(),
  fontWeight:n.min(100).max(900).optional(),
  fontStyle:z.enum(['normal','italic']).optional(),
  underline:z.boolean().optional(),
  linethrough:z.boolean().optional(),
  textTransform:z.enum(['none','uppercase','lowercase']).optional(),
  textDirection:z.enum(['horizontal','vertical']).optional(),
  textGradient:textGradientSchema.optional(),
  stroke:color.optional(),
  strokeWidth:n.min(0).max(100).optional(),
  lineHeight:n.min(.5).max(5).optional(),
  letterSpacing:n.min(-100).max(1000).optional(),
  textAlign:z.enum(['left','center','right']).optional(),
 }).strict(),
 z.object({
  type:z.literal('add_image'),
  ...common,
  assetId:id,
  fit:z.enum(['contain','cover']).default('contain'),
  cropX:n.min(0).max(1).optional(),
  cropY:n.min(0).max(1).optional(),
  radius:n.min(0).max(8000).optional(),
  flipX:z.boolean().optional(),
  flipY:z.boolean().optional(),
  clip:clipSchema.optional(),
  imageEffects:imageEffectsSchema.optional(),
 }).strict(),
 z.object({
  type:z.literal('add_shape'),
  ...common,
  shape:z.enum(['rect','ellipse','line']),
  gradientFill:gradientFillSchema.optional(),
  stroke:color.optional(),
  strokeWidth:n.min(0).max(100).optional(),
  radius:n.min(0).max(8000).optional(),
  points:pointsSchema.optional(),
 }).strict(),
 z.object({type:z.literal('delete_element'),target:targetSchema}).strict(),
 z.object({type:z.literal('duplicate_element'),target:targetSchema,newId:id.optional(),offsetX:n.default(20),offsetY:n.default(20)}).strict(),
 z.object({type:z.literal('group_elements'),targets:z.array(targetSchema).min(2).max(50),id:id.optional(),name:z.string().max(200).default('Group'),role:id.optional()}).strict(),
 z.object({type:z.literal('ungroup_elements'),target:targetSchema}).strict(),
 z.object({type:z.literal('reorder_elements'),target:targetSchema,index:z.number().int().min(0).max(499)}).strict(),
 z.object({type:z.literal('align_elements'),targets:z.array(targetSchema).min(1).max(50),alignment:z.enum(['left','center','right','top','middle','bottom']),relativeTo:z.enum(['canvas','selection']).default('selection')}).strict(),
 z.object({type:z.literal('apply_component'),componentId:id,x:n.default(0),y:n.default(0)}).strict(),
 z.object({type:z.literal('apply_template'),templateId:id}).strict(),
]);
export const MAX_OPERATIONS_PER_BATCH = 200;
export const operationsSchema=z.array(designOperationSchema).min(1).max(MAX_OPERATIONS_PER_BATCH);
export type DesignOperation=z.infer<typeof designOperationSchema>;
export class DesignCommandError extends Error{constructor(readonly code:string,message:string,readonly details?:unknown){super(message);}}
function formatOperationContext(index:number,op:DesignOperation):{prefix:string;meta:Record<string,unknown>}{
 const opId='id' in op && typeof op.id==='string'?op.id:undefined;
 const targetId='target' in op && op.target?.elementId?op.target.elementId:undefined;
 const assetId='assetId' in op && typeof op.assetId==='string'?op.assetId:undefined;
 const tags=[op.type,opId&&`id=${opId}`,targetId&&`target=${targetId}`,assetId&&`assetId=${assetId}`].filter(Boolean).join(', ');
 return {
  prefix:`第 ${index+1} 项 (operations[${index}]: ${tags}) `,
  meta:{operationIndex:index,operationNumber:index+1,operationType:op.type,...(opId?{operationId:opId}:{}),...(targetId?{targetElementId:targetId}:{}),...(assetId?{assetId}:{})},
 };
}
type Entry={element:DesignElement;parent:DesignElement[];ancestors:DesignElement[]};
function entries(es:DesignElement[],ancestors:DesignElement[]=[]):Entry[]{return es.flatMap(element=>[{element,parent:es,ancestors},...entries(element.children??[],[...ancestors,element])]);}
function resolve(d:DesignDocument,t:z.infer<typeof targetSchema>):Entry{
 const all=entries(d.elements),matches=all.filter(({element:e,ancestors:a})=>(!t.elementId||e.id===t.elementId)&&(!t.role||e.role===t.role)&&(!t.groupId||a.some(g=>g.id===t.groupId)));
 if(matches.length!==1)throw new DesignCommandError(matches.length?'ambiguous_target':'target_not_found','Target must match exactly one element',{matches:matches.slice(0,10).map(m=>m.element.id)});
 const found=matches[0];if([...found.ancestors,found.element].some(e=>e.locked||!e.editable))throw new DesignCommandError('locked_element','Element or parent is locked');return found;
}
function assertSubtree(e:DesignElement){if(walkElements([e]).some(x=>x.locked||!x.editable))throw new DesignCommandError('locked_element','Operation affects a locked child');}
export interface CommandResources{assets?:Record<string,{width:number;height:number}>;components?:Record<string,DesignPreset>;templates?:Record<string,DesignDocument>;newId:()=>string}
/** Pure, atomic: all edits happen on a validated clone; callers persist only the returned document. */
export function applyDesignOperations(source:DesignDocument,input:unknown,resources:CommandResources){
 let d=parseDesign(structuredClone(source));const operations=operationsSchema.parse(input),changed=new Set<string>(),warnings:string[]=[];
 const newid=()=>resources.newId();
 function cloneElement(e:DesignElement,links=new Map<string,string>()):DesignElement{if(e.textLink&&!links.has(e.textLink))links.set(e.textLink,newid());const result={...structuredClone(e),id:newid(),...(e.textLink?{textLink:links.get(e.textLink)}:{})};delete result.linkId;if(result.children)result.children=result.children.map(child=>cloneElement(child,links));return result;}
 function image(assetId:string){
  const a=resources.assets?.[assetId];
  if(!a){
   const protectedOnBoard=walkElements(source.elements).some(el=>el.type==='image'&&el.assetId===assetId&&(el.locked||!el.editable||!el.visible));
   if(protectedOnBoard)throw new DesignCommandError('asset_protected',`Asset is unavailable: 此素材 (${assetId}) 仅属于受锁定或隐藏的画稿图层，不可新增引用`,{assetId});
   throw new DesignCommandError('asset_unavailable',`Asset is unavailable (assetId: ${assetId})`,{assetId});
  }
  return{assetId,src:`/api/assets/${assetId}/file`,intrinsicWidth:a.width,intrinsicHeight:a.height};
 }
 for(const [opIndex,op] of operations.entries()){
  try{
  if(op.type==='delete_effect_preset'){
   if(!d.effectPresets?.some(p=>p.id===op.presetId))throw new DesignCommandError('resource_not_found','Unknown project style');
   d.effectPresets=d.effectPresets.filter(p=>p.id!==op.presetId);
   if(!d.effectPresets.length)delete d.effectPresets;
   continue;
  }
  if(op.type==='set_theme_token'){d.theme[op.token]=op.value;if(op.token==='background'&&d.canvas.background!==op.value){d.canvas.background=op.value;delete d.canvas.gradient;}for(const {element:e,ancestors} of entries(d.elements))if(e.fillToken===op.token){if([e,...ancestors].some(x=>x.locked||!x.editable)){warnings.push('受保护图层已跳过：'+e.name);continue;}e.fill=op.value;changed.add(e.id);}continue;}
  if(op.type==='set_background'){
   d.canvas.background=op.value;
   if(op.gradient)d.canvas.gradient=op.gradient;
   else delete d.canvas.gradient;
   continue;
  }
  if(op.type==='resize_canvas'){
   if(op.width*op.height>24_000_000)throw new DesignCommandError('canvas_too_large','画布最多 2400 万像素');
   if(op.layout==='fit'){
    const result=fitArtwork(d,op.width,op.height);
    result.changed.forEach(id=>changed.add(id));
    if(result.skipped.length)warnings.push(`${result.skipped.length} 个受保护图层或组保持原位（${result.skipped.slice(0,3).join('、')}）`);
   }
   d.canvas.width=op.width;d.canvas.height=op.height;continue;
  }
  if(op.type==='apply_template'){if(d.boards?.length||walkElements(d.elements).some(e=>e.locked||!e.editable))throw new DesignCommandError('locked_element','请在新项目中套用模板，保留现有画板和锁定图层');const template=resources.templates?.[op.templateId];if(!template)throw new DesignCommandError('resource_not_found','Template unavailable');d=parseDesign(structuredClone(template));for(const e of walkElements(d.elements))changed.add(e.id);continue;}
  if(op.type==='apply_component'){const c=resources.components?.[op.componentId];if(!c)throw new DesignCommandError('resource_not_found','Component unavailable');const e=instantiatePreset(c,d.canvas,d.theme);e.x=op.x;e.y=op.y;d.elements.push(e);walkElements([e]).forEach(x=>changed.add(x.id));continue;}
  if(op.type==='add_text'||op.type==='add_image'||op.type==='add_shape'){
   const {type,...fields}=op;
   const cleanFields = 'autoHeight' in fields ? (({autoHeight:_,...rest})=>rest)(fields) : fields;
   const e=elementDefaults(type==='add_text'?'text':type==='add_image'?'image':(op as Extract<DesignOperation,{type:'add_shape'}>).shape,{...cleanFields,height:cleanFields.height??200,id:cleanFields.id??newid(),name:cleanFields.name??(type==='add_text'?'Text':type==='add_image'?'Image':'Shape'),fill:cleanFields.fill??'#17191c'});
   if(op.type==='add_text'&&(op.autoHeight||op.height===undefined)){
    const estimated=estimateTextHeight(e);
    e.height=op.height!==undefined?Math.max(op.height,estimated):estimated;
   }
   if(op.type==='add_image')Object.assign(e,image(op.assetId));if(e.fillToken&&d.theme[e.fillToken])e.fill=d.theme[e.fillToken];d.elements.push(e);changed.add(e.id);continue;
  }
  if(op.type==='group_elements'||op.type==='align_elements'){
   const selected=op.targets.map(t=>resolve(d,t));selected.forEach(x=>assertSubtree(x.element));if(new Set(selected.map(x=>x.element.id)).size!==selected.length)throw new DesignCommandError('duplicate_target','Repeated targets');
   if(selected.some(a=>selected.some(b=>b.ancestors.includes(a.element))))throw new DesignCommandError('nested_selection','Select siblings only');
   if(selected.some(a=>a.parent!==selected[0].parent))throw new DesignCommandError('mixed_parents','Targets must share one parent');
   if(op.type==='group_elements'){
    selected.forEach(x=>assertSubtree(x.element));if(selected.some(x=>x.element.rotation!==0))throw new DesignCommandError('rotated_group','Group rotated objects in the web editor');
    const xs=selected.map(s=>s.element),left=Math.min(...xs.map(e=>e.x)),top=Math.min(...xs.map(e=>e.y)),width=Math.max(...xs.map(e=>e.x+e.width))-left,height=Math.max(...xs.map(e=>e.y+e.height))-top;
    const parent=selected[0].parent,index=Math.min(...xs.map(e=>parent.indexOf(e)));xs.forEach(e=>{parent.splice(parent.indexOf(e),1);e.x-=left;e.y-=top;changed.add(e.id);});const group=elementDefaults('group',{id:op.id??newid(),name:op.name,role:op.role,x:left,y:top,width,height,children:xs});parent.splice(index,0,group);changed.add(group.id);
   }else{
    if(op.relativeTo==='canvas'&&selected[0].ancestors.length)throw new DesignCommandError('nested_alignment','Canvas alignment requires root elements');
    const xs=selected.map(s=>s.element),box=op.relativeTo==='canvas'?{left:0,top:0,right:d.canvas.width,bottom:d.canvas.height}:{left:Math.min(...xs.map(e=>e.x)),top:Math.min(...xs.map(e=>e.y)),right:Math.max(...xs.map(e=>e.x+e.width)),bottom:Math.max(...xs.map(e=>e.y+e.height))};
    xs.forEach(e=>{if(op.alignment==='left')e.x=box.left;if(op.alignment==='right')e.x=box.right-e.width;if(op.alignment==='center')e.x=(box.left+box.right-e.width)/2;if(op.alignment==='top')e.y=box.top;if(op.alignment==='bottom')e.y=box.bottom-e.height;if(op.alignment==='middle')e.y=(box.top+box.bottom-e.height)/2;changed.add(e.id);});
   }continue;
  }
  const found=resolve(d,op.target),e=found.element;if(e.children)assertSubtree(e);changed.add(e.id);
  switch(op.type){
   case 'set_layer_effects':{
    if(e.type==='group')throw new DesignCommandError('wrong_type','Select a layer within the group');
    const preset=[...builtInEffectPresets,...d.effectPresets??[]].find(p=>p.id===op.presetId);
    if(op.presetId&&!preset)throw new DesignCommandError('resource_not_found','Unknown effect preset');
    const base=preset?.effects??(op.reset?undefined:e.layerEffects);
    if(!base&&!op.effects)delete e.layerEffects;
    else e.layerEffects=mergeEffects(base,op.effects??{});
    break;
   }
   case 'save_effect_preset':{
    const effects=e.layerEffects;
    if(!effects||!effectKeys.some(k=>effects[k]))throw new DesignCommandError('empty_style','请先添加图层样式');
    (d.effectPresets??=[]).push({id:op.presetId,name:op.name,effects:structuredClone(effects)});
    break;
   }
   case 'update_text':if(e.type!=='text')throw new DesignCommandError('wrong_type','Target is not text');e.text=op.value;if(op.autoHeight)e.height=estimateTextHeight(e);if(e.textLink)for(const linked of entries(d.elements).filter(x=>x.element.type==='text'&&x.element.textLink===e.textLink)){resolve(d,{elementId:linked.element.id});linked.element.text=op.value;if(op.autoHeight)linked.element.height=estimateTextHeight(linked.element);changed.add(linked.element.id);}break;
   case 'replace_image':if(e.type!=='image')throw new DesignCommandError('wrong_type','Target is not image');delete e.rawSource;delete e.portrait;if(e.program?.kind!=='edit')delete e.program;Object.assign(e,image(op.assetId),{cropX:op.cropX??e.cropX,cropY:op.cropY??e.cropY});break;
   case 'set_position':e.x=op.x;e.y=op.y;break;
   case 'set_size':e.width=op.width;e.height=op.height;break;
   case 'set_rotation':e.rotation=op.value;break;
   case 'rename_element':e.name=op.name;if(op.role===null)delete e.role;else if(op.role!==undefined)e.role=op.role;break;
   case 'set_style':{
    const {shadow,textGradient,gradientFill,clip,portrait,imageEffects,fadeMask,adjustments,adjustment,autoHeight,...rest}=op.style;
    if(rest.clipToBelow&&found.parent.indexOf(e)===0)throw new DesignCommandError('missing_clip_base','No layer below this target');
    if(adjustment || adjustments!==undefined){
     if(e.type!=='image'&&e.type!=='group')throw new DesignCommandError('wrong_type','请选择图片或图层组');
     if(adjustment && adjustments!==undefined)throw new DesignCommandError('invalid_operation','请选择单项或完整调整列表');
     if(adjustment){
      const list=e.adjustments??=[];
      const index=list.findIndex(a=>a.id===adjustment.id);
      if(index<0)list.push(adjustment);else list[index]=adjustment;
     }else if(adjustments?.length)e.adjustments=adjustments;
     else delete e.adjustments;
    }
    Object.assign(e,rest);
    if(fadeMask===null)delete e.fadeMask;else if(fadeMask!==undefined)e.fadeMask=fadeMask;
    if(shadow===null)delete e.shadow;else if(shadow!==undefined)e.shadow=shadow;
    if(textGradient===null)delete e.textGradient;else if(textGradient!==undefined)e.textGradient=textGradient;
    if(gradientFill===null)delete e.gradientFill;else if(gradientFill!==undefined)e.gradientFill=gradientFill;
    if(clip===null)delete e.clip;else if(clip!==undefined)e.clip=clip;
    if(portrait!==undefined){
     if(e.type!=='image')throw new DesignCommandError('wrong_type','人像精修只用于图片');
     if(portrait===null)delete e.portrait;
     else {
      const merged={...e.portrait,...portrait};
      if(!merged.face&&['smooth','even','tone','eyes','iris','lips','exposure'].some(k=>portrait[k as keyof typeof portrait]))throw new DesignCommandError('invalid_operation','请先定位人脸或提供 face.box');
      e.portrait=merged;
     }
    }
    if(imageEffects===null)delete e.imageEffects;else if(imageEffects!==undefined)e.imageEffects={...e.imageEffects,...imageEffects};
    if(op.style.fillToken&&e.fillToken&&d.theme[e.fillToken]&&op.style.fill===undefined)e.fill=d.theme[e.fillToken];
    if(autoHeight&&e.type==='text')e.height=estimateTextHeight(e);
    break;
   }
   case 'delete_element':assertSubtree(e);found.parent.splice(found.parent.indexOf(e),1);break;
   case 'duplicate_element':{assertSubtree(e);const copy=cloneElement(e);if(op.newId)copy.id=op.newId;copy.x+=op.offsetX;copy.y+=op.offsetY;found.parent.splice(found.parent.indexOf(e)+1,0,copy);walkElements([copy]).forEach(x=>changed.add(x.id));break;}
   case 'ungroup_elements':{
    if(e.adjustments?.length)throw new DesignCommandError('adjusted_group','请先移除组上的调整图层，再解组。');
    if(e.type!=='group')throw new DesignCommandError('wrong_type','Target is not a group');
    assertSubtree(e);
    if(e.rotation!==0)throw new DesignCommandError('rotated_group','Ungroup rotated groups in the web editor');
    const idx=found.parent.indexOf(e),sx=e.intrinsicWidth?e.width/e.intrinsicWidth:1,sy=e.intrinsicHeight?e.height/e.intrinsicHeight:1;
    const kids=(e.children??[]).map(child=>{const copy=structuredClone(child);copy.x=e.x+copy.x*sx;copy.y=e.y+copy.y*sy;copy.width=Math.max(1,copy.width*sx);copy.height=Math.max(1,copy.height*sy);scaleLayerEffects(copy.layerEffects,Math.min(sx,sy));changed.add(copy.id);return copy;});
    found.parent.splice(idx,1,...kids);
    break;
   }
   case 'reorder_elements':found.parent.splice(found.parent.indexOf(e),1);found.parent.splice(Math.min(op.index,found.parent.length),0,e);break;
  }
  }catch(err){
   const {prefix,meta}=formatOperationContext(opIndex,op);
   if(err instanceof DesignCommandError){
    const merged=typeof err.details==='object'&&err.details!==null?{...meta,...(err.details as Record<string,unknown>)}:meta;
    throw new DesignCommandError(err.code,err.message.startsWith('第 ')?err.message:prefix+err.message,merged);
   }
   if(err instanceof Error&&!err.message.startsWith('第 '))throw new Error(prefix+err.message,{cause:err});
   throw err;
  }
 }
 syncLinks(source,d,id=>changed.add(id));
 return{design:parseDesign(d),changedElementIds:[...changed],warnings};
}
