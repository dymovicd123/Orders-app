export const crmPermissions=[['create',1,'Создавать обращения'],['edit',2,'Редактировать обращения и этапы'],['notes',4,'Добавлять заметки'],['tasks',8,'Создавать и изменять задачи'],['send',16,'Отправлять сообщения и вложения']] as const
export const CRM_ALL_PERMISSIONS=31
export type CrmPermission=typeof crmPermissions[number][0]
export const hasCrmPermission=(mask:number,key:CrmPermission)=>Boolean(mask & (crmPermissions.find(p=>p[0]===key)?.[1]||0))
export const validCrmMask=(v:unknown):v is number=>typeof v==='number'&&Number.isInteger(v)&&v>=0&&v<=CRM_ALL_PERMISSIONS
export type CrmPermissionRow={id:number;name:string;mask:number;revision:number}
export type CrmPermissionList={ok:true;managers:CrmPermissionRow[]}
export type CrmNotificationKind='stalled'|'waiting'|'task'|'contact'|'assignment'|'distribution'|'message'|'delivery'
export type CrmNotification={key:string;kind:CrmNotificationKind;leadId:string|null;conversationId:string|null;title:string;detail:string;at:string;read:boolean;priority:number}
export type CrmNotificationList={ok:true;items:CrmNotification[];unread:number;hasMore:boolean}
export const crmNotificationLabels:Record<CrmNotificationKind,string>={stalled:'Срок этапа',waiting:'Время ответа',task:'Задача',contact:'Следующий контакт',assignment:'Назначение',distribution:'Распределение',message:'Непрочитанные сообщения',delivery:'Проблема доставки'}
