import type {DesignDocument} from '@poster/design-schema';
export interface RecoveryRecord {schema:2;id:string;userId:string;projectId:string;tabId:string;baseVersion:number;name:string;design:DesignDocument;createdAt:number;updatedAt:number}
export interface RecoveryBackend {name:string;readAll():Promise<string[]>;put(id:string,raw:string):Promise<void>;remove(id:string):Promise<void>}
export interface RecoveryReceipt {durable:boolean;errors:string[]}
export interface RecoveryRepository {
 put(record:RecoveryRecord):Promise<RecoveryReceipt>;
 list(userId:string,projectId:string):Promise<{records:RecoveryRecord[];errors:string[]}>;
 remove(userId:string,projectId:string,id:string,expectedUpdatedAt?:number):Promise<{removed:boolean;errors:string[]}>;
}
