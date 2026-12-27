import {createContext,useContext,useEffect,useState,type ReactNode} from 'react';
import {Moon,Sun} from 'lucide-react';

type Theme='dark'|'light';
const storageKey='poster-studio-theme';
const ThemeContext=createContext<{theme:Theme;toggle:()=>void}>({theme:'dark',toggle:()=>{}});
function apply(theme:Theme){
 document.documentElement.dataset.theme=theme;
 document.querySelector('meta[name="theme-color"]')?.setAttribute('content',theme==='light'?'#ffffff':'#111315');
}
export function ThemeProvider({children}:{children:ReactNode}){
 const [theme,setTheme]=useState<Theme>(()=>document.documentElement.dataset.theme==='light'?'light':'dark');
 useEffect(()=>{apply(theme);},[theme]);
 useEffect(()=>{
  const sync=(event:StorageEvent)=>{if(event.key===storageKey||event.key===null)setTheme(event.newValue==='dark'?'dark':'light');};
  window.addEventListener('storage',sync);
  return()=>window.removeEventListener('storage',sync);
 },[]);
 function toggle(){
  const next=theme==='dark'?'light':'dark';
  apply(next);setTheme(next);
  try{localStorage.setItem(storageKey,next);}catch{/* Theme remains available when browser storage is restricted. */}
 }
 return <ThemeContext.Provider value={{theme,toggle}}>{children}</ThemeContext.Provider>;
}
export function ThemeToggle({compact=false}:{compact?:boolean}){
 const {theme,toggle}=useContext(ThemeContext);
 const label=theme==='dark'?'切换到明亮主题':'切换到深色主题';
 return <button type="button" className={`theme-toggle ${compact?'icon':'quiet'}`} onClick={toggle} aria-label={label} title={label}>
  {theme==='dark'?<Sun size={17}/>:<Moon size={17}/>}{!compact&&<span>{theme==='dark'?'明亮主题':'深色主题'}</span>}
 </button>;
}
