import {useRef,useEffect,useState} from 'react';
import {loadPresetThumbnail} from './PresetPreview';
import type {DesignDocument} from '@poster/design-schema';
// Unified preview: always the real Fabric pipeline (posterThumbnail/exportPoster),
// so thumbnails share text wrapping, cropping, z-order and background with export.
export function TemplatePreview({design,className=''}:{design:DesignDocument;className?:string}){
 const ref=useRef<SVGSVGElement>(null);
 const [state,setState]=useState<{design:DesignDocument;url:string;error:string}>({design,url:'',error:''});
 const stale=state.design!==design;
 const url=stale?'':state.url;
 const error=stale?'':state.error;
 useEffect(()=>{
  let active=true;
  const observer=new IntersectionObserver(entries=>{
   if(!entries.some(e=>e.isIntersecting))return;
   observer.disconnect();
   loadPresetThumbnail(design).then(data=>{if(active)setState({design,url:data,error:''});}).catch(e=>{if(active)setState({design,url:'',error:e instanceof Error?e.message:'预览渲染失败'});});
  },{rootMargin:'120px'});
  if(ref.current)observer.observe(ref.current);
  return()=>{active=false;observer.disconnect();};
 },[design]);
 return <svg ref={ref} className={`design-preview ${className}`} viewBox={`0 0 ${design.canvas.width} ${design.canvas.height}`} xmlns="http://www.w3.org/2000/svg" aria-label="海报设计预览">
  <rect width="100%" height="100%" fill={design.canvas.background}/>
  {url?<image href={url} width={design.canvas.width} height={design.canvas.height}/>:<text x="50%" y="50%" textAnchor="middle" fontSize={Math.max(12,design.canvas.width/28)} fill="#839596">{error||'正在渲染设计…'}</text>}
 </svg>;
}
