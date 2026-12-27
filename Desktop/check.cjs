// This mode only runs against a new, isolated application profile.
const {join} = require('node:path');
const fs = require('node:fs');
const {app}=require('electron');
const {spawn}=require('node:child_process');
const {createInterface}=require('node:readline');

async function pairClient(js,wait,click) {
  const win=process.platform==='win32';
  const root=app.isPackaged?app.getAppPath():join(app.getAppPath(),'build');
  const args=win?[join(root,'mcp.mjs')]:[...(app.isPackaged?[]:[app.getAppPath()]),'--mcp'];
  const child=spawn(process.execPath,args,{stdio:['pipe','pipe','pipe'],windowsHide:true,
    env:win?{...process.env,ELECTRON_RUN_AS_NODE:'1'}:process.env});
  const messages=createInterface({input:child.stdout});
  let id=0;
  let failure='';
  child.stderr.on('data',s=>{if(!failure&&!s.toString().includes('libpng warning'))failure=s.toString().split('\n')[0].slice(0,80);});
  const call=(method,params={},notify=false)=>new Promise((resolve,reject)=>{
    const sent=++id;
    const timer=setTimeout(()=>{finish();reject(Error('MCP timeout '+method+' '+failure));},8000);
    function finish(){clearTimeout(timer);messages.off('line',read);}
    function read(line){
      let answer;
      try{answer=JSON.parse(line);}catch{return;}
      if(answer.id!==sent)return;
      finish();
      if(answer.error)reject(Error('MCP '+method));
      else resolve(answer.result);
    }
    messages.on('line',read);
    child.stdin.write(JSON.stringify({jsonrpc:'2.0',method,params,...(notify?{}:{id:sent})})+'\n');
    if(notify){finish();resolve();}
  });
  const caps=async ()=>{
    const task=await call('tools/call',{name:'poster_get_capabilities',arguments:{}});
    return JSON.parse(task.content[0].text);
  };
  try{
    await call('initialize',{protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name:'desktop-check',version:'1.0'}});
    await call('notifications/initialized',{},true);
    const {pairingCode}=await caps();
    if(!pairingCode)throw Error('Missing pairing code');
    await click('[aria-label="AI 局部编辑"]');
    if(!await js('!!document.querySelector("[aria-label=本机配对码]")'))await click('[title=连接助手]');
    await wait('document.querySelector("[aria-label=本机配对码]")');
    await js('(()=>{const i=document.querySelector("[aria-label=本机配对码]");Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(i,'+JSON.stringify(pairingCode)+');i.dispatchEvent(new Event("input",{bubbles:true}));})()');
    await delay(180);
    await js('document.querySelector("[aria-label=本机配对码]").form.requestSubmit()');
    for(let i=0;i<20;i++){
      await delay(180);
      if((await caps()).connected)return;
    }
    throw Error('MCP pairing did not complete');
  }finally{
    child.stdin.end();
    messages.close();
    if(child.exitCode===null)child.kill();
  }
}

