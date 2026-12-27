import type {DesignDocument,Asset,Template} from './index';
/** Frozen Phase 4.1 boundary. Browser rendering stays Fabric; no server image renderer. */
export interface BatchRow {id:string;values:Record<string,string>}
export interface BatchTable {columns:string[];rows:BatchRow[]}
export interface TextFitPolicy {mode:'shrink'|'fixed'|'wrap';minFontSize:number;maxLines:number;padding:number}
export interface BatchBinding {elementId:string;column:string;prefix?:string;suffix?:string;required:boolean;fit?:TextFitPolicy}
export interface BatchImageOverride {rowId:string;elementId:string;assetId:string}
export interface BatchSpec extends BatchTable {skuColumn:string;bindings:BatchBinding[];imageOverrides:BatchImageOverride[];filenamePattern:string;format:'png'|'jpeg'|'webp';scale:number}
export interface BatchTarget {elementId:string;role:string;name:string;kind:'text'|'image';sample:string}
export interface BatchIssue {severity:'error'|'warning';code:string;message:string;rowId?:string;elementId?:string}
export interface BatchDraft {id:string;name:string;template:Template;spec:BatchSpec;version:number;ownerId:string;createdAt:string;updatedAt:string}
export interface BatchDraftSummary {id:string;name:string;templateName:string;rowCount:number;version:number;ownerId:string;createdAt:string;updatedAt:string}
export const BATCH_LIMITS={rows:200,columns:40,cellChars:10000,jsonBytes:2_000_000,inputBytes:4_000_000,zipBytes:128_000_000} as const;
// engine module must export these exact signatures, with no browser/global DOM dependency:
// listBatchTargets(design:DesignDocument):BatchTarget[]
// suggestBatchBindings(design:DesignDocument,columns:string[]):BatchBinding[]
// validateBatchSpec(spec:BatchSpec):BatchIssue[]
// resolveBatchImage(value:string,sku:string,assets:Asset[]):{asset?:Asset;error?:'missing'|'ambiguous'|'external'}
// prepareBatchRow(template:DesignDocument,spec:BatchSpec,row:BatchRow,assets:Asset[]):{design:DesignDocument;issues:BatchIssue[]}
// batchFilename(pattern:string,row:BatchRow,skuColumn:string,templateName:string,format:BatchSpec['format'],used:Set<string>):string
