import {insertAtSelection,nextLayerName,pathTo,reorderLayer,standalone,reid,ungroupChildren} from './layerTree';
import {create} from 'zustand';
import {rotatedBounds} from '../canvas/geometry';
import {syncLinks,applyDesignOperations,blankDesign,cloneDesign,elementDefaults,parseDesign,walkElements,findDesignElement as findElement,type DesignDocument,type DesignElement} from '@poster/design-schema';
export type GroupAction='group'|'ungroup';
type Store={
 programWrite?:Promise<boolean>;
 programPreview?:{base:DesignDocument;design:DesignDocument};
 aspectLocked:boolean;
 present:DesignDocument;past:DesignDocument[];future:DesignDocument[];revision:number;
 solo?:string;menu?:{id:string;x:number;y:number};
 maskSelection?:DesignElement['brushMask'];
 styleClipboard?:DesignElement['layerEffects'];
 sliderRevision?:number;
 selected:string[];groupChild:string|null;clipboard:DesignElement[];
 reset:(d:DesignDocument)=>void;commit:(d:DesignDocument,selected?:string[],reviewed?:DesignDocument)=>void;
 update:(fn:(d:DesignDocument)=>void)=>void;select:(ids:string[],groupChild?:string)=>void;
 undo:()=>void;redo:()=>void;patch:(id:string,p:Partial<DesignElement>)=>void;
 add:(e:DesignElement)=>void;insert:(e:DesignElement)=>string|undefined;createGroup:(wrapSingle?:boolean)=>string|undefined;remove:()=>void;copy:()=>void;paste:(preservePosition?:boolean)=>void;duplicate:()=>void;
 reorder:(id:string,move:'up'|'down'|'top'|'bottom')=>void;
 align:(axis:'left'|'center'|'right'|'top'|'middle'|'bottom')=>void;distribute:(axis:'x'|'y')=>void;
 group:()=>void;ungroup:()=>void;theme:(colors:Record<string,string>)=>void;
};
function selectionIn(present:DesignDocument,selection:Pick<Store,'selected'|'groupChild'>){
 const selected=selection.selected.filter(id=>present.elements.some(e=>e.id===id));
 const group=selected.length===1?present.elements.find(e=>e.id===selected[0]&&e.type==='group'):undefined;
 const child=selection.groupChild;
 return {selected,groupChild:child&&findElement(group?.children??[],child)?child:null};
}
// Snapshots are immutable. Store just their length, never a second serialized history.
const historySize = new WeakMap<DesignDocument, number>();
function limit(past: DesignDocument[]) {
  let bytes = 0, first = past.length;
  while (first > 0 && past.length - first < 50) {
    const doc = past[first - 1];
    let size = historySize.get(doc);
    if (size === undefined) {
      size = JSON.stringify(doc).length;
      historySize.set(doc, size);
    }
    if ((bytes += size) >= 24_000_000) break;
    first--;
  }
  return past.slice(first);
}
export function linkedCopy(layer:DesignElement){
 const result=reid(layer);
 const originals=walkElements([layer]),copies=walkElements([result]);
 for(const [i,e] of originals.entries()){
  if(e.type==='group'||!e.editable||e.locked)continue;
  copies[i].linkId=e.linkId??=crypto.randomUUID();
 }
 result.x=Math.min(result.x+24,20000);result.y=Math.min(result.y+24,20000);
 result.name=(layer.name+' · 关联').slice(0,200);return result;
}
function copySelection(state:Store){
 const links=new Map<string,string>();
 const ids=state.groupChild?[state.groupChild]:state.present.elements.filter(e=>state.selected.includes(e.id)).map(e=>e.id);
 return ids.map(id=>standalone(state.present.elements,id,links));
}
function insertCopies(state:Store,source:DesignElement[],offset=24){
 const links=new Map<string,string>();
 const elements=source.map(e=>({...reid(e,links),x:e.x+offset,y:e.y+offset}));
 if(!elements.length)return;
 state.update(d=>d.elements.push(...elements));
 state.select(elements.map(e=>e.id));
}
export const useEditor=create<Store>((set,get)=>({aspectLocked:false,present:blankDesign(),past:[],future:[],selected:[],groupChild:null,clipboard:[],revision:0,
 reset:d=>set({maskSelection:undefined,solo:undefined,menu:undefined,sliderRevision:undefined,present:cloneDesign(d),past:[],future:[],selected:[],groupChild:null,revision:0}),
 commit:(d,selected,reviewed)=>{
  const state=get(),next=parseDesign(d);
  syncLinks(state.present,next);
  const signature=JSON.stringify(next);
  if(reviewed&&signature!==JSON.stringify(parseDesign(reviewed)))throw Error('联动结果已改变，请重新审阅');
  const previous=JSON.stringify(state.present);
  if(signature===previous)return;
  historySize.set(state.present,previous.length);
  const selection=selectionIn(next,selected?{selected,groupChild:null}:state);
  // A continuous range drag should have one undo step, even with live canvas updates.
  const dragging=state.sliderRevision!==undefined;
  const past=dragging&&state.sliderRevision!==state.revision?state.past:limit([...state.past,state.present]);
  set({solo:state.solo&&findElement(next.elements,state.solo)?.visible?state.solo:undefined,present:next,...selection,past,future:[],revision:state.revision+1});
 },
 update:fn=>{const d=cloneDesign(get().present);fn(d);get().commit(d);},
 select:(selected,groupChild)=>set(selectionIn(get().present,{selected,groupChild:groupChild??null})),
 undo:()=>{const s=get();if(!s.past.length)return;const present=s.past[s.past.length-1];set({solo:undefined,sliderRevision:undefined,present,...selectionIn(present,s),past:s.past.slice(0,-1),future:[s.present,...s.future],revision:s.revision+1});},
 redo:()=>{const s=get();if(!s.future.length)return;const present=s.future[0];set({solo:undefined,sliderRevision:undefined,present,...selectionIn(present,s),past:limit([...s.past,s.present]),future:s.future.slice(1),revision:s.revision+1});},
 patch:(id,p)=>get().update(d=>{const e=findElement(d.elements,id);if(!e)return;if(p.src && p.src!==e.src && !p.portrait)delete e.portrait;if(p.src && p.src!==e.src && !p.rawSource)delete e.rawSource;if(p.src && p.src!==e.src && !p.program && e.program?.kind!=='edit')delete e.program;const next={...p};
  if(get().aspectLocked && e.type!=='group' && (p.width!==undefined)!==(p.height!==undefined)){
    const ratio = p.width!==undefined ? p.width/e.width : p.height!/e.height;
    const scale = Math.min(16000/Math.max(e.width,e.height),Math.max(1/Math.min(e.width,e.height),ratio));
    next.width=e.width*scale; next.height=e.height*scale;
  }
  if(e.type==='group'&&(p.width!==undefined||p.height!==undefined)){
  next.intrinsicWidth??=e.intrinsicWidth??e.width;
  next.intrinsicHeight??=e.intrinsicHeight??e.height;
  if(p.width!==undefined&&p.height===undefined)next.height=e.height*p.width/e.width;
  if(p.height!==undefined&&p.width===undefined)next.width=e.width*p.height/e.height;
 }Object.assign(e,next);if(e.type==='text'&&e.textLink){const root=d.elements.find(root=>!!findElement([root],id));const linkedKeys=['text','fontFamily','fontSize','fontWeight','fontStyle','textAlign','lineHeight','letterSpacing','textTransform','textDirection','width','height'] as const;const linked=Object.fromEntries(linkedKeys.filter(key=>key in next).map(key=>[key,next[key]]));if(root)for(const peer of walkElements([root]))if(peer.type==='text'&&peer.textLink===e.textLink&&!peer.locked)Object.assign(peer,linked);}}),
 add:e=>{get().update(d=>d.elements.push(e));get().select([e.id]);},
 insert:e=>{
  const state=get(),d=cloneDesign(state.present);
  const placed=insertAtSelection(d,e,state);
  state.commit(d,placed.selected);
  if(placed.groupChild)get().select(placed.selected,placed.groupChild);
  return placed.expandGroup;
 },
 createGroup:wrapSingle=>{
  const state=get(),{present,selected,groupChild}=state;
  const unlocked=present.elements.filter(e=>selected.includes(e.id)&&!e.locked);
  if(!groupChild&&unlocked.length>=2){state.group();return get().selected[0];}
  if(wrapSingle&&!groupChild&&unlocked.length===1&&!unlocked[0].clipToBelow){
   const member=unlocked[0],b=elementBounds(member);
   const group=elementDefaults('group',{
    name:nextLayerName(present.elements,'图层组'),
    x:b.left,y:b.top,width:b.width,height:b.height,intrinsicWidth:b.width,intrinsicHeight:b.height,fill:'transparent',
    children:[{...member,x:member.x-b.left,y:member.y-b.top}],
   });
   const elements=present.elements.map(e=>e.id===member.id?group:e);
   state.commit({...present,elements},[group.id]);
   return group.id;
  }
  const empty=elementDefaults('group',{
   name:nextLayerName(present.elements,'图层组'),
   x:0,y:0,width:present.canvas.width,height:present.canvas.height,
   intrinsicWidth:present.canvas.width,intrinsicHeight:present.canvas.height,
   fill:'transparent',children:[],
  });
  state.insert(empty);
  return empty.id;
 },
 remove:()=>{
  const state=get();
  if(state.groupChild){
   const path=pathTo(state.present.elements,state.groupChild);
   if(path.length>1&&!path.some(x=>x.locked)){
    const rootId=path[0].id,childId=state.groupChild;
    state.update(d=>{
     const parent=pathTo(d.elements,childId).at(-2);
     if(!parent?.children)return;
     parent.children=parent.children.filter(c=>c.id!==childId);
     if(parent.children[0]?.clipToBelow)delete parent.children[0].clipToBelow;
    });
    get().select([rootId]);
    return;
   }
  }
  const ids=state.selected;
  state.update(d=>{
   d.elements=d.elements.filter(e=>!ids.includes(e.id)||e.locked);
   if(d.elements[0]?.clipToBelow)delete d.elements[0].clipToBelow;
  });
  get().select([]);
 },
 copy:()=>set({clipboard:copySelection(get())}),
 paste:preserve=>insertCopies(get(),get().clipboard,preserve?0:24),
 duplicate:()=>insertCopies(get(),copySelection(get())),
 reorder:(id,move)=>get().update(d=>reorderLayer(d.elements,id,move)),
 align:axis=>get().update(d=>{
  const es=d.elements.filter(e=>get().selected.includes(e.id)&&!e.locked),boxes=es.map(e=>({e,b:elementBounds(e)}));if(!es.length)return;
  const left=es.length===1?0:Math.min(...boxes.map(v=>v.b.left)),top=es.length===1?0:Math.min(...boxes.map(v=>v.b.top)),right=es.length===1?d.canvas.width:Math.max(...boxes.map(v=>v.b.right)),bottom=es.length===1?d.canvas.height:Math.max(...boxes.map(v=>v.b.bottom));
  for(const {e,b}of boxes){if(axis==='left')e.x+=left-b.left;if(axis==='right')e.x+=right-b.right;if(axis==='center')e.x+=(left+right-b.left-b.right)/2;if(axis==='top')e.y+=top-b.top;if(axis==='bottom')e.y+=bottom-b.bottom;if(axis==='middle')e.y+=(top+bottom-b.top-b.bottom)/2;}
 }),
 distribute:axis=>get().update(d=>{
  const es=d.elements.filter(e=>get().selected.includes(e.id)&&!e.locked).map(e=>({e,b:elementBounds(e)})).sort((a,b)=>axis==='x'?a.b.left-b.b.left:a.b.top-b.b.top);if(es.length<3)return;
  const start=axis==='x'?es[0].b.left:es[0].b.top,end=Math.max(...es.map(v=>axis==='x'?v.b.right:v.b.bottom)),gap=(end-start-es.reduce((sum,v)=>sum+(axis==='x'?v.b.width:v.b.height),0))/(es.length-1);let position=start;
  for(const {e,b}of es){e[axis]+=position-(axis==='x'?b.left:b.top);position+=(axis==='x'?b.width:b.height)+gap;}
 }),
 group:()=>{
  const {present,selected,commit}=get();
  const members=present.elements.filter(e=>selected.includes(e.id)&&!e.locked);
  const top=members.at(-1);
  if(members.length<2||!top)return;
  const bounds=members.map(elementBounds);
  const x=Math.min(...bounds.map(b=>b.left)),y=Math.min(...bounds.map(b=>b.top));
  const width=Math.max(...bounds.map(b=>b.right))-x,height=Math.max(...bounds.map(b=>b.bottom))-y;
  const group=elementDefaults('group',{
   name:'图层组',x,y,width,height,intrinsicWidth:width,intrinsicHeight:height,fill:'transparent',
   children:members.map(e=>({...e,x:e.x-x,y:e.y-y})),
  });
  const ids=new Set(members.map(e=>e.id));
  const elements=present.elements.flatMap(e=>e===top?[group]:ids.has(e.id)?[]:[e]);
  commit({...present,elements},[group.id]);
 },
 ungroup:()=>{
  const {present,selected,commit}=get();
  const nextIds:string[]=[];
  const elements=present.elements.flatMap(e=>{
   if(!selected.includes(e.id))return [e];
   if(e.type!=='group'||e.locked){nextIds.push(e.id);return [e];}
   if(e.adjustments?.length)throw Error('请先移除组上的调整图层，再解组。');
   const children=ungroupChildren(e);
   nextIds.push(...children.map(child=>child.id));
   return children;
  });
  commit({...present,elements},nextIds);
 },
 theme:colors=>{const operations=Object.entries(colors).map(([token,value])=>({type:'set_theme_token' as const,token,value}));if(operations.length)get().commit(applyDesignOperations(get().present,operations,{newId:()=>crypto.randomUUID()}).design);}
}));

export function elementBounds(e:DesignElement){const stroke=e.type==='image'||e.type==='group'?0:e.strokeWidth??(e.type==='line'?2:0);return rotatedBounds({...e,width:e.width+stroke,height:e.height+stroke});}
