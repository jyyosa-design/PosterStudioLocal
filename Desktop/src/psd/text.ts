import {displayText,FONT_CATALOG,type DesignElement} from '@poster/design-schema';
import type {LayerTextData,Color} from 'ag-psd';
export function psdColor(value:string){
 let hex=value==='transparent'?'00000000':value.replace('#','');if(hex.length<=4)hex=[...hex].map(x=>x+x).join('');
 return{r:parseInt(hex.slice(0,2),16),g:parseInt(hex.slice(2,4),16),b:parseInt(hex.slice(4,6),16),a:hex.length===8?parseInt(hex.slice(6,8),16)/255:1};
}
export function cssColor(color:Color|undefined):string|undefined{
 if(!color)return;let r:number,g:number,b:number,a=1;
 if('r'in color){({r,g,b}=color);if('a'in color)a=color.a;}
 else if('fr'in color){r=color.fr*255;g=color.fg*255;b=color.fb*255;}else return;
 return '#'+[r,g,b,a*255].map(n=>Math.max(0,Math.min(255,Math.round(n))).toString(16).padStart(2,'0')).join('');
}
export function textForPsd(e:DesignElement,transform:number[]):{text?:LayerTextData;reason?:string}{
 if(e.type!=='text')return{reason:'基础形状的复杂外观按单独图层保留'};
 if(e.fontFamily?.startsWith('LocalFont-'))return{reason:'本地字体文字按单独图层保留外观'};
 if(e.shadow||e.textGradient||e.textDirection==='vertical'||(e.strokeWidth??0)>0)return{reason:'阴影、渐变、竖排或描边文字按单独图层保留外观'};
 const bold=(e.fontWeight??400)>=600,size=e.fontSize??48;
 const preferred=FONT_CATALOG.find(f=>f.family===(e.fontFamily??'Noto Sans SC'))??FONT_CATALOG[0];
 const entry=preferred.language==='英文'&&/\p{Script=Han}/u.test(e.text??'')&&!/[A-Za-z]/.test(e.text??'')?FONT_CATALOG[0]:preferred;
 return{text:{text:displayText(e),transform,shapeType:'box',boxBounds:[0,0,e.width,Math.max(e.height,size*1.5)],orientation:'horizontal',antiAlias:'smooth',style:{font:{name:bold?entry.postscript.bold:entry.postscript.regular},fontSize:size,fauxBold:bold,fauxItalic:e.fontStyle==='italic',fillColor:psdColor(e.fill),autoLeading:false,leading:size*(e.lineHeight??1.2),tracking:e.letterSpacing??0,underline:e.underline,strikethrough:e.linethrough},paragraphStyle:{justification:e.textAlign??'left',autoHyphenate:false}}};
}
