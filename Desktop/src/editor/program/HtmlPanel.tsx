import { useEffect, useMemo, useRef } from 'react';
import DOMPurify from 'dompurify';
import { programSchema, type Program } from '@poster/design-schema';

// Opaque origin. A nonce authorizes only the built-in field bridge. No host
// HTML, design pixels, credentials or project data are forwarded to the frame.
function frame(html: string) {
  const nonce = document.querySelector('meta[name=studio-nonce]')?.getAttribute('content') ?? crypto.randomUUID();
  const clean = DOMPurify.sanitize(html, {
    FORCE_BODY: true,
    ALLOWED_TAGS:
      'style header main footer section article aside nav div span p small strong b i em h1 h2 h3 h4 hr br details summary fieldset legend label input select optgroup option button textarea output meter progress table tr th td tbody thead ul ol li pre code'.split(
        ' ',
      ),
    ALLOWED_ATTR:
      'class id style type title min max step value placeholder checked selected disabled rows maxlength for open multiple aria-label data-key data-value'.split(
        ' ',
      ),
    ALLOW_DATA_ATTR: false,
  });
  return `<!doctype html><html lang="zh"><head><meta charset="utf-8">
 <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; form-action 'none'; base-uri 'none'; connect-src 'none'">
 <style>:root{color-scheme:light dark;font:13px/1.6 system-ui}*{box-sizing:border-box}body{margin:0}input,select,textarea{max-width:100%;accent-color:#ff6946}</style>
 </head><body>${clean}
 <script nonce="${nonce}">
 'use strict';
 let values=Object.create(null);
 const fields=document.querySelectorAll('[data-key]');
 function set(el){
  const key=el.dataset.key;
  if(!Object.hasOwn(values,key))return;
  const v=values[key], s=Array.isArray(v)?JSON.stringify(v):String(v);
  if(el.type==='checkbox')el.checked=!!v;
  else if(el.type==='radio')el.checked=el.value===s;
  else if(el.tagName==='BUTTON')el.setAttribute('aria-pressed',String(el.dataset.value===s));
  else if(el.matches('input,select,textarea,meter,progress')){if(el.type!=='file'&&el.value!==s)el.value=s}
  else el.textContent=s;
 }
 addEventListener('message',e=>{
  if(e.source!==parent||!e.data?.controls)return;
  values=e.data.controls;
  fields.forEach(set);
 });
 fields.forEach(el=>{
  if(el.type==='file'||el.type==='password'||el.type==='image'){el.remove();return}
  el.addEventListener(el.tagName==='BUTTON'?'click':'input',e=>{
   const key=el.dataset.key;
   if(!e.isTrusted||!Object.hasOwn(values,key))return;
   const raw=el.dataset.value??el.value;
   let value=raw;
   if(typeof values[key]==='boolean')value=el.type==='checkbox'?el.checked:raw==='true';
   if(typeof values[key]==='number')value=Number(raw);
   if(Array.isArray(values[key])){try{value=JSON.parse(raw)}catch{return}}
   parent.postMessage({kind:'poster-control',key,value},'*');
   if(el.matches('button,select,input[type=checkbox],input[type=radio]'))finish();
  });
  function finish(){parent.postMessage({kind:'poster-end'},'*')}
  let stepping=false;
  el.addEventListener('change',()=>{if(!stepping)finish()});
  el.addEventListener('keyup',()=>{if(stepping){stepping=false;finish()}});

  el.addEventListener('blur',()=>{stepping=false;finish()});
  el.addEventListener('pointercancel',()=>parent.postMessage({kind:'poster-cancel'},'*'));
  el.addEventListener('keydown',e=>{
   if(el.type==='range'&&/^(Arrow|Page|Home|End)/.test(e.key))stepping=true;
   if(e.key==='Escape')parent.postMessage({kind:'poster-cancel'},'*');
  });
 });
 new ResizeObserver(()=>parent.postMessage({kind:'poster-height',height:document.body.scrollHeight},'*')).observe(document.body);
 </script></body></html>`;
}
export function HtmlPanel({
  program,
  update,
  disabled, finish, cancel,
}: {
  program: Program;
  update: (p: Program) => void;
  disabled: boolean;
  finish?: () => void;
  cancel?: () => void;
}) {
  const iframe = useRef<HTMLIFrameElement>(null);
  const source = useMemo(() => frame(program.html!), [program.html]);
  function sync() {
    iframe.current?.contentWindow?.postMessage(
      { controls: Object.fromEntries(program.controls.map((c) => [c.key, c.value])) },
      '*',
    );
  }
  useEffect(() => {
    sync();
    function receive(e: MessageEvent) {
      const el = iframe.current;
      if (!el || e.source !== el.contentWindow || e.origin !== 'null') return;
      const { kind, key, value, height } = e.data ?? {};
      if (kind === 'poster-height' && Number.isFinite(height))
        el.style.height = Math.min(900, Math.max(64, height + 8)) + 'px';
      if (!disabled && kind === 'poster-end') finish?.();
      if (!disabled && kind === 'poster-cancel') cancel?.();
      if (disabled || kind !== 'poster-control' || !program.controls.some((c) => c.key === key)) return;
      const controls = program.controls.map((c) => (c.key === key ? { ...c, value } : c));
      const parsed = programSchema.safeParse({ ...program, controls });
      if (parsed.success) update(parsed.data);
      else sync();
    }
    window.addEventListener('message', receive);
    return () => window.removeEventListener('message', receive);
  }, [program, disabled, finish, cancel]);
  return (
    <iframe
      title="自定义工具面板"
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
      className="program-html"
      srcDoc={source}
      ref={iframe}
      onLoad={sync}
    />
  );
}
