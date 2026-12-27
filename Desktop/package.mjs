import {cp, mkdir, readFile, writeFile, rm, rename, readdir} from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync as run } from 'node:child_process';
import * as PE from 'pe-library';
import { Resource, Data } from 'resedit';

const {productName,version}=JSON.parse(await readFile('package.json','utf8'));
const target = process.argv[2] || process.platform;
const directory = resolve('.cache',target==='win32'?'win32':'mac');
const out = resolve('../dist');
const name = 'PosterStudioLocal-'+version;
const metadata = JSON.parse(await readFile('build/package.json','utf8'));
if(metadata.version!==version) throw Error('Run npm run build first');
await mkdir(out,{recursive:true});
await rm(directory,{force:true,recursive:true});
await mkdir(directory,{recursive:true});
async function populate(resources){
  await rm(join(resources,'default_app.asar'),{force:true});
  await cp('build',join(resources,'app'),{recursive:true});
}
if(target==='win32'){
  const bin = 'PosterStudioLocal.exe';
  if(process.platform==='win32' && !process.env.ELECTRON_WIN_ZIP){
    await cp('node_modules/electron/dist',directory,{recursive:true});
  }else{
    const zip=process.env.ELECTRON_WIN_ZIP;
    const checksums=JSON.parse(await readFile('node_modules/electron/checksums.json','utf8'));
    const release=JSON.parse(await readFile('node_modules/electron/package.json','utf8'));
    if(!zip||createHash('sha256').update(await readFile(zip)).digest('hex')!==checksums['electron-v'+release.version+'-win32-x64.zip'])
      throw Error('Set ELECTRON_WIN_ZIP to the matching verified Electron x64 release.');
    run('unzip',['-q',zip,'-d',directory]);
  }
  const original=join(directory,'electron.exe');
  const exe=PE.NtExecutable.from(await readFile(original),{ignoreCert:true});
  const resources=PE.NtExecutableResource.from(exe);
  const icons=Data.IconFile.from(await readFile('branding/Poster.ico'));
  for (const group of Resource.IconGroupEntry.fromEntries(resources.entries)){
    Resource.IconGroupEntry.replaceIconsForResource(resources.entries,group.id,group.lang,icons.icons.map(i=>i.data));
  }
  const vi=Resource.VersionInfo.fromEntries(resources.entries)[0];
  vi.setFileVersion(version+'.0',1033);
  vi.setProductVersion(version+'.0',1033);
  vi.setStringValues({lang:1033,codepage:1200},{FileDescription:productName,ProductName:productName,
    InternalName:bin,OriginalFilename:bin,CompanyName:'Poster Studio Local contributors'});
  vi.outputToResourceEntries(resources.entries);
  resources.outputResource(exe);
  await writeFile(join(directory,bin),Buffer.from(exe.generate()));
  await rm(original);
  await populate(join(directory,'resources'));
  await cp('branding/PosterStudioMCP.cmd',join(directory,'PosterStudioMCP.cmd'));
  const files=[];
  async function enumerate(path=''){
    for(const item of await readdir(join(directory,path),{withFileTypes:true})){
      const rel=join(path,item.name);
      if(item.isDirectory()) await enumerate(rel);
      files.push((item.isDirectory()?'RMDir':'Delete')+' "$INSTDIR\\'+rel.replaceAll('/','\\')+'"');
    }
  }
  await enumerate();
  await writeFile('.cache/remove.nsh',files.join('\n')+'\n');
  if(!process.argv.includes('--stage')){
    const prefix=process.platform==='win32'?'/':'-';
    run(process.env.MAKENSIS || 'makensis',[prefix+'V2',prefix+'DVERSION='+version,'installer.nsi'],{stdio:'inherit'});
  }
} else if (target==='darwin' && process.platform==='darwin' && process.arch==='arm64'){
  const bundle=join(directory,productName+'.app');
  const content=join(bundle,'Contents');
  run('ditto',['node_modules/electron/dist/Electron.app',bundle]);
  await populate(join(content,'Resources'));
  await cp('branding/Poster.icns',join(content,'Resources/electron.icns'));
  await rename(join(content,'MacOS/Electron'),join(content,'MacOS',productName));
  const plist=join(content,'Info.plist');
  for(const [key,value] of Object.entries({
    CFBundleName:productName, CFBundleDisplayName:productName, CFBundleExecutable:productName,
    CFBundleIdentifier:'org.posterstudio.local.desktop', CFBundleVersion:version, CFBundleShortVersionString:version
  })) run('plutil',['-replace',key,'-string',value,plist]);
  run('plutil',['-remove','ElectronAsarIntegrity',plist]);
  for(const f of ['LICENSE','LICENSES.chromium.html'])await cp('node_modules/electron/dist/'+f,join(content,'Resources',f));
  run('codesign',['--force','--deep','--sign','-',bundle]);
  run('codesign',['--verify','--strict','--deep',bundle]);
  if(!process.argv.includes('--stage')){
    run('ln',['-s','/Applications',join(directory,'Applications')]);
    run('hdiutil',['create','-quiet','-srcfolder',directory,'-volname',productName,'-format','UDZO','-ov',join(out,name+'-macOS-arm64.dmg')]);
  }
} else throw Error('Use macOS arm64 or Windows x64.');
