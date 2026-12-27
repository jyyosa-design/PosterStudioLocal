import type {Layer} from 'ag-psd';
import {elementDefaults,type DesignElement} from '@poster/design-schema';
import {cssColor} from './text';
export function importVector(layer:Layer):DesignElement|undefined{
 const mask=layer.vectorMask,fill=layer.vectorFill;
 if(!mask||mask.disable||mask.invert||mask.paths.length!==1||!fill||fill.type!=='color'||layer.effects||layer.mask||layer.vectorStroke?.strokeEnabled)return;
 const path=mask.paths[0],knots=path.knots;if(path.open||knots.length!==4||path.operation==='subtract')return;
 const p=knots.map(k=>({x:k.points[2],y:k.points[3]})),straight=knots.every(k=>Math.hypot(k.points[0]-k.points[2],k.points[1]-k.points[3])+Math.hypot(k.points[4]-k.points[2],k.points[5]-k.points[3])<.01);
 let x:number,y:number,u:{x:number;y:number},v:{x:number;y:number};
 if(straight){x=p[0].x;y=p[0].y;u={x:p[1].x-x,y:p[1].y-y};v={x:p[3].x-x,y:p[3].y-y};if(Math.hypot(p[2].x-x-u.x-v.x,p[2].y-y-u.y-v.y)>.01)return;}
 else{
  const cx=(p[0].x+p[2].x)/2,cy=(p[0].y+p[2].y)/2;
  u={x:p[1].x-p[3].x,y:p[1].y-p[3].y};v={x:p[2].x-p[0].x,y:p[2].y-p[0].y};x=cx-u.x/2-v.x/2;y=cy-u.y/2-v.y/2;
  if(Math.hypot((p[1].x+p[3].x)/2-cx,(p[1].y+p[3].y)/2-cy)>.01)return;
  const k=.5522847498307936;
  const tangents=[u,v,{x:-u.x,y:-u.y},{x:-v.x,y:-v.y}];
  for(let i=0;i<4;i++){const q=knots[i].points,t=tangents[i];if(Math.hypot(q[0]-p[i].x+t.x*k/2,q[1]-p[i].y+t.y*k/2)>.1||Math.hypot(q[4]-p[i].x-t.x*k/2,q[5]-p[i].y-t.y*k/2)>.1)return;}
 }
 const width=Math.hypot(u.x,u.y),height=Math.hypot(v.x,v.y);if(width<1||height<1||u.x*v.y-u.y*v.x<=0||Math.abs(u.x*v.x+u.y*v.y)>.001*width*height)return;
 const color=cssColor(fill.color);if(!color)return;
 return elementDefaults(straight?'rect':'ellipse',{name:(layer.name??'PSD形状').slice(0,200),x,y,width,height,rotation:Math.atan2(u.y,u.x)*180/Math.PI,fill:color,visible:!layer.hidden,opacity:layer.opacity??1});
}
