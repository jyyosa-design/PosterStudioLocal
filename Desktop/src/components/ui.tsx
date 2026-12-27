import {useEffect,useRef,type ReactNode} from 'react';
import {X,LoaderCircle} from 'lucide-react';
export function Spinner(){return <LoaderCircle className="spin" size={18}/>;}
export function Dialog({title,children,onClose,wide=false}:{title:string;children:ReactNode;onClose:()=>void;wide?:boolean}){
  const ref=useRef<HTMLDialogElement>(null);
  const backdrop=useRef<number | null>(null);
  useEffect(()=>{ref.current?.showModal();},[]);
  function outside(x:number,y:number) {
    const b=ref.current!.getBoundingClientRect();
    return x<b.left || x>=b.right || y<b.top || y>=b.bottom;
  }
  // A drag from an input to the backdrop also dispatches a click on the dialog.
  return <dialog ref={ref} className={wide?'dialog wide':'dialog'}
    onCancel={e=>{e.preventDefault();onClose();}}
    onPointerDownCapture={e=>{
      backdrop.current=e.isPrimary && e.button===0 && e.target===e.currentTarget && outside(e.clientX,e.clientY) ? e.pointerId : null;
    }}
    onPointerCancel={()=>{backdrop.current=null;}}
    onPointerUpCapture={e=>{
      if(e.pointerId!==backdrop.current || e.target!==e.currentTarget || !outside(e.clientX,e.clientY)) backdrop.current=null;
    }}
    onClick={e=>{
      const dismiss=backdrop.current!==null && e.target===e.currentTarget && outside(e.clientX,e.clientY);
      backdrop.current=null;
      if(dismiss)onClose();
    }}>
    <header><h2>{title}</h2><button aria-label="关闭弹窗" className="icon" onClick={onClose}><X size={18}/></button></header>
    {children}
  </dialog>;
}
export function Empty({children}:{children:ReactNode}){return <div className="empty">{children}</div>;}
export function ErrorBox({error}:{error:string}){return error?<p role="alert" className="error">{error}</p>:null;}
export function Field({label,children}:{label:string;children:ReactNode}){return <label className="field"><span>{label}</span>{children}</label>;}
export function date(value:string){return new Date(value).toLocaleString('zh-CN',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'});}
export const roles={admin:'管理员',designer:'设计师',editor:'普通编辑者'};
