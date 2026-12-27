import {elementDefaults,resolveSupportedFontFamily,type DesignElement} from '@poster/design-schema';
import type {Layer} from 'ag-psd';
import {cssColor} from './text';
export function importText(layer:Layer):DesignElement|undefined{
 const t=layer.text;if(!t||t.orientation==='vertical'||(t.warp&&t.warp.style!=='none')||layer.effects||layer.mask||layer.vectorMask||layer.clipping)return;
 const style=t.style??t.styleRuns?.[0]?.style;if(!style)return;
 if((t.styleRuns??[]).some(r=>JSON.stringify({...style,...r.style})!==JSON.stringify(style)))return;
 const font=style.font?.name??'',family=resolveSupportedFontFamily(font);
 const fill=cssColor(style.fillColor);if(!family||!fill||style.strokeFlag||t.text.length>10000)return;
 const m=t.transform??[1,0,0,1,layer.left??0,layer.top??0],sx=Math.hypot(m[0],m[1]),sy=Math.hypot(m[2],m[3]);
 if(sx<.001||sy<.001||m[0]*m[3]-m[1]*m[2]<=0||Math.abs(m[0]*m[2]+m[1]*m[3])>.001*sx*sy)return;
 const box=t.boxBounds??[0,-(style.fontSize??48),Math.max(1,(layer.right??100)-(layer.left??0)),Math.max(1,(layer.bottom??100)-(layer.top??0))];
 return elementDefaults('text',{name:(layer.name??'PSD文字').slice(0,200),x:m[4]+m[0]*box[0]+m[2]*box[1],y:m[5]+m[1]*box[0]+m[3]*box[1],width:Math.max(1,(box[2]-box[0])*sx),height:Math.max(1,(box[3]-box[1])*sy),rotation:Math.atan2(m[1],m[0])*180/Math.PI,opacity:layer.opacity??1,visible:!layer.hidden,fill,text:t.text.replace(/\r/g,'\n'),fontFamily:family,fontSize:(style.fontSize??48)*sy,fontWeight:style.fauxBold||/bold/i.test(font)?700:400,fontStyle:style.fauxItalic||/italic/i.test(font)?'italic':'normal',textAlign:t.paragraphStyle?.justification==='center'?'center':t.paragraphStyle?.justification==='right'?'right':'left',lineHeight:Math.max(.5,Math.min(5,(style.leading??(style.fontSize??48)*1.2)/(style.fontSize??48))),letterSpacing:Math.max(-100,Math.min(1000,style.tracking??0)),underline:style.underline,linethrough:style.strikethrough});
}
