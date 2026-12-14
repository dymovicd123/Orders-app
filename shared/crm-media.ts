export const CRM_MAX_FILE_BYTES=50_000_000
export const CRM_D1_LIMIT_BYTES=10_000_000_000
export const CRM_DEFAULT_MEDIA_BUDGET=10_000_000_000
export const crmMediaTypes={
 'image/jpeg':'image','image/png':'image','image/webp':'image','image/gif':'image',
 'video/mp4':'video','video/webm':'video','audio/mpeg':'audio','audio/ogg':'audio','audio/mp4':'audio','audio/webm':'audio','audio/wav':'audio',
 'application/pdf':'document','application/vnd.openxmlformats-officedocument.wordprocessingml.document':'document',
 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':'document','text/plain':'document'
} as const
export type CrmMediaKind='image'|'video'|'audio'|'document'
export type CrmMediaFile={id:string;name:string;mime:string;kind:CrmMediaKind;bytes:number;state:'uploading'|'ready'|'deleting'|'deleted'|'failed';createdAt:string}
export type CrmMediaAdminFile=CrmMediaFile&{conversationId:string;contactName:string;references:number;protected:boolean}
export type CrmMediaStats={ok:true;enabled:boolean;d1Bytes:number|null;d1Limit:number;usedBytes:number;reservedBytes:number;budgetBytes:number;hardLimit:boolean;retentionDays:number;byKind:{kind:CrmMediaKind;bytes:number;count:number}[]}
export function crmMediaKind(mime:string):CrmMediaKind|null{return Object.prototype.hasOwnProperty.call(crmMediaTypes,mime)?crmMediaTypes[mime as keyof typeof crmMediaTypes]:null}
export function crmMediaWarning(used:number,budget:number){const p=budget>0?used/budget:0;return p>=1?100:p>=.95?95:p>=.85?85:p>=.7?70:0}
