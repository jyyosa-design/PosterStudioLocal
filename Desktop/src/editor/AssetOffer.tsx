import {useEffect,useState,useRef} from 'react';
import {Dialog,ErrorBox} from '../components/ui';
import {isLocalWorkspace,upload,message} from '../services/api';
import {useEditor} from '../stores/editorStore';
import {placedImage} from './imagePlacement';

export function AssetOffer({file, close}:{file:File; close:()=>void}) {
  const [url,setUrl]=useState(''),[ready,setReady]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const mounted=useRef(false);
  useEffect(()=>{
    const src=URL.createObjectURL(file);
    mounted.current=true;
    setUrl(src);
    return ()=>{mounted.current=false;URL.revokeObjectURL(src)};
  },[file]);
  async function add() {
    if (busy || !ready || !isLocalWorkspace()) return;
    const doc=useEditor.getState().present;
    setBusy(true);
    try{
      const a=await upload(file);
      if (!mounted.current || doc!==useEditor.getState().present)throw Error('画稿已更改，请重新发起导入');
      useEditor.getState().add(placedImage(doc,a));
      close();
    }catch(e){setError(message(e));setBusy(false)}
  }
  return <Dialog title="本机助手发来一张图片" onClose={()=>!busy&&close()}>
    <p>{file.name} · {Math.ceil(file.size/1024)} KiB</p>
    {url && <img alt="待导入素材" src={url} style={{maxWidth:'100%',maxHeight:'42vh',objectFit:'contain'}}
      onLoad={()=>setReady(true)} onError={()=>setError('无法解码图片，请更换文件')}/>}
    <p>确认后将图片保存到当前本地工作区并作为新图层加入画板。导入会结束当前审阅，请让助手重新读取画板。</p>
    <ErrorBox error={error}/>
    <footer><button disabled={busy} onClick={close}>拒绝</button>
      <button className="primary" disabled={!ready||busy} onClick={add}>导入并添加图层</button></footer>
  </Dialog>;
}
