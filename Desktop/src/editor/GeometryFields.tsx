import { useState } from 'react';
import { Star, RotateCcw } from 'lucide-react';
import type { DesignElement } from '@poster/design-schema';
import { useEditor } from '../stores/editorStore';
import { Num } from './Num';

const fields = [
  ['x','X',-20000,20000], ['y','Y',-20000,20000], ['width','宽度',1,16000], ['height','高度',1,16000],
  ['rotation','旋转 °',-3600,3600], ['opacity','不透明度 %',0,100],
] as const;
type Key = typeof fields[number][0];
const storage = 'poster:favorite-fields:v1';
export function useFavorites() {
  const [keys, setKeys] = useState<Key[]>(() => {
    try {
      const value = JSON.parse(localStorage.getItem(storage) ?? '[]');
      return fields.map(f=>f[0]).filter(key=>Array.isArray(value) && value.includes(key));
    } catch { return []; }
  });
  return { keys, toggle(key:Key) {
    const next = keys.includes(key) ? keys.filter(k=>k!==key) : [...keys,key];
    setKeys(next);
    try { localStorage.setItem(storage,JSON.stringify(next)); } catch { /* Tab only. */ }
  }};
}
export function GeometryFields({element, favorites, pinned=false}:{
  element:DesignElement; favorites: ReturnType<typeof useFavorites>; pinned?: boolean
}) {
  const store = useEditor();
  const {keys,toggle} = favorites;
  const active = fields.filter(([key])=>keys.includes(key)===pinned);
  const prior = pinned ? undefined : [...store.past].reverse()
    .map(d=>d.elements.find(l=>l.id===element.id))
    .find(l=>l && l.type===element.type && fields.some(([key])=>key!=='opacity' && l[key]!==element[key]));
  const locked = element.locked || !element.editable;
  if (pinned && !active.length) return null;
  return <>
    {pinned && <small className="hint">常用属性</small>}
    <div className="geometry-grid">
      {active.map(([key,label,min,max])=><div key={key} className="geometry-cell">
        <Num label={label} min={min} max={max} value={element[key]*(key==='opacity'?100:1)}
          onChange={v=>{if(!locked) store.patch(element.id,{[key]:key==='opacity'?v/100:v})}}/>
        <button type="button" aria-pressed={pinned} aria-label={(pinned?'取消收藏':'收藏')+label}
          title={pinned?'移回位置与尺寸':'固定到属性栏顶部'} onClick={()=>toggle(key)}>
          <Star size={13} fill={pinned?'currentColor':'none'}/>
        </button>
      </div>)}
    </div>
    {!pinned && prior && <button className="geometry-reset" disabled={locked}
      title="恢复上一次变换前的位置、尺寸和角度，保留其他修改"
      onClick={()=>store.patch(element.id,{x:prior.x,y:prior.y,width:prior.width,height:prior.height,rotation:prior.rotation})}>
      <RotateCcw size={13}/>重置上次变换</button>}
  </>;
}
