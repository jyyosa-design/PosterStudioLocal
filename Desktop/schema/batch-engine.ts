import {BATCH_LIMITS,cloneDesign,type Asset,type BatchBinding,type BatchIssue,type BatchRow,type BatchSpec,type BatchTarget,type DesignDocument,type DesignElement} from './index';

function targets(elements:DesignElement[],allowed=true):DesignElement[]{
 return elements.flatMap(e=>{
  const active=allowed&&!e.locked&&e.visible;
  return [...(active&&e.editable&&e.role&&(e.type==='text'||e.type==='image')?[e]:[]),...targets(e.children??[],active)];
 });
}
export function listBatchTargets(design:DesignDocument):BatchTarget[]{return targets(design.elements).map(e=>({elementId:e.id,role:e.role!,name:e.name,kind:e.type as 'text'|'image',sample:e.text??e.src??''}));}
const normalize=(s:string)=>s.normalize('NFC').trim().toLocaleLowerCase();
const aliases:Record<string,string[]>={
 'product.title':['商品名称','商品名','标题','product name','title','name'],
 'product.subtitle':['商品副标题','副标题','subtitle'],
 'product.price':['商品价格','价格','售价','price'],
 'product.originalPrice':['商品原价','原价','original price','originalprice'],
 'product.main':['商品主图','主图','商品图片','main image','image'],
 'product.secondary':['商品副图','副图','secondary image'],
 'product.description':['商品描述','描述','description'],
 'product.sellingPoint':['商品卖点','卖点','selling point'],
 'brand.name':['品牌名称','品牌','brand'],
 'promotion.title':['活动标题','活动','promotion'],
 'promotion.discount':['折扣信息','折扣','discount'],
};
export function suggestBatchBindings(design:DesignDocument,columns:string[]):BatchBinding[]{
 return listBatchTargets(design).flatMap(t=>{
  const names=[t.role,t.name,...(Object.hasOwn(aliases,t.role)?aliases[t.role]:[])].map(normalize);
  const column=columns.find(c=>names.includes(normalize(c)));if(!column)return [];
  const fontSize=targets(design.elements).find(e=>e.id===t.elementId)?.fontSize??48;
  return [{elementId:t.elementId,column,required:['product.main','product.title'].includes(t.role),...(t.kind==='text'?{fit:{mode:'shrink' as const,minFontSize:Math.min(16,fontSize),maxLines:t.role.includes('price')?1:t.role==='product.description'?4:2,padding:0}}:{})}];
 });
}
export function validateBatchSpec(spec:BatchSpec):BatchIssue[]{
 const issues:BatchIssue[]=[];
 const error=(code:string,message:string,rowId?:string,elementId?:string)=>issues.push({severity:'error',code,message,...(rowId?{rowId}:{}),...(elementId?{elementId}:{})});
 if(!spec||!Array.isArray(spec.columns)||!Array.isArray(spec.rows)||!Array.isArray(spec.bindings)||!Array.isArray(spec.imageOverrides)){error('spec','批量设置格式无效');return issues;}
 try{if(new TextEncoder().encode(JSON.stringify(spec)).length>BATCH_LIMITS.jsonBytes)error('size','批量设置超过 2MB');}catch{error('spec','批量设置格式无效');return issues;}
 if(!spec.columns.length||spec.columns.length>BATCH_LIMITS.columns)error('columns','商品表需要 1—40 列');
 if(spec.columns.some(c=>typeof c!=='string'||!c.trim()||c.length>BATCH_LIMITS.cellChars)||new Set(spec.columns).size!==spec.columns.length)error('columns','表头不能为空或重复');
 if(!spec.rows.length||spec.rows.length>BATCH_LIMITS.rows)error('rows','商品表需要 1—200 行');
 if(!spec.columns.includes(spec.skuColumn))error('sku-column','请选择有效的商品编号列');
 if(!['png','jpeg','webp'].includes(spec.format)||!Number.isFinite(spec.scale)||spec.scale<=0||spec.scale>4)error('export','导出格式或倍率无效');
 if(typeof spec.filenamePattern!=='string'||!spec.filenamePattern.trim()||spec.filenamePattern.length>500)error('filename','文件名规则需要 1—500 字符');
 const ids=new Set<string>(),skus=new Map<string,string[]>();
 for(const row of spec.rows){
  if(!row||typeof row.id!=='string'||!row.id||row.id.length>100||ids.has(row.id)){error('row-id','商品行标识无效或重复',row?.id);continue;}ids.add(row.id);
  if(!row.values||typeof row.values!=='object'||Array.isArray(row.values)){error('values','商品单元格格式无效',row.id);continue;}
  for(const c of spec.columns)if(!Object.hasOwn(row.values,c)||typeof row.values[c]!=='string'||row.values[c].length>BATCH_LIMITS.cellChars)error('cell','单元格缺失或超过 10000 字符',row.id);
  if(Object.keys(row.values).some(c=>!spec.columns.includes(c)))error('cell','商品数据包含未声明的列',row.id);
  const sku=Object.hasOwn(row.values,spec.skuColumn)?normalize(String(row.values[spec.skuColumn]??'')):'';
  if(!sku)error('sku-empty','商品编号不能为空',row.id);else skus.set(sku,[...(skus.get(sku)??[]),row.id]);
 }
 for(const rows of skus.values())if(rows.length>1)for(const id of rows)error('sku-duplicate','商品编号重复，请修正后生成',id);
 const mapped=new Set<string>();
 for(const b of spec.bindings){
  if(!b||typeof b.elementId!=='string'||!b.elementId||mapped.has(b.elementId)){error('binding','图层映射无效或重复');continue;}mapped.add(b.elementId);
  if(!spec.columns.includes(b.column)||typeof b.required!=='boolean')error('binding','映射列或必填设置无效',undefined,b.elementId);
  if([b.prefix,b.suffix].some(v=>v!==undefined&&(typeof v!=='string'||v.length>1000)))error('binding','前后缀不能超过 1000 字符',undefined,b.elementId);
  const f=b.fit;if(f&&(!['shrink','fixed','wrap'].includes(f.mode)||!Number.isFinite(f.minFontSize)||f.minFontSize<1||f.minFontSize>2000||!Number.isInteger(f.maxLines)||f.maxLines<1||f.maxLines>100||!Number.isFinite(f.padding)||f.padding<0||f.padding>1000))error('fit','文字适配参数无效',undefined,b.elementId);
 }
 const overrides=new Set<string>();
 for(const o of spec.imageOverrides){
  const key=`${o?.rowId}\0${o?.elementId}`;
  if(!o||!ids.has(o.rowId)||typeof o.elementId!=='string'||!o.elementId||typeof o.assetId!=='string'||!o.assetId||overrides.has(key))error('override','图片指定记录无效或重复',o?.rowId,o?.elementId);
  overrides.add(key);
 }
 return issues;
}
export function resolveBatchImage(value:string,sku:string,assets:Asset[]):{asset?:Asset;error?:'missing'|'ambiguous'|'external'}{
 const v=normalize(value),s=normalize(sku);
 if(v){
  const direct=assets.filter(a=>normalize(a.id)===v||normalize(a.url)===v);
  if(direct.length)return direct.length===1?{asset:direct[0]}:{error:'ambiguous'};
  if(/(?:^[a-z][a-z0-9+.-]*:|[\\/]|\x00|^\.\.?$)/i.test(v))return {error:'external'};
 }
 const matches=assets.filter(a=>v?normalize(a.name)===v:!!s&&normalize(a.name).replace(/\.(png|jpe?g|webp)$/i,'')===s);
 return matches.length===1?{asset:matches[0]}:{error:matches.length?'ambiguous':'missing'};
}
export function prepareBatchRow(template:DesignDocument,spec:BatchSpec,row:BatchRow,assets:Asset[]):{design:DesignDocument;issues:BatchIssue[]}{
 const design=cloneDesign(template),allowed=targets(design.elements),issues:BatchIssue[]=[];
 const error=(code:string,message:string,elementId:string)=>issues.push({severity:'error',code,message,rowId:row.id,elementId});
 for(const b of spec.bindings){
  const e=allowed.find(e=>e.id===b.elementId);if(!e){error('target','映射图层不可编辑、不可见或已锁定',b.elementId);continue;}
  const value=Object.hasOwn(row.values,b.column)?row.values[b.column]:'';
  if(typeof value!=='string'){error('cell','映射单元格格式无效',e.id);continue;}
  if(e.type==='text'){
   if(!value.trim()&&b.required){error('required','必填文字为空',e.id);continue;}
   const text=(b.prefix??'')+value+(b.suffix??'');if(text.length>10000){error('text-length','文字含前后缀超过 10000 字符',e.id);continue;}e.text=text;
  }else{
   const override=spec.imageOverrides.find(o=>o.rowId===row.id&&o.elementId===e.id);
   const result=override?{asset:assets.find(a=>a.id===override.assetId),error:'missing' as const}:resolveBatchImage(value,row.values[spec.skuColumn]??'',assets);
   if(result.asset){e.src=result.asset.url;e.assetId=result.asset.id;}
   else if(b.required||value.trim()||override)error(`image-${result.error}`,result.error==='ambiguous'?'同名图片存在多个候选，请手动指定':result.error==='external'?'图片必须来自可访问素材库':'找不到商品图片，请上传或手动指定',e.id);
  }
 }
 for(const override of spec.imageOverrides.filter(o=>o.rowId===row.id&&!spec.bindings.some(b=>b.elementId===o.elementId))){
  const e=allowed.find(e=>e.id===override.elementId&&e.type==='image'),asset=assets.find(a=>a.id===override.assetId);
  if(!e)error('target','图片指定目标不可编辑或已锁定',override.elementId);
  else if(!asset)error('image-missing','指定图片不可访问',e.id);
  else {e.src=asset.url;e.assetId=asset.id;}
 }
 return {design,issues};
}
export function batchFilename(pattern:string,row:BatchRow,skuColumn:string,templateName:string,format:BatchSpec['format'],used:Set<string>):string{
 const raw=pattern.replace(/\{([^{}]+)\}/g,(_,key:string)=>key==='模板名称'||key==='templateName'?templateName:key==='商品编号'||key==='sku'?row.values[skuColumn]??'':Object.hasOwn(row.values,key)?row.values[key]:'');
 const wellFormed=Array.from(raw,c=>/^[\uD800-\uDFFF]$/.test(c)?'_':c).join('');
 let stem=wellFormed.normalize('NFC').replace(/[\\/:*?"<>|\x00-\x1f\x7f]/g,'_').replace(/^\.+|[. ]+$/g,'').trim()||'poster';
 if(/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(stem))stem='_'+stem;
 const ext=format==='jpeg'?'jpg':format;let n=1,name='';
 const reserved=new Set([...used].map(normalize));
 const prefix=(limit:number)=>{let value='',bytes=0;for(const c of stem){const point=c.codePointAt(0)!,size=point<128?1:point<2048?2:point<65536?3:4;if(bytes+size>limit)break;value+=c;bytes+=size;}return value;};
 do{const suffix=n===1?'':`_${n}`;name=prefix(120-ext.length-1-suffix.length)+suffix+'.'+ext;n++;}while(reserved.has(normalize(name)));
 used.add(name);return name;
}
