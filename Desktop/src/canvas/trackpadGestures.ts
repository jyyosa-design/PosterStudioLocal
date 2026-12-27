import {normalizeWheel,wheelZoom,type ViewPoint} from './view-math';
export interface ViewportActions{frameBatched?:boolean;getZoom:()=>number;zoomAt:(zoom:number,point:ViewPoint)=>void;pan:(dx:number,dy:number)=>void;isTextEditing:()=>boolean}
type Gesture=Event&{scale?:number;clientX?:number;clientY?:number};
/** Only this workspace owns wheel/gesture cancellation; keyboard listeners only arm the hand tool. */
export function attachTrackpadGestures(host:HTMLElement,view:ViewportActions){
 let inside=false,space=false,drag:{id:number;x:number;y:number}|null=null,lastPointer:ViewPoint|undefined;
 let gesture:{zoom:number;scale:number}|null=null,suppressWheelUntil=0;
 const originalCursor=host.style.cursor;
 let pinchFrame=0,pinchQueue:{delta:number;point:ViewPoint}[]=[];
 function clearPinch(){if(pinchFrame)cancelAnimationFrame(pinchFrame);pinchFrame=0;pinchQueue=[];}
 function flushPinch(){pinchFrame=0;const queue=pinchQueue;pinchQueue=[];if(gesture||document.querySelector('dialog[open],[role="dialog"][aria-modal="true"]'))return;for(const item of queue)view.zoomAt(wheelZoom(view.getZoom(),item.delta),item.point);}
 const editable='input:not([data-viewport-surface]),textarea,select,button,[contenteditable]:not([contenteditable="false"]),dialog,[role="dialog"],[data-viewport-ignore]';
 function ignored(event:Event){return !!document.querySelector('dialog[open],[role="dialog"][aria-modal="true"]')||(event.target instanceof Element&&!!event.target.closest(editable));}
 function cancel(event:Event){if(!event.cancelable)return false;event.preventDefault();event.stopPropagation();return true;}
 function point(event:{clientX?:number;clientY?:number}):ViewPoint{
  const box=host.getBoundingClientRect();
  if(Number.isFinite(event.clientX)&&Number.isFinite(event.clientY)&&event.clientX!>=box.left&&event.clientX!<=box.right&&event.clientY!>=box.top&&event.clientY!<=box.bottom)return{x:event.clientX!-box.left,y:event.clientY!-box.top};
  return lastPointer??{x:box.width/2,y:box.height/2};
 }
 function wheel(event:WheelEvent){
  if(ignored(event)||!cancel(event))return;
  // Safari sends gesture and sometimes wheel for the same physical pinch.
  const pinch=event.ctrlKey||event.metaKey||event.altKey;
  if(gesture||(pinch&&performance.now()<suppressWheelUntil)||drag||event.buttons)return;
  if(!pinch&&view.isTextEditing())return;
  const delta=normalizeWheel(event.deltaX,event.deltaY,event.deltaMode,host.clientWidth,host.clientHeight);
  // Fabric already batches rendering. Queueing the transform one frame later
  // can paint a pending pan at the previous scale and rebuild groups twice.
  // Safari needs the delay to let gesturestart cancel its duplicate wheel.
  if(pinch && view.frameBatched && !('GestureEvent' in window)){
   view.zoomAt(wheelZoom(view.getZoom(),delta.y),point(event));
   return;
  }
  if(pinch){pinchQueue.push({delta:delta.y,point:point(event)});if(!pinchFrame)pinchFrame=requestAnimationFrame(flushPinch);}
  else{if(pinchFrame){cancelAnimationFrame(pinchFrame);flushPinch();}view.pan(-delta.x,-delta.y);}
 }
 function gestureStart(event:Event){
  if(ignored(event)||!cancel(event))return;
  clearPinch();const e=event as Gesture;gesture={zoom:view.getZoom(),scale:Number.isFinite(e.scale)&&e.scale!>0?e.scale!:1};
 }
 function gestureChange(event:Event){
  if(!gesture||ignored(event)||!cancel(event))return;
  const e=event as Gesture;if(Number.isFinite(e.scale)&&e.scale!>0)view.zoomAt(gesture.zoom*e.scale!/gesture.scale,point(e));
 }
 function gestureEnd(event:Event){if(!gesture)return;if(!ignored(event))cancel(event);gesture=null;suppressWheelUntil=performance.now()+120;}
 function cursor(){host.style.cursor=drag?'grabbing':space?'grab':originalCursor;host.classList.toggle('is-hand-ready',space&&!drag);host.classList.toggle('is-hand-panning',!!drag);}
 function endDrag(){if(drag&&host.hasPointerCapture(drag.id))host.releasePointerCapture(drag.id);drag=null;cursor();}
 function enter(){inside=true;}
 function leave(){inside=false;if(!drag){space=false;cursor();}}
 function down(event:PointerEvent){
  if(!space||event.button!==0||ignored(event)||view.isTextEditing()||!cancel(event))return;
  drag={id:event.pointerId,x:event.clientX,y:event.clientY};host.setPointerCapture(event.pointerId);cursor();
 }
 function move(event:PointerEvent){
  lastPointer=point(event);if(!drag||drag.id!==event.pointerId)return;
  if(ignored(event)){endDrag();return;}cancel(event);view.pan(event.clientX-drag.x,event.clientY-drag.y);drag.x=event.clientX;drag.y=event.clientY;
 }
 function up(event:PointerEvent){if(drag?.id===event.pointerId){cancel(event);endDrag();}}
 function keydown(event:KeyboardEvent){if(event.code!=='Space'||!inside||event.metaKey||event.ctrlKey||event.altKey||ignored(event)||view.isTextEditing())return;event.preventDefault();space=true;cursor();}
 function keyup(event:KeyboardEvent){if(event.code==='Space'){space=false;cursor();}}
 function reset(){clearPinch();space=false;gesture=null;suppressWheelUntil=0;endDrag();}
 const options={capture:true,passive:false};
 host.addEventListener('wheel',wheel,options);
 for(const [name,fn]of [['gesturestart',gestureStart],['gesturechange',gestureChange],['gestureend',gestureEnd]]as const)host.addEventListener(name,fn,options);
 host.addEventListener('pointerenter',enter);host.addEventListener('pointerleave',leave);
 host.addEventListener('pointerdown',down,options);host.addEventListener('pointermove',move,options);host.addEventListener('pointerup',up,options);host.addEventListener('pointercancel',up,options);host.addEventListener('lostpointercapture',endDrag);
 window.addEventListener('keydown',keydown);window.addEventListener('keyup',keyup);window.addEventListener('blur',reset);
 return()=>{reset();host.removeEventListener('wheel',wheel,true);for(const[name,fn]of [['gesturestart',gestureStart],['gesturechange',gestureChange],['gestureend',gestureEnd]]as const)host.removeEventListener(name,fn,true);host.removeEventListener('pointerenter',enter);host.removeEventListener('pointerleave',leave);host.removeEventListener('pointerdown',down,true);host.removeEventListener('pointermove',move,true);host.removeEventListener('pointerup',up,true);host.removeEventListener('pointercancel',up,true);host.removeEventListener('lostpointercapture',endDrag);window.removeEventListener('keydown',keydown);window.removeEventListener('keyup',keyup);window.removeEventListener('blur',reset);host.style.cursor=originalCursor;};
}
