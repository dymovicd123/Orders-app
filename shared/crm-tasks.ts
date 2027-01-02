export type CrmTaskState='open'|'done'
export type CrmTask={id:string;leadId:string;leadName:string;ownerId:number|null;ownerName:string;title:string;dueDate:string;state:CrmTaskState;revision:number;createdAt:string;updatedAt:string;completedAt:string|null}
export type CrmTaskEvent={revision:number;kind:'created'|'completed'|'reopened'|'edited';actorName:string;title:string;dueDate:string;state:CrmTaskState;createdAt:string}
export type CrmTaskCounts={overdue:number;today:number;upcoming:number;done:number}
export type CrmTaskList={ok:true;tasks:CrmTask[];counts:CrmTaskCounts;hasMore:boolean;today:string}
export const crmTaskToday=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Almaty',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())
export const validCrmTaskDate=(s:unknown):s is string=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s

export const workBuckets=['waiting','overdue','today','stalled','upcoming','done'] as const
export type WorkBucket=typeof workBuckets[number]
export type WorkRow=CrmTask & {
 kind:'task'|'contact'|'waiting'|'stalled'
 bucket:WorkBucket
 channel:string
 account:string
 subject:string
}
export type WorkSummary={ownerId:number|null;ownerName:string;bucket:WorkBucket;n:number}
export function workSummary(groups:WorkSummary[],owner:string){
 const counts={waiting:0,overdue:0,today:0,stalled:0,upcoming:0,done:0}
 const owners=new Map<number,string>()
 for(const g of groups){
  if(g.ownerId!=null)owners.set(g.ownerId,g.ownerName)
  if(!owner||Number(owner)===(g.ownerId??0))counts[g.bucket]+=g.n
 }
 return {counts,owners:Array.from(owners,([id,name])=>({id,name})).sort((a,b)=>a.name.localeCompare(b.name,'ru'))}
}
export type WorkList=ReturnType<typeof workSummary>&{ok:true;today:string;tasks:WorkRow[];hasMore:boolean}
