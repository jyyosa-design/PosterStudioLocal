export interface ProjectVersionInfo {version:number;updatedAt:string}
export interface VersionMonitorEnvironment {
 isVisible:()=>boolean;
 listenVisibility:(listener:()=>void)=>()=>void;
 every:(callback:()=>void,interval:number)=>unknown;
 cancel:(timer:unknown)=>void;
}
const browserEnvironment:VersionMonitorEnvironment={
 isVisible:()=>document.visibilityState==='visible',
 listenVisibility:listener=>{document.addEventListener('visibilitychange',listener);return()=>document.removeEventListener('visibilitychange',listener);},
 every:(callback,interval)=>window.setInterval(callback,interval),
 cancel:timer=>window.clearInterval(timer as number)
};

/** Monitor metadata only. The caller decides how to preserve and load document changes. */
export function startProjectVersionMonitor({currentVersion,fetchVersion,onNewVersion,environment=browserEnvironment,interval=15_000}:{
 currentVersion:()=>number|null;
 fetchVersion:(signal:AbortSignal)=>Promise<ProjectVersionInfo>;
 onNewVersion:(info:ProjectVersionInfo)=>Promise<void>|void;
 environment?:VersionMonitorEnvironment;
 interval?:number;
}){
 let stopped=false,inFlight=false,lastAnnounced=0,timer:unknown,controller:AbortController|null=null;
 async function check(){
  if(stopped||inFlight||!environment.isVisible())return;
  inFlight=true;controller=new AbortController();
  try{
   const info=await fetchVersion(controller.signal),current=currentVersion();
   if(stopped||!environment.isVisible()||current===null||!Number.isSafeInteger(info.version)||info.version<=current||info.version<=lastAnnounced)return;
   lastAnnounced=info.version;await onNewVersion(info);
  }catch{/* A metadata check must not interrupt editing. The next foreground interval retries. */}
  finally{inFlight=false;controller=null;}
 }
 function visibility(){
  if(timer!==undefined){environment.cancel(timer);timer=undefined;}
  if(!environment.isVisible()){controller?.abort();return;}
  void check();timer=environment.every(()=>void check(),interval);
 }
 const unlisten=environment.listenVisibility(visibility);visibility();
 return()=>{stopped=true;unlisten();if(timer!==undefined)environment.cancel(timer);controller?.abort();};
}
