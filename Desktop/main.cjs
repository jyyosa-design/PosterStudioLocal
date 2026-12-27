'use strict';
const { app, BrowserWindow, Menu, dialog, protocol, session } = require('electron');
const { join, extname } = require('node:path');
const { pathToFileURL } = require('node:url');
const fs = require('node:fs');
const { randomBytes } = require('node:crypto');
const { tmpdir } = require('node:os');

const checking = process.argv.includes('--check-ui');
const mcp = process.argv.includes('--mcp');
const root = fs.existsSync(join(__dirname,'ui')) ? __dirname : join(__dirname,'build');
const base = 'studio://local';
const profile = mcp ? fs.mkdtempSync(join(tmpdir(),'studio-bridge-')) : checking ? fs.mkdtempSync(join(process.cwd(),'studio-profile-')) : join(app.getPath('appData'),'PosterStudioLocal-Desktop');
app.setName('Poster Studio Local');
app.commandLine.appendSwitch('lang','zh-CN');
app.setPath('userData', profile);
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('disable-component-update');
const nonce = randomBytes(18).toString('base64');
const csp = [
  "default-src 'none'", "base-uri 'none'", "object-src 'none'", "form-action 'none'",
  "script-src 'self' 'wasm-unsafe-eval' 'nonce-"+nonce+"'", "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:", "font-src 'self' blob: data:", "media-src 'self' blob:",
  "frame-src 'self' about:", "worker-src 'self' blob:", "connect-src 'self' blob: data: ws://127.0.0.1:*"
].join('; ');
const mime = {
  '.html':'text/html; charset=utf-8','.js':'text/javascript','.mjs':'text/javascript',
  '.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.json':'application/json',
  '.wasm':'application/wasm','.woff2':'font/woff2','.woff':'font/woff',
};
const local = url => url.startsWith(base+'/');
const blocked = [];
async function handle({url, method, headers}) {
  if (!local(url) || method !== 'GET') return new Response(null,{status:403});
  const name = new URL(url).pathname;
  const entry = headers.get('sec-fetch-dest') === 'document' || /^\/(?:templates|projects|raw|assets|experiences|favorites|local-batch|editor\/[\w-]+)?$/.test(name);
  const file = entry ? 'index.html' : name.slice(1);
  if (!entry && !/^(?:(?:models|assets)\/[a-zA-Z0-9_.-]+|mark\.svg|theme-init\.js)$/.test(file))
    return new Response(null,{status:404});
  try {
    let bytes = await fs.promises.readFile(join(root,'ui',file));
    if(entry) bytes = bytes.toString().replace('<head>', '<head><meta name="studio-nonce" content="'+nonce+'">'+(checking?'<meta name="studio-check">':''));
    const opts = {'Content-Type':mime[extname(file)] || 'application/octet-stream','X-Content-Type-Options':'nosniff'};
    if(entry) opts['Content-Security-Policy']=csp;
    return new Response(bytes,{headers:opts});
  } catch { return new Response(null,{status:404}); }
}
let win;
function createWindow() {
  win = new BrowserWindow({
    width:1520, height:970, minWidth:990, minHeight:640, backgroundColor:'#f7f8fa',
    title:'Poster Studio Local', show:!checking,
    webPreferences:{sandbox:true, contextIsolation:true, nodeIntegration:false, webSecurity:true, webviewTag:false,
      backgroundThrottling:!checking, devTools:!app.isPackaged},
  });
  const view = win.webContents;
  if(checking) win.showInactive();
  view.setWindowOpenHandler(()=>({action:'deny'}));
  view.on('will-navigate',(event,url)=>{if(!local(url)) event.preventDefault();});
  view.on('will-prevent-unload',event=>{
    if (checking || dialog.showMessageBoxSync(win,{type:'warning',message:'还有未保存的修改，确定退出吗？',
      buttons:['继续编辑','放弃修改并退出'],defaultId:0,cancelId:0})===1) event.preventDefault();
  });
  win.on('closed',()=>{win=null;});
  if (checking) {
    const { verify } = require(join(root,'check.cjs'));
    verify(win, base, profile, blocked).then(()=>app.exit(0),error=>{ console.error(error); app.exit(1); });
  } else win.loadURL(base+'/templates');
}

if (mcp) {
  process.once('exit',()=>{try{fs.rmSync(profile,{recursive:true,force:true});}catch{}});
  if (process.platform==='darwin') app.dock?.hide();
  process.stdin.once('end',()=>setTimeout(()=>app.exit(),200));
  import(pathToFileURL(join(root,'mcp.mjs')).href).catch(error=>{console.error(error);app.exit(1);});
} else if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  protocol.registerSchemesAsPrivileged([{ scheme:'studio', privileges:{standard:true, secure:true, supportFetchAPI:true, corsEnabled:true, stream:true} }]);
  app.on('second-instance',()=>{if (win) {win.restore();win.focus();}});
  app.whenReady().then(()=>{
    protocol.handle('studio', handle);
    const ses = session.defaultSession;
    ses.webRequest.onBeforeRequest((details,done)=>{
      const url = details.url;
      const allow = local(url) || /^(?:blob:studio:\/\/local\/|data:|about:blank)/.test(url) ||
        /^ws:\/\/127\.0\.0\.1:\d{1,5}\/(?:editor|poster\/connect|sync)$/.test(url);
      if (!allow && checking) blocked.push(new URL(url).protocol);
      done({cancel:!allow});
    });
    ses.setPermissionRequestHandler((_wc,perm,respond)=>respond(perm==='fullscreen'));
    ses.setPermissionCheckHandler((_wc,perm)=>perm==='fullscreen');
    if(process.platform==='darwin') Menu.setApplicationMenu(Menu.buildFromTemplate([
      {label:app.name,submenu:[{role:'about',label:'关于'},{role:'hide',label:'隐藏'},{role:'quit',label:'退出'}]},
      {label:'编辑',submenu:['undo','redo','cut','copy','paste','selectAll'].map((role,i)=>({role,label:['撤销','重做','剪切','复制','粘贴','全选'][i]}))},
      {label:'窗口',submenu:[{role:'minimize',label:'最小化'},{role:'togglefullscreen',label:'切换全屏'}]},
    ]));
    else Menu.setApplicationMenu(null);
    createWindow();
    app.on('activate',()=>{if (!win) createWindow();});
  });
  app.on('window-all-closed',()=>app.quit());
}
