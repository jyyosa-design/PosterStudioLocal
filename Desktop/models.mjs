// Optional build-time step. The application only reads packaged files.
import {createHash} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

export const models={
  'subject.onnx':{
    url:'https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2netp.onnx',
    expected:'309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8'
  },
  'landmarks.task':{
    url:'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
    expected:'64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff'
  }
};
if (resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  await mkdir('public/models',{recursive:true});
  for (const [name,{url,expected}] of Object.entries(models)){
    const dest='public/models/'+name;
    let bytes=await readFile(dest).catch(()=>null);
    if(!bytes){
      const response=await fetch(url,{signal:AbortSignal.timeout(90000)});
      if(!response.ok)throw Error(name+' HTTP '+response.status);
      bytes=Buffer.from(await response.arrayBuffer());
    }
    if(createHash('sha256').update(bytes).digest('hex')!==expected)throw Error('Unexpected digest: '+name);
    await writeFile(dest,bytes,{flag:'wx'}).catch(e=>{if(e.code!=='EEXIST')throw e;});
    console.log('Verified',name);
  }
}
