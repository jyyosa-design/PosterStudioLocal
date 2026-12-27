import type {Layer,BezierPath} from 'ag-psd';
import type {DesignElement} from '@poster/design-schema';
import {psdColor} from './text';
export function vectorForPsd(e:DesignElement,m:number[]):Pick<Layer,'vectorFill'|'vectorMask'>|undefined{
 if(!['rect','ellipse'].includes(e.type)||e.shadow||e.radius||e.gradientFill||(e.strokeWidth??0)>0||psdColor(e.fill).a!==1)return;
 const world=(x:number,y:number)=>[m[0]*x+m[2]*y+m[4],m[1]*x+m[3]*y+m[5]];
 const knot=(x:number,y:number,bx=x,by=y,ax=x,ay=y)=>({linked:true,points:[...world(bx,by),...world(x,y),...world(ax,ay)]});
 let knots:BezierPath['knots'];
 if(e.type==='ellipse'){
  const w=e.width,h=e.height,k=.5522847498307936;
  knots=[knot(w/2,0,w/2-k*w/2,0,w/2+k*w/2,0),knot(w,h/2,w,h/2-k*h/2,w,h/2+k*h/2),knot(w/2,h,w/2+k*w/2,h,w/2-k*w/2,h),knot(0,h/2,0,h/2+k*h/2,0,h/2-k*h/2)];
 }else knots=(e.points?.map(p=>({x:p.x*e.width,y:p.y*e.height}))??[{x:0,y:0},{x:e.width,y:0},{x:e.width,y:e.height},{x:0,y:e.height}]).map(p=>knot(p.x,p.y));
 const{r,g,b}=psdColor(e.fill);return{vectorFill:{type:'color',color:{r,g,b}},vectorMask:{paths:[{open:false,operation:'combine',fillRule:'non-zero',knots}]}};
}
