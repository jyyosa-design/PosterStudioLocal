import { build } from 'esbuild';
import { mkdir, readFile, writeFile, cp, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { models } from './models.mjs';

const pkg = JSON.parse(await readFile('package.json', 'utf8'));
await mkdir('build', {recursive:true});
for (const [name, {expected}] of Object.entries(models)) {
  const data = await readFile('build/ui/models/'+name).catch(()=>null);
  if(!data) console.warn('Optional model unavailable:',name);
  else if(createHash('sha256').update(data).digest('hex')!==expected) throw Error('Unexpected model: '+name);
}
await build({
  entryPoints: ['bridge/poster-local.mjs'], bundle: true, platform:'node', format:'esm', target:'node24',
  outfile:'build/mcp.mjs', banner:{js:"import {createRequire} from 'node:module'; const require = createRequire(import.meta.url);"},
  external:['bufferutil','utf-8-validate'], legalComments:'eof',
});
const {name, productName, version, main, license} = pkg;
await writeFile('build/package.json', JSON.stringify({name, productName, version, main, license}));
for (const file of ['main.cjs','check.cjs','notices','../LICENSE']) {
  await cp(file,'build/'+file.replace('../',''),{recursive:true});
}
const licenses = [];
for(const [path, info] of Object.entries(JSON.parse(await readFile('package-lock.json','utf8')).packages)){
  if (!path || !path.includes('node_modules/')) continue;
  const files = await readdir(path).catch(()=>[]);
  if(!files.length) continue;
  licenses.push(path.split('node_modules/').pop()+' '+info.version+' ('+(info.license??'see package')+')');
  for (const f of files.filter(f=>/^(licen[cs]e|notice|ofl)([-.].*)?$/i.test(f))) {
    const text=await readFile(join(path,f),'utf8').catch(()=>'');
    if (text && !text.includes('\0')) licenses.push(text);
  }
}
await writeFile('build/notices/Dependencies.txt',licenses.join('\n\n'));
