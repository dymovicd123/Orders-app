import type {CrmChannel,InboxAccount} from './crm-inbox.ts'
export type ChannelMode='enabled'|'paused'|'archived'
export type ChannelProfile=InboxAccount&{
 revision:number;mode:ChannelMode;pipelineId:string|null;draft:boolean;lastIn:string|null;lastOut:string|null
 pending:number;sending:number;failed:number;uncertain:number
}
export type ChannelChange={id:string;label:string;channel:CrmChannel;revision:number;mode:ChannelMode}
export type ChannelIssue={id:string;conversationId:string;accountId:string;name:string;status:'failed'|'uncertain';attempts:number;occurredAt:string;reason:string}
export type ChannelReport={accounts:ChannelProfile[];issues:ChannelIssue[];hasMore:boolean}
export const deliveryReasons={
 rate:'Временное ограничение канала',recipient:'Адресат недоступен',format:'Канал не поддерживает формат сообщения',
 access:'Проверьте доступ к каналу',media:'Вложение недоступно',rejected:'Канал отклонил сообщение',
 timeout:'Подтверждения нет. Проверьте переписку в приложении канала.'
}
export type Reason=keyof typeof deliveryReasons
export function deliveryReason(status:string,code:unknown){
 if(status==='uncertain')return deliveryReasons.timeout
 return typeof code==='string'&&Object.hasOwn(deliveryReasons,code)?deliveryReasons[code as Reason]:deliveryReasons.rejected
}
