import {useEffect,useRef,useState} from 'react';
import type {DesignDocument} from '@poster/design-schema';
// The thumbnail uses exactly the same font loading, grouping and effects as export.
const cache=new Map<string,string>();
const inflight=new Map<string,Promise<string>>();
const queue:Array<()=>void>=[];
let running=0;
const MAX_PARALLEL=2;
function pump(){while(running<MAX_PARALLEL&&queue.length){const job=queue.shift()!;running++;job();}}
function enqueue<T>(job:()=>Promise<T>):Promise<T>{
 return new Promise<T>((resolve,reject)=>{queue.push(()=>{job().then(resolve,reject).finally(()=>{running--;pump();});});pump();});
}
export async function loadPresetThumbnail(design:DesignDocument){
 const key=JSON.stringify(design),existing=cache.get(key);if(existing)return existing;
 const pending=inflight.get(key);if(pending)return pending;
 const promise=enqueue(async()=>{
  const hit=cache.get(key);if(hit)return hit;
  const preview=structuredClone(design);if(preview.canvas.background==='transparent')preview.canvas.background='#edf0e9';
  const {posterThumbnail}=await import('../canvas/PosterCanvas');
  return posterThumbnail(preview);
 }).then(data=>{
  if(!cache.has(key)&&cache.size>=100)cache.delete(cache.keys().next().value!);
  cache.set(key,data);return data;
 }).finally(()=>{inflight.delete(key);});
 inflight.set(key,promise);
 return promise;
}
export function PresetPreview({design,name}:{design:DesignDocument;name:string}){
 const ref=useRef<HTMLDivElement>(null),[visible,setVisible]=useState(false);
 const [state,setState]=useState<{design:DesignDocument;url:string;error:string}>({design,url:'',error:''});
 const current=state.design===design,url=current?state.url:'',error=current?state.error:'';
 useEffect(()=>{const node=ref.current;if(!node)return;const observer=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting)){setVisible(true);observer.disconnect();}},{rootMargin:'120px'});observer.observe(node);return()=>observer.disconnect();},[]);
 useEffect(()=>{if(!visible)return;let active=true;setState({design,url:'',error:''});
  loadPresetThumbnail(design).then(url=>{if(active)setState({design,url,error:''});}).catch(()=>{if(active)setState({design,url:'',error:'预览加载失败'});});return()=>{active=false;};
 },[design,visible]);
 return <div ref={ref} className="preset-preview">{url?<img src={url} alt={`${name}实际排版预览`}/>:<span>{error||'正在生成排版预览…'}</span>}</div>;
}
