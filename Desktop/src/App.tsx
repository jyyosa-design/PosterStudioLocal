import { lazy, Suspense, useEffect, useState } from 'react';
import { BrowserRouter, NavLink, Route, Routes, Navigate, useLocation, useParams } from 'react-router-dom';
import { Plus, PlugZap } from 'lucide-react';
import type { User } from '@poster/design-schema';
import { disconnectMcp, useMcpSession } from './editor/localSession';

import { localUser } from './services/localWorkspace';
import { ThemeToggle } from './components/ThemeToggle';
import { Brand } from './components/Brand';
import { Library } from './pages/Library';
import { NewProject } from './components/NewProject';
import { Spinner } from './components/ui';
const Assets = lazy(() => import('./pages/Assets').then((m) => ({ default: m.Assets })));
const RawWorkspace = lazy(() => import('./raw/RawWorkspace'));
const ExperienceLibrary = lazy(() => import('./experience/ExperienceLibrary'));
const Editor = lazy(() => import('./editor/Editor').then((m) => ({ default: m.Editor })));
const BatchPage = lazy(() => import('./batch/BatchPage'));
const opening = (
  <div className="boot">
    <Spinner />
    正在打开创作空间
  </div>
);

function StudioHeader({ user, onCreate }: { user: User; onCreate?: () => void }) {
  const [create, setCreate] = useState(false);
  const { pathname } = useLocation();
  const mcp = useMcpSession();
  useEffect(() => {
    if(pathname!=='/raw')window.scrollTo(0, 0);
  }, [pathname]);
  return (
    <>
      <header className="masthead">
        <div className="wrap mast-inner">
          <Brand />
          <nav aria-label="主导航">
            <NavLink
              to="/templates"
              className={['/', '/templates'].includes(pathname) ? 'active' : ''}
            >
              我的模板
            </NavLink>
            <NavLink to="/projects">我的设计</NavLink>
            {user.role !== 'editor' && <NavLink to="/raw">RAW 处理</NavLink>}
            <NavLink to="/favorites">我的收藏</NavLink>
            <NavLink to="/assets">素材库</NavLink>
            <NavLink to="/experiences">经验库</NavLink>
            <NavLink to="/local-batch">批量制作</NavLink>
          </nav>
          <div className="mast-actions">
            {mcp.channel && (
              <button className="icon" title="本机 MCP 已连接，点击断开" aria-label="断开本机连接" onClick={() => disconnectMcp()}>
                <PlugZap size={17} />
              </button>
            )}
            <ThemeToggle compact />
            {user.role !== 'editor' && (
              <button className="primary new-design" onClick={onCreate ?? (() => setCreate(true))}>
                <Plus size={18} />
                新建设计
              </button>
            )}
          </div>
        </div>
      </header>
      {create && <NewProject onClose={() => setCreate(false)} />}
    </>
  );
}
function Shell({ user }: { user: User }) {
  const [create, setCreate] = useState(false);
  const openCreate = () => setCreate(true);
  return (
    <>
      <StudioHeader user={user} onCreate={openCreate} />
      {create && <NewProject onClose={() => setCreate(false)} />}
      <main className="studio-main">
        <Routes>
          {['/', '/templates', '/favorites', '/projects'].map((path) => (
            <Route
              path={path}
              key={path}
              element={
                path === '/' ? (
                  <Navigate to="/templates" replace />
                ) : (
                  <Library
                    key={path}
                    user={user}
                    mode={
                      path === '/projects' ? 'projects' : path === '/favorites' ? 'favorites' : 'templates'
                    }
                    onCreate={openCreate}
                  />
                )
              }
            />
          ))}
          <Route path="/experiences" element={<ExperienceLibrary />} />
          <Route path="/assets" element={<Assets user={user} />} />
          <Route path="/local-batch" element={<BatchPage user={user} />} />
          <Route path="*" element={<Navigate to="/templates" replace />} />
        </Routes>
      </main>
    </>
  );
}

function EditorRoute() {
  const {id} = useParams();
  return <Editor key={id} user={localUser} />;
}

export function App() {
  return <BrowserRouter>
    <Suspense fallback={opening}>
      <Routes>
        <Route path="/editor/:id" element={<EditorRoute />} />
        <Route path="/raw" element={<RawWorkspace account={localUser.id} header={<StudioHeader user={localUser} />} />} />
        <Route path="*" element={<Shell user={localUser} />} />
      </Routes>
    </Suspense>
  </BrowserRouter>;
}
