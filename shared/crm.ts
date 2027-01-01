export const crmStages = [
 ['new','Новый лид'],['working','В работе'],['contacted','Контакт установлен'],['offer','Предложение'],['decision','Ожидает решения'],['won','Успешно'],['lost','Не состоялось'],
] as const
export const crmSources = [['manual','Вручную'],['whatsapp','WhatsApp'],['instagram','Instagram'],['telegram','Telegram'],['phone','Телефон'],['other','Другое']] as const
export type CrmStage=typeof crmStages[number][0]|`s_${string}`
export type CrmSource=typeof crmSources[number][0]
export const crmClosed=(stage:CrmStage)=>stage==='won'||stage==='lost'
export const crmStageLabel=(stage:CrmStage)=>crmStages.find(s=>s[0]===stage)?.[1]||stage
export const crmSourceLabel=(source:CrmSource)=>crmSources.find(s=>s[0]===source)?.[1]||source
export function canUseCrm(user:{role:string;employeeRole?:string;managerId?:number|null}|null|undefined){
 return !!user&&(user.role==='admin'||(user.role==='manager'&&user.employeeRole==='Менеджер'&&Number(user.managerId)>0))
}
export type CrmLead={details?:import('./crm-details.ts').DealDetails;pipelineId?:string;id:string;name:string;phone:string;source:CrmSource;stage:CrmStage;ownerId:number|null;ownerName:string;subject:string;nextAction:string;dueDate:string;lossReason:string;revision:number;createdAt:string;updatedAt:string}
export type CrmOwner={id:number;name:string}
export type CrmEvent={fromPipeline?:string;toPipeline?:string;id:string;kind:'created'|'changed'|'note';actorName:string;body:string;fromStage:CrmStage|null;toStage:CrmStage|null;fromOwner:number|null;toOwner:number|null;createdAt:string}
export type CrmList={ok:true;leads:CrmLead[];owners:CrmOwner[];total:number;counts:Partial<Record<CrmStage,number>>;hasMore:boolean}
export type CrmDetail={ok:true;lead:CrmLead;events:CrmEvent[];hasMore:boolean}

// Match the ERP's digits-only identity, but never interpret a social handle as a phone.
export function crmContactPhone(value:unknown){if(typeof value!=='string'||!/^\+?[\d\s().-]+$/.test(value.trim()))return '';const n=value.replace(/\D/g,'');return n.length>=7&&n.length<=15?n:''}
export type CrmLinkedOrder={id:number;externalId:string;createdAt:string;status:string;orderDate:string;shippingStatus:string;totalAmount:number;receivedAmount:number;debtAmount:number;returnAmount:number;customerChanged:number}
