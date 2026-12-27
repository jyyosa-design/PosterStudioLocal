import type {BatchSpec,BatchRow,BatchIssue,Template} from './index';
export type BatchJobState='ready'|'running'|'paused'|'completed'|'partial_failed'|'failed'|'cancelled'|'expired';
export type BatchItemState='pending'|'running'|'succeeded'|'failed';
export interface BatchJobCounts{pending:number;running:number;succeeded:number;failed:number}
export interface BatchArtifact{id:string;url:string;thumbnailUrl?:string;mime:string;width:number;height:number;bytes:number;thumbnailBytes?:number;sha256:string}
export interface BatchItemInput{row:BatchRow;images:Array<{elementId:string;src:string;assetId?:string}>;issues:BatchIssue[]}
export interface BatchJobItem{rowId:string;ordinal:number;filename:string;state:BatchItemState;attempt:number;inputVersion:number;error:string;artifact:BatchArtifact|null;input?:BatchItemInput}
export interface BatchJobSummary{id:string;name:string;templateName:string;ownerId:string;scope:'personal'|'workspace';state:BatchJobState;format:BatchSpec['format'];scale:number;counts:BatchJobCounts;bytes:number;version:number;createdAt:string;updatedAt:string;expiresAt:string;error:string}
export interface BatchJob extends BatchJobSummary{template:Template;spec:BatchSpec;items:BatchJobItem[];leaseExpiresAt:number|null;execution:'browser';sourceDraftId?:string|null;sourceDraftVersion?:number;quota?:BatchQuota}
export interface BatchQuota{userBytes:number;workspaceBytes:number;userLimit:number;workspaceLimit:number;jobLimit:number;fileLimit:number;retentionDays:number}
export interface BatchJobList{jobs:BatchJobSummary[];total:number;page:number;pageSize:number;quota:BatchQuota}
export interface BatchLease{token:string;job:BatchJob;rowIds:string[]}
export const BATCH_JOB_LIMITS={fileBytes:20_000_000,jobBytes:128_000_000,userBytes:512_000_000,workspaceBytes:2_000_000_000,retentionDays:14,metadataDays:90,userJobs:100,workspaceJobs:500,leaseMs:60_000} as const;
