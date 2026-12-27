import React from 'react';
import ReactDOM from 'react-dom/client';
import '@fontsource/noto-sans-sc/400.css';
import '@fontsource/noto-sans-sc/700.css';
import '@fontsource/noto-sans-sc/900.css';
import './studio.css';
import './desktop.css';
import {ThemeProvider} from './components/ThemeToggle';
import {App} from './App';
import {connect} from './services/directory';
import {localUser} from './services/localWorkspace';
import {setAccount} from './services/account';
import {setMcpAccount} from './editor/localSession';
import {loadFonts} from './services/workspaceFonts';

const root = ReactDOM.createRoot(document.getElementById('root')!);
async function launch() {
  setAccount(localUser);
  const storage = await navigator.storage.getDirectory();
  await connect(await storage.getDirectoryHandle('Studio', {create:true}), localUser.id);
  await loadFonts();
  setMcpAccount(localUser.id);
  if (document.querySelector('meta[name=studio-check]')) {
    Object.assign(window,{verifyWorkflows:async()=> (await import('./verify')).verifyWorkflows()});
  }
  root.render(<React.StrictMode><ThemeProvider><App/></ThemeProvider></React.StrictMode>);
}
launch().catch(error => root.render(<main className="boot" role="alert">无法打开本机工作区 · {String(error)}</main>));
