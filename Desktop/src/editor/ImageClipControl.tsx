import type {DesignElement} from '@poster/design-schema';
import {Field} from '../components/ui';
const shapes={
 diamond:[{x:.5,y:0},{x:1,y:.5},{x:.5,y:1},{x:0,y:.5}],
 slant:[{x:.18,y:0},{x:1,y:0},{x:.82,y:1},{x:0,y:1}],
 triangle:[{x:.5,y:0},{x:1,y:1},{x:0,y:1}],
};
export function ImageClipControl({element,onChange}:{element:DesignElement;onChange:(patch:Partial<DesignElement>)=>void}){
 const current=!element.clip?'rect':element.clip.type==='ellipse'?'ellipse':Object.entries(shapes).find(([,points])=>JSON.stringify(points)===JSON.stringify(element.clip?.points))?.[0]??'custom';
 return <Field label="图片框形状"><select aria-label="图片框形状" value={current} onChange={e=>{const value=e.target.value;if(value==='rect')onChange({clip:undefined});else if(value==='ellipse')onChange({clip:{type:'ellipse'}});else if(value in shapes)onChange({clip:{type:'polygon',points:shapes[value as keyof typeof shapes]}});}}>
  <option value="rect">矩形 / 圆角矩形</option><option value="ellipse">圆形 / 椭圆形</option><option value="diamond">菱形</option><option value="slant">斜切</option><option value="triangle">三角形</option>{current==='custom'&&<option value="custom">模板自定义多边形</option>}
 </select></Field>;
}
