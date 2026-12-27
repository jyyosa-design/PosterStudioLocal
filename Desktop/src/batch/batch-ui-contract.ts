import type {Asset,Template,DesignDocument,User} from '@poster/design-schema';
import type {BatchSpec,BatchTable,BatchDraft,BatchDraftSummary,BatchTarget,BatchIssue,BatchBinding} from '@poster/design-schema';
export interface BatchPreview {rowId:string;design:DesignDocument;issues:BatchIssue[];thumbnail:string}
export interface BatchOutput extends BatchPreview {filename:string;blob?:Blob;error?:string}
export interface BatchProgress {done:number;total:number;success:number;failed:number;rowId:string}
/** Concrete adapters will use the existing authenticated API and Fabric renderer. */
export interface BatchServices {
 resources():Promise<{templates:Template[];assets:Asset[];drafts:BatchDraftSummary[]}>;
 loadDraft(id:string):Promise<BatchDraft>;
 saveDraft(input:{id?:string;name:string;templateId:string;spec:BatchSpec;version?:number}):Promise<BatchDraft>;
 deleteDraft(id:string):Promise<void>;
 importFile(file:File,signal?:AbortSignal):Promise<BatchTable>;
 uploadImages(files:File[],signal?:AbortSignal):Promise<Asset[]>;
 targets(design:DesignDocument):BatchTarget[];
 suggest(design:DesignDocument,columns:string[]):BatchBinding[];
 validate(spec:BatchSpec):BatchIssue[];
 preview(template:Template,spec:BatchSpec,rowId:string,assets:Asset[],signal?:AbortSignal):Promise<BatchPreview>;
 generate(template:Template,spec:BatchSpec,assets:Asset[],progress:(p:BatchProgress)=>void,signal?:AbortSignal):Promise<BatchOutput[]>;
 downloadZip(outputs:BatchOutput[],name:string):Promise<void>;
 openProject(name:string,design:DesignDocument,source?:{templateId:string;spec:BatchSpec;draftId?:string}):Promise<void>;
}
export interface BatchWorkspaceProps {user:User;services:BatchServices;onCreateJob?:(input:{name:string;templateId:string;spec:BatchSpec;draftId?:string;draftVersion?:number})=>Promise<void>}