const delay = ms => new Promise(ok=>setTimeout(ok,ms));
exports.verify=async function(win,base,profile,blocked){
  const dir=fs.mkdtempSync(join(process.cwd(),'studio-check-'));
  const report = msg=>fs.appendFileSync(join(dir,'report.txt'),msg+'\n');
  const view=win.webContents;
  const js=script=>view.executeJavaScript(script,true);
  const wait=async expr=>{
    for(let i=0;i<120;i++){
      if(await js('!!('+expr+')'))return;
      await delay(90);
    }
    throw Error('Missing '+expr);
  };
  const click=async selector=>{
    const el='document.querySelector('+JSON.stringify(selector)+')';
    await wait(el+' && !'+el+'.disabled');
    await js(el+'.click()');
    await delay(130);
  };
  const shot=async name=>{
    await delay(450);
    const frame=await view.capturePage();
    fs.writeFileSync(join(dir,name+'.png'),frame.toPNG());
  };
  const check=async (label,expr)=>{
    if(!(await js(expr)))throw Error(label);
    report('PASS '+label);
  };
  const go=async path=>{await win.loadURL(base+path);await wait('document.querySelector("#root").innerText.length>0');};
  view.on('console-message',details=>{
    if (details.level==='error' && !details.message.startsWith('INFO:')) report('Renderer: '+details.message.slice(0,180));
  });
  try{
    await go('/templates');
    await wait('document.querySelector(".categories")');
    await check('local profile, empty templates', 'isSecureContext && !window.require && document.querySelector(".categories").innerText.trim()==="全部" && !document.querySelector("article.art-card")');
    report('GPU '+JSON.stringify(app.getGPUFeatureStatus()));
    const gpu=await app.getGPUInfo('complete');
    report('Adapters '+JSON.stringify(gpu.gpuDevice?.map(d=>[d.vendorId,d.deviceId,d.active])));
    report('WebGPU '+await js('navigator.gpu?.requestAdapter({powerPreference:"high-performance"}).then(a=>a?.info.vendor||"none")'));
    report('WebGL '+await js('!!document.createElement("canvas").getContext("webgl2")'));
    await shot('home');
    const workflows=await js('window.verifyWorkflows()');
    for(const msg of workflows.log)report('PASS '+msg);
    if(!workflows.ok)throw Error(workflows.error);
    await click('.new-design');
    await click('form footer .primary');
    await wait('document.querySelector(".inspector")');
    const editor=view.getURL();
    await wait('document.querySelector(".tool-rail")');
    if(!await js('!!document.querySelector(".quick-text-grid")')) await click('[title="文字 · T"]');
    await wait('document.querySelector(".quick-text-grid")');
    await check('six quick text choices', 'document.querySelectorAll(".quick-text-grid button").length===6');
    await click('.quick-text-grid button');
    await wait('document.querySelector("[aria-label=文字内容]")');
    await check('text inspector', '["字体","文字大小写","文字方向","混合模式"].every(k=>document.querySelector("[aria-label="+k+"]"))');
    await delay(500);
    await shot('editor');
    await check('Chinese labels and real selection', 'document.querySelector("[aria-label=混合模式]").selectedOptions[0].text==="正常" && document.querySelector("[aria-label=文字内容]").value==="在这里输入标题"');
    await js('(()=>{const s=document.querySelector("[aria-label=混合模式]");s.value="multiply";s.dispatchEvent(new Event("change",{bubbles:true}));})()');
    await wait('document.querySelector("[aria-label=混合模式]").selectedOptions[0].text==="正片叠底"');
    await click('[aria-label=撤销]');
    await wait('document.querySelector("[aria-label=混合模式]").value==="normal"');
    const mode='document.querySelector("[aria-label=混合模式]")';
    await check("styled options", 'getComputedStyle('+mode+').appearance==="base-select"');
    await js(mode+'.showPicker()');
    await delay(130);
    await shot('blend');
    view.sendInputEvent({type:'keyDown',keyCode:'Escape'});
    view.sendInputEvent({type:'keyUp',keyCode:'Escape'});
    await delay(150);
    await js(mode+'.blur()');
    if(await js(mode+'.matches(":open")')){
      await js(mode+'.dispatchEvent(new Event("change",{bubbles:true}))');
      await js('document.querySelector(".inspector-tabs button:nth-child(2)").click()');
      await click('.inspector-tabs button:first-child');
    }
    await click('[aria-label=更多操作]');
    await click('.edit-options .theme-toggle');
    await shot('dark');
    await check('dark theme','document.documentElement.dataset.theme==="dark"');
    await click('[aria-label=更多操作]');
    await click('.edit-options .theme-toggle');
    await click('.inspector-tabs button:nth-child(2)');
    await shot('effects');
    await click('.inspector-tabs button:nth-child(3)');
    await shot('adjustments');
    await click('.inspector-tabs button:first-child');
    await click('[aria-label=新建图层]');
    await wait('document.querySelector(".new-layer-popover")');
    await check('five layer choices','document.querySelectorAll(".new-layer-popover button").length===5');
    await click('.new-layer-popover button:nth-child(2)');
    await wait('document.querySelector(".dock-header").innerText.includes("2")');
    await click('[aria-label=撤销]');
    await wait('document.querySelector(".dock-header").innerText.includes("1")');
    await click('[aria-label=保存]');
    await wait('document.querySelector(".save-state.saved")');
    await go('/projects');
    await click('button.art-open');
    await wait('document.querySelector(".inspector")');
    await check('saved design reopened','location.href==='+JSON.stringify(editor)+' && document.querySelector(".dock-header").innerText.includes("1")');
    await pairClient(js,wait,click);
    report('PASS local MCP stdio and paired in editor');
    for(const path of ['/assets','/favorites','/experiences','/local-batch','/raw']){
      await go(path);
      await delay(650);
      await check(path,'location.pathname==='+JSON.stringify(path)+' && !!document.querySelector(".masthead") && !document.querySelector("[role=alert]")');
      if(path==='/raw')await shot('raw');
    }
    if(blocked.length)throw Error('Unexpected external request: '+blocked.join(','));
    report('PASS offline desktop');
  }catch(error){
    report(String(error));
    report(await js('document.body.innerText.slice(0,550)').catch(()=>''));
    await js('document.querySelectorAll("input[autocomplete=off]").forEach(i=>i.value="")').catch(()=>{});
    if(!String(error).includes('MCP'))await shot('failed').catch(()=>{});
    throw error;
  }finally{
    await view.session.flushStorageData();
  }
};
