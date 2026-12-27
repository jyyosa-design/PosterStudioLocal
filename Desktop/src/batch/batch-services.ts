import type {Asset,BatchDraft,BatchDraftSummary,Project,Template} from '@poster/design-schema';
import {api,body,upload} from '../services/api';
import {posterThumbnail} from '../canvas/PosterCanvas';
import {listBatchTargets,suggestBatchBindings,validateBatchSpec} from './batch-engine';
import {importBatchFile} from './batch-import';
import {checkAbort,downloadBatchZip,generateBatch,previewBatchRow} from './batch-render';
import type {BatchServices} from './batch-ui-contract';

export function createBatchServices(navigate:(path:string)=>void):BatchServices{
 let projectSource:{fingerprint:string;id:string}|undefined;
 return {
  async resources(){const [templates,assets,drafts]=await Promise.all([api<Template[]>('/templates'),api<Asset[]>('/assets'),api<BatchDraftSummary[]>('/batches')]);return {templates,assets,drafts};},
  loadDraft:id=>api<BatchDraft>(`/batches/${encodeURIComponent(id)}`),
  saveDraft:({id,name,templateId,spec,version})=>api<BatchDraft>(id?`/batches/${encodeURIComponent(id)}`:'/batches',{method:id?'PUT':'POST',body:body(id?{name,spec,version}:{name,templateId,spec})}),
  async deleteDraft(id){await api(`/batches/${encodeURIComponent(id)}`,{method:'DELETE'});},
  importFile:importBatchFile,
  async uploadImages(files,signal){
   if(files.length>200)throw Error('一次最多上传 200 张商品图片');
   const assets:Asset[]=[];
   for(const file of files){checkAbort(signal);try{assets.push(await upload(file,'批量商品'));}catch(error){throw Error(`${file.name} 上传失败；已成功上传 ${assets.length} 张，可在素材库查看。${error instanceof Error?error.message:''}`);}checkAbort(signal);}
   return assets;
  },
  targets:listBatchTargets,suggest:suggestBatchBindings,validate:validateBatchSpec,
  preview:previewBatchRow,generate:generateBatch,downloadZip:downloadBatchZip,
  async openProject(name,design,source){
   let batchDraftId=source?.draftId;
   if(source&&!batchDraftId){const fingerprint=JSON.stringify([source.templateId,source.spec]);if(projectSource?.fingerprint===fingerprint)batchDraftId=projectSource.id;else{const draft=await api<BatchDraft>('/batches',{method:'POST',body:body({name:`项目转换来源 · ${name}`.slice(0,200),templateId:source.templateId,spec:source.spec})});projectSource={fingerprint,id:draft.id};batchDraftId=draft.id;}}
   let thumbnail:string|undefined;try{thumbnail=await posterThumbnail(design);}catch{}
   const project=await api<Project>('/projects',{method:'POST',body:body({name,folder:'批量制作',design,batchDraftId,thumbnail})});navigate(`/editor/${project.id}`);
  },
 };
}
