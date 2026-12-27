import {useMemo} from 'react';
import {useNavigate} from 'react-router-dom';
import type {User} from '@poster/design-schema';
import {BatchWorkspace} from './BatchWorkspace';
import {createBatchServices} from './batch-services';
import './batch-workspace.css';
import './batch-jobs.css';

export default function BatchPage({user}:{user:User}){
 const navigate=useNavigate(),services=useMemo(()=>createBatchServices(navigate),[navigate]);
 return <div className="bj-shell">
  <nav className="bj-nav" aria-label="批量制作导航">本地批量制作 · 使用本地模板，草稿保存到工作区，生成后请下载结果。</nav>
  <BatchWorkspace user={user} services={services}/>
 </div>;
}
