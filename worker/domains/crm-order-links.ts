import {canUseCrm,crmContactPhone} from '../../shared/crm.ts'
import type {AuthUser} from '../core/types.ts'
import {OrderInputValidationError} from './order-core.ts'

export type CrmOrderLinkPlan={leadId:string;actorId:number}
export async function validateCrmOrderLink(db:D1Database,leadId:unknown,actor:AuthUser|null|undefined,customerPhone:string,wholesale:boolean):Promise<CrmOrderLinkPlan>{
 if(wholesale||!actor||!canUseCrm(actor)||typeof leadId!=='string'||!(/^[a-f0-9-]{36}$/i.test(leadId)))throw new OrderInputValidationError('Недоступная сделка CRM.')
 const lead=await db.prepare('SELECT id,phone,owner_user_id FROM crm_leads WHERE id=?').bind(leadId).first<{id:string;phone:string;owner_user_id:number|null}>()
 if(!lead||(actor.role!=='admin'&&lead.owner_user_id!==actor.id))throw new OrderInputValidationError('Сделка CRM недоступна.')
 const phone=crmContactPhone(lead.phone)
 if(phone&&phone!==customerPhone)throw new OrderInputValidationError('Телефон заказа не совпадает с контактом сделки CRM. Уточните контакт в сделке.')
 // Existing linked orders may have a different current customer after ERP correction.
 // Do not silently link an order for another buyer to the same deal.
 const existing=await db.prepare(`SELECT c.phone_normalized AS phone FROM crm_order_links x JOIN customers c ON c.id=x.customer_id WHERE x.lead_id=?
 UNION SELECT c.phone_normalized FROM crm_conversations t JOIN crm_customer_contacts m ON t.contact_id=m.contact_id
 LEFT JOIN customers c ON c.id=m.customer_id WHERE t.lead_id=?`).bind(leadId,leadId).all<{phone:string}>()
 if((existing.results||[]).some(x=>x.phone!==customerPhone))throw new OrderInputValidationError('Сделка уже связана с другим клиентом.')
 return {leadId,actorId:actor.id}
}
export async function saveCrmOrderLink(db:D1Database,plan:CrmOrderLinkPlan,orderId:number,orderRef:string,customerId:number|null,createdAt:string,lease:{requestId:string;leaseToken:string|null}){
 if(!customerId)throw new Error('Не удалось определить клиента заказа CRM.')
 await db.prepare(`INSERT INTO crm_order_links(order_id,order_ref,lead_id,customer_id,actor_id,created_at)
 SELECT o.id,o.external_id,?,o.customer_id,?,? FROM orders o WHERE o.id=? AND o.external_id=? AND o.customer_id=? AND o.sales_channel='retail'
 AND EXISTS(SELECT 1 FROM critical_operations c WHERE c.request_id=? AND c.lease_token=? AND c.status='started' AND c.step='content_written' AND c.target_id=o.id)
 ON CONFLICT(order_id) DO NOTHING`).bind(plan.leadId,plan.actorId,createdAt,orderId,orderRef,customerId,lease.requestId,lease.leaseToken).run()
 const row=await db.prepare('SELECT order_ref,lead_id,customer_id,actor_id FROM crm_order_links WHERE order_id=?').bind(orderId).first<{order_ref:string;lead_id:string;customer_id:number;actor_id:number}>()
 if(!row||row.order_ref!==orderRef||row.lead_id!==plan.leadId||row.customer_id!==customerId||row.actor_id!==plan.actorId)throw new Error('Не удалось подтвердить связь заказа с CRM.')
}
