export type ViewTransform=[number,number,number,number,number,number];
export interface ViewPoint{x:number;y:number}
export const MIN_ZOOM=.05,MAX_ZOOM=3;
const finite=(value:number,fallback=0)=>Number.isFinite(value)?value:fallback;
export function clampZoom(value:number,fallback=1){return Math.max(MIN_ZOOM,Math.min(MAX_ZOOM,finite(value,finite(fallback,1))));}
export function normalizeWheel(dx:number,dy:number,mode:number,width:number,height:number):ViewPoint{
 const unit=(value:number,page:number)=>Math.max(-2000,Math.min(2000,finite(value)*(mode===1?16:mode===2?Math.max(1,finite(page,1)):1)));
 return{x:unit(dx,width),y:unit(dy,height)};
}
export function wheelZoom(current:number,deltaY:number){return clampZoom(clampZoom(current)*Math.exp(-Math.max(-600,Math.min(600,finite(deltaY)))*.01));}
export function zoomTransformAt(vpt:ViewTransform,value:number,point:ViewPoint):ViewTransform{
 const before=clampZoom(vpt[0]),zoom=clampZoom(value,before),ratio=zoom/before,x=finite(point.x),y=finite(point.y);
 return[zoom,0,0,zoom,x-(x-finite(vpt[4]))*ratio,y-(y-finite(vpt[5]))*ratio];
}
export function panTransform(vpt:ViewTransform,dx:number,dy:number):ViewTransform{
 const position=(value:number,delta:number)=>Math.max(-1e7,Math.min(1e7,finite(value)+finite(delta)));
 return[vpt[0],vpt[1],vpt[2],vpt[3],position(vpt[4],dx),position(vpt[5],dy)];
}
export function fitTransform(width:number,height:number,docWidth:number,docHeight:number):ViewTransform{
 const positive=(value:number)=>Number.isFinite(value)&&value>0?value:1;
 const w=positive(width),h=positive(height),dw=positive(docWidth),dh=positive(docHeight),padding=Math.min(w,h)<520?36:96,zoom=clampZoom(Math.min((w-padding)/dw,(h-padding)/dh,1));
 return[zoom,0,0,zoom,(w-dw*zoom)/2,(h-dh*zoom)/2];
}
