export {getBuiltInPresets} from './catalog';
import {z} from 'zod';
import {blankDesign,elementDefaults,parseDesign,type DesignDocument,type DesignElement} from '../index';
import type {PresetNode,PresetRecipe} from './recipe-types';
export type {PresetNode,PresetRecipe} from './recipe-types';
export type PresetKind='typography'|'component';
export interface PresetField {elementId:string;label:string;kind:'text'|'image';}
interface PresetBase {
  id:string;version:1;name:string;category:string;tags:string[];design:DesignDocument;
  editableFields:PresetField[];scope:'builtin'|'personal'|'workspace';ownerId?:string;createdAt?:string;
}
export interface TypographyPreset extends PresetBase {kind:'typography';defaultFonts:string[];}
export interface ComponentPreset extends PresetBase {kind:'component';componentType:string;}
export type DesignPreset=TypographyPreset|ComponentPreset;
export interface ThemePreset {id:string;version:1;name:string;colors:Record<string,string>;gradient?:DesignDocument['canvas']['gradient'];}
export const builtInThemes:ThemePreset[]=[
 {id:'theme-lime',version:1,name:'荧光与米白',colors:{primary:'#bdff41',background:'#f4f0e9',textPrimary:'#17191b',accent:'#bdff41'}},
 {id:'theme-orange',version:1,name:'暖橘与纸色',colors:{primary:'#fd6b3b',background:'#eee4d4',textPrimary:'#26221d',accent:'#fd6b3b'}},
 {id:'theme-violet',version:1,name:'紫夜',colors:{primary:'#b9a1ff',background:'#191822',textPrimary:'#f1ecff',accent:'#b9a1ff'}},
 {id:'theme-forest',version:1,name:'森林',colors:{primary:'#2e6b57',background:'#f3f2e9',textPrimary:'#183b30',accent:'#2e6b57'}},
 {id:'theme-archive-lime',version:1,name:'科研 · 荧光档案',colors:{primary:'#bfff35',background:'#f0efea',textPrimary:'#111214',textSecondary:'#777b79',accent:'#bfff35'}},
 {id:'theme-archive-orange',version:1,name:'科研 · 材料实验',colors:{primary:'#ff812d',background:'#f8f9f7',textPrimary:'#111214',textSecondary:'#777b79',accent:'#ff812d'}},
 {id:'theme-archive-blue',version:1,name:'科研 · 数据蓝',colors:{primary:'#4279ff',background:'#f0f2f4',textPrimary:'#111214',textSecondary:'#69717b',accent:'#4279ff'}},
 {id:'theme-deconstruct-red',version:1,name:'解构 · 米白与红',colors:{primary:'#e94334',background:'#f0ebe2',textPrimary:'#171715',textSecondary:'#6c6561',accent:'#e94334'}},
 {id:'theme-deconstruct-cobalt',version:1,name:'解构 · 钴蓝与银',colors:{primary:'#2456d8',background:'#dfe3e8',textPrimary:'#111723',textSecondary:'#667080',accent:'#2456d8'}},
 {id:'theme-deconstruct-paper',version:1,name:'解构 · 纸张与橙',colors:{primary:'#dc582b',background:'#e8d7bb',textPrimary:'#35271e',textSecondary:'#78644f',accent:'#dc582b'}},
 {id:'theme-deconstruct-orange',version:1,name:'解构 · 黑与橙',colors:{primary:'#ff812d',background:'#161719',textPrimary:'#f7f6f0',textSecondary:'#a3a4a2',accent:'#ff812d'}}
];
export function walkElements(elements: DesignElement[]): DesignElement[] {
  const result: DesignElement[] = [];
  function visit(list: DesignElement[]) {
    for (const element of list) {
      result.push(element);
      if (element.children) visit(element.children);
    }
  }
  visit(elements);
  return result;
}
export function findDesignElement(elements: DesignElement[], id: string): DesignElement | undefined {
  for (const element of elements) {
    if (element.id === id) return element;
    const child = element.children && findDesignElement(element.children, id);
    if (child) return child;
  }
}
export function displayText(e:DesignElement):string {
  let text=e.text??'';
  if(e.textTransform==='uppercase')text=text.toLocaleUpperCase();
  if(e.textTransform==='lowercase')text=text.toLocaleLowerCase();
  // Vertical mode is an upright, single-column composition, preserving source text.
  if(e.textDirection==='vertical')text=Array.from(text.replaceAll('\n','')).join('\n');
  return text;
}
function fields(design:DesignDocument):PresetField[]{return walkElements(design.elements).filter(e=>e.editable&&!e.locked&&(e.type==='text'||e.type==='image')).map(e=>({elementId:e.id,label:e.name,kind:e.type as 'text'|'image'}));}
function meta(kind:PresetKind,design:DesignDocument){return kind==='typography'?{kind,defaultFonts:[...new Set(walkElements(design.elements).filter(e=>e.type==='text').map(e=>e.fontFamily??'Noto Sans SC'))]}:{kind,componentType:'commercial'};}
export function presetFromRecipe(recipe:PresetRecipe,kind:PresetKind):DesignPreset {
  let n=0;
  function node(e:PresetNode):DesignElement{const {children,...properties}=e;return elementDefaults(e.type,{fill:'#172126',...Object.fromEntries(Object.entries(properties).filter(([,value])=>value!==undefined)),id:`${recipe.id}-${++n}`,editable:e.editable??e.type==='text',...(children?{children:children.map(node)}:{})});}
  const design=parseDesign({...blankDesign(recipe.width,recipe.height),canvas:{width:recipe.width,height:recipe.height,background:recipe.background??'transparent'},elements:recipe.elements.map(node)});
  return {id:recipe.id,version:1,name:recipe.name,category:recipe.category,tags:recipe.tags??[],design,editableFields:fields(design),scope:'builtin',...meta(kind,design)} as DesignPreset;
}
/** Preset IDs never enter a live document. Every descendant gets a fresh ID. */
export function instantiatePreset(preset:DesignPreset,canvas:DesignDocument['canvas'],theme:Record<string,string>={}):DesignElement {
  const design=parseDesign(preset.design),width=design.canvas.width,height=design.canvas.height;
  const scale=Math.min(1,canvas.width*.84/width,canvas.height*.72/height);
  const links=new Map<string,string>();
  function brightness(color:string){const hex=color.replace('#','');const full=hex.length===3?hex.split('').map(c=>c+c).join(''):hex;return /^[a-f\d]{6}$/i.test(full)?(.2126*parseInt(full.slice(0,2),16)+.7152*parseInt(full.slice(2,4),16)+.0722*parseInt(full.slice(4,6),16))/255:1;}
  function cloneList(elements:DesignElement[],base:string):DesignElement[]{const backdrops:DesignElement[]=[];return elements.map(e=>{
    if(e.textLink&&!links.has(e.textLink))links.set(e.textLink,crypto.randomUUID());
    const cx=e.x+e.width/2,cy=e.y+Math.min(e.height,(e.fontSize??e.height)*1.2)/2;
    const backdrop=[...backdrops].reverse().find(b=>cx>=b.x&&cx<=b.x+b.width&&cy>=b.y&&cy<=b.y+b.height)?.fill??base;
    const copy:DesignElement={...structuredClone(e),id:crypto.randomUUID(),...(e.textLink?{textLink:links.get(e.textLink)}:{}),...(e.children?{children:cloneList(e.children,backdrop)}:{})};
    // Built-in ink adapts on dark canvases while text over an opaque card keeps its own contrast.
    if(preset.scope==='builtin'&&brightness(backdrop)<.28){const light=theme.textPrimary&&brightness(theme.textPrimary)>.65?theme.textPrimary:'#f0f2ff';if((e.type==='text'||e.type==='line')&&brightness(e.fill)<.3&&!e.textGradient)copy.fill=light;if(e.stroke&&brightness(e.stroke)<.3&&(e.type==='line'||e.fill==='transparent'))copy.stroke=light;}
    if(e.type==='rect'&&!e.rotation&&e.opacity>=.95&&e.visible&&/^#[a-f\d]{6}$/i.test(e.fill))backdrops.push(e);
    return copy;
  });}
  return elementDefaults('group',{name:preset.name,x:(canvas.width-width*scale)/2,y:(canvas.height-height*scale)/2,width:width*scale,height:height*scale,intrinsicWidth:width,intrinsicHeight:height,fill:'transparent',children:cloneList(design.elements,canvas.gradient?.from??canvas.background)});
}
export const presetInputSchema=z.object({kind:z.enum(['typography','component']),name:z.string().trim().min(1).max(120),category:z.string().trim().min(1).max(80),tags:z.array(z.string().trim().min(1).max(60)).max(20).default([]),scope:z.enum(['personal','workspace']).default('personal'),design:z.unknown()});
export function parsePresetInput(input:unknown){
  const data=presetInputSchema.parse(input),design=parseDesign(data.design),all=walkElements(design.elements);
  if(!all.length)throw new Error('预设至少需要一个图层');
  if(data.kind==='typography'&&(!all.some(e=>e.type==='text')||all.some(e=>e.type==='image')))throw new Error('文字预设需要文字，可含装饰图形，请将图片保存为设计组件');
  return {...data,design};
}
export function hydratePreset(input:ReturnType<typeof parsePresetInput>,extra:{id:string;ownerId?:string;createdAt?:string}):DesignPreset{return {...input,...extra,version:1,editableFields:fields(input.design),...meta(input.kind,input.design)} as DesignPreset;}
/** Capture selection in local coordinates, including rotated corners and nested groups. */
export function designFromSelection(elements:DesignElement[]):DesignDocument {
  if(!elements.length)throw new Error('请先选择文字或组合');
  const points=elements.flatMap(e=>{const a=e.rotation*Math.PI/180;return [[0,0],[e.width,0],[0,e.height],[e.width,e.height]].map(([x,y])=>({x:e.x+x*Math.cos(a)-y*Math.sin(a),y:e.y+x*Math.sin(a)+y*Math.cos(a)}));});
  const left=Math.min(...points.map(p=>p.x))-16,top=Math.min(...points.map(p=>p.y))-16;
  const width=Math.max(64,Math.ceil(Math.max(...points.map(p=>p.x))-left+16)),height=Math.max(64,Math.ceil(Math.max(...points.map(p=>p.y))-top+16));
  return parseDesign({...blankDesign(width,height),canvas:{width,height,background:'transparent'},elements:elements.map(e=>({...structuredClone(e),x:e.x-left,y:e.y-top}))});
}
