import { blankDesign, elementDefaults, rawParamsSchema, suggestBatchBindings, type Template } from '@poster/design-schema';
import { importBatchFile } from './batch/batch-import';
import { emptySpec } from './batch/batch-ui-helpers';
import { generateBatch } from './batch/batch-render';
import { materialize, renderTask } from './editor/program/runtime';
import { preparePsdImport } from './psd/import';
import { exportLayeredPsd } from './psd/export';
import { browserEngine } from './raw/engine';
import { packPoster, readPoster } from './services/portable';

export async function verifyWorkflows() {
  const design = blankDesign(480,360);
  design.elements.push(elementDefaults('text',{name:'标题',role:'product.title',text:'示例',x:20,y:36,width:400,height:100,fontSize:48}));
  const log:string[]=[];
  try {
    const result=await exportLayeredPsd(design,()=>new Worker(new URL('./psd/writer.worker.ts',import.meta.url),{type:'module'}));
    const plan=await preparePsdImport(new File([result.blob],'sample.psd'));
    if(plan.layers<1||plan.editableText<1)throw Error('PSD text');
    log.push('PSD layered write and read');
    const program={name:'直线',kind:'draw',panel:'sidebar',version:1,controls:[],
      code:'return [{points:[0,0,w,h],color:"#ff4433",width:8}]'} as const;
    const task={...program,controls:[]};
    const draft=await renderTask(design,{program:task},new AbortController().signal);
    const updated=await materialize(draft,task,true);
    draft.release();
    if(!updated.elements[1].assetId)throw Error('Code');
    log.push('Code draw, rasterize and apply');
    const file=new File([await packPoster(updated)],'design.poster');
    const restored=await readPoster(file);
    if(restored.elements[1].program?.code!==task.code||restored.elements[1].assetId!==updated.elements[1].assetId)
      throw Error('poster round trip');
    let rejected=false;
    try{await readPoster(new File([file.slice(0,-1)],file.name));}catch{rejected=true;}
    if(!rejected)throw Error('truncated file accepted');
    log.push('poster asset round trip and corruption rejection');
    const table=await importBatchFile(new File(['sku,标题\na,春日\nb,夏日\n'],'batch.csv',{type:'text/csv'}));
    const template:Template={id:'test',name:'海报',version:1,category:'',style:'',tags:[],createdAt:'',design};
    const spec={...emptySpec(),...table,skuColumn:'sku',bindings:suggestBatchBindings(design,table.columns)};
    const rows=await generateBatch(template,spec,[],()=>{});
    if(rows.length!==2||rows.some(x=>!x.blob?.size)||rows[1].design.elements[0].text!=='夏日')
      throw Error('CSV output '+(rows[0]?.error??''));
    log.push('CSV and two PNGs');
    const canvas=new OffscreenCanvas(1200,800);
    const c=canvas.getContext('2d')!;
    const grad=c.createLinearGradient(0,0,1200,800);
    grad.addColorStop(0,'#007744');grad.addColorStop(1,'#55afff');
    c.fillStyle=grad;c.fillRect(0,0,1200,800);
    const source=new File([await canvas.convertToBlob()],'gradient.png',{type:'image/png'});
    const engine=browserEngine();
    try{
      const job={file:source,sourceId:'gradient',params:rawParamsSchema.parse({exposure:0.8})};
      const preview=await engine.render({...job,format:'preview'});
      const exported=await engine.render({...job,format:'png16'});
      const header=new Uint8Array(await exported.blob.slice(0,26).arrayBuffer());
      if(!preview.blob.size||!preview.histogram||header[24]!==16)throw Error('Develop');
      log.push('RAW preview '+preview.backend+', histogram and PNG16 '+exported.backend);
    }finally{engine.close();}
    if ((await fetch('/models/subject.onnx')).ok) {
      const {segment}=await import('./advanced/segment');
      c.fillStyle='#FFFFFF';c.fillRect(250,160,650,400);
      let inference=false;
      try{await segment(canvas,AbortSignal.timeout(30000),()=>{inference=true;});}
      catch(e){if(!inference||!String(e).includes('明显主体'))throw e;}
      if(!inference)throw Error('No local subject model');
      log.push('subject model inference');
    }
    if ((await fetch('/models/landmarks.task')).ok) {
      const {detectFace}=await import('./portrait/detect');
      const img=new Image();
      img.src=URL.createObjectURL(source);
      try{await img.decode();await detectFace(img,AbortSignal.timeout(30000));}
      finally{URL.revokeObjectURL(img.src);}
      log.push('landmark model inference on a no-face image');
    }
    return {log,ok:true};
  } catch(error) {return {log,ok:false,error:String(error).slice(0,250)};}
}
