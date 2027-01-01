import type {CrmMediaFile} from './crm-media.ts'
export const crmChannels=[['whatsapp','WhatsApp'],['instagram','Instagram'],['telegram','Telegram'],['other','Другой канал']] as const
export type CrmChannel=typeof crmChannels[number][0]
export type InboxAccount={id:string;channel:CrmChannel;label:string;state:'disconnected'|'connected'}
export type InboxMessage={attempts?:number;reason?:string;canRetry?:boolean;seq:number;id:string;direction:'in'|'out';body:string;kind:'text'|'image'|'video'|'audio'|'document'|'unsupported';origin:'provider'|'crm';status:'received'|'queued'|'sent'|'delivered'|'read'|'failed'|'uncertain';occurredAt:string;actorName:string;replyToId:string|null;attachment?:CrmMediaFile}
export type InboxConversation={id:string;accountId:string;channel:CrmChannel;accountLabel:string;accountState:InboxAccount['state'];name:string;leadId:string|null;leadName:string;ownerName:string;lastAt:string;preview:string;unread:number}
export type InboxList={ok:true;accounts:InboxAccount[];conversations:InboxConversation[];hasMore:boolean}
export type InboxDetail={ok:true;conversation:InboxConversation;messages:InboxMessage[];hasMore:boolean}
export const inboxStatusLabel=(s:InboxMessage['status'])=>({received:'',queued:'В очереди',sent:'Отправлено',delivered:'Доставлено',read:'Прочитано',failed:'Ошибка отправки',uncertain:'Статус требует проверки'}[s])
