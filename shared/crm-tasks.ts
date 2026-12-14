export type CrmTaskState='open'|'done'
export type CrmTask={id:string;leadId:string;leadName:string;ownerId:number|null;ownerName:string;title:string;dueDate:string;state:CrmTaskState;revision:number;createdAt:string;updatedAt:string;completedAt:string|null}
export type CrmTaskEvent={revision:number;kind:'created'|'completed'|'reopened'|'edited';actorName:string;title:string;dueDate:string;state:CrmTaskState;createdAt:string}
export type CrmTaskCounts={overdue:number;today:number;upcoming:number;done:number}
export type CrmTaskList={ok:true;tasks:CrmTask[];counts:CrmTaskCounts;hasMore:boolean;today:string}
export const crmTaskToday=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Almaty',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())
export const validCrmTaskDate=(s:unknown):s is string=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s
