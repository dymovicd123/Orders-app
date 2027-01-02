import {json} from '../core/http.ts'
import type {AuthUser} from '../core/types.ts'
const fail=(message:string,status=400)=>json({ok:false,message},{status})
const reply=(data:object)=>json({ok:true,...data},{headers:{'Cache-Control':'no-store'}})
const phone="replace(replace(replace(replace(replace(replace(trim(l.phone),'+',''),' ',''),'-',''),'(',''),')',''),'.','')"
const digits=`(CASE WHEN trim(l.phone) NOT GLOB '*[^0-9+ ().-]*' AND substr(trim(l.phone),2) NOT LIKE '%+%' AND length(${phone}) BETWEEN 7 AND 15 THEN ${phone} ELSE '' END)`
const target=`WITH target AS (
 SELECT t.id,CASE WHEN NOT EXISTS(SELECT 1 FROM customers other WHERE other.phone_normalized=t.phone_normalized
 AND other.id<>t.id AND COALESCE(other.is_active,1)=1) THEN t.phone_normalized END AS phone
 FROM customers t WHERE t.id=? AND COALESCE(t.is_active,1)=1)`
const links='crm_conversations t JOIN crm_customer_contacts m ON m.contact_id=t.contact_id WHERE t.lead_id=l.id'
const orders='crm_order_links o WHERE o.lead_id=l.id'
const compatible=`(${digits}='' OR COALESCE(${digits}=b.phone,0))
 AND NOT EXISTS(SELECT 1 FROM ${orders} AND o.customer_id<>b.id)
 AND NOT EXISTS(SELECT 1 FROM ${links} AND m.customer_id<>b.id)`
const contactFields=`c.id AS threadId,c.last_at AS lastAt,p.id AS contactId,p.name AS contactName,a.channel,a.label AS account`
const contactFrom='crm_conversations c JOIN crm_contacts p ON p.id=c.contact_id JOIN crm_channel_accounts a ON a.id=c.account_id'

export async function customerActivity(db:D1Database,user:AuthUser,request:Request,id:number,offset:number){
 const admin=user.role==='admin',url=new URL(request.url)
 if(!Number.isSafeInteger(id)||id<=0)return fail('Проверьте покупателя.')
 if(request.method==='PATCH'){
  if(!admin)return fail('Связывать контакты может администратор.',403)
  const b=await request.json() as Record<string,unknown>
  if(typeof b?.contactId!=='string'||!b.contactId||b.contactId.length>128)return fail('Выберите контакт.')
  const now=new Date().toISOString()
  if(b.action==='unlink'&&typeof b.linkId==='string'){
   const changed=await db.prepare('UPDATE crm_customer_contacts SET unlinked_by=?,unlinked_at=? WHERE contact_id=? AND customer_id=? AND link_id=? RETURNING contact_id')
    .bind(user.id,now,b.contactId,id,b.linkId).first()
   return changed?reply({}):fail('Связь изменилась. Обновите карточку.',409)
  }
  if(b.action!=='link')return fail('Выберите действие.')
  const changed=await db.prepare(`${target} INSERT INTO crm_customer_contacts(contact_id,customer_id,link_id,actor_id,created_at)
   SELECT p.id,b.id,?,?,? FROM crm_contacts p CROSS JOIN target b WHERE p.id=?
   AND EXISTS(SELECT 1 FROM crm_conversations WHERE contact_id=p.id)
   AND NOT EXISTS(SELECT 1 FROM crm_conversations c JOIN crm_leads l ON l.id=c.lead_id WHERE c.contact_id=p.id AND NOT (${compatible}))
   ON CONFLICT(contact_id) DO NOTHING RETURNING contact_id`).bind(id,crypto.randomUUID(),user.id,now,b.contactId).first()
  return changed?reply({}):fail('Проверьте номер и связанные заказы. Контакт уже привязан или данные не совпадают.',409)
 }
 if(request.method!=='GET')return fail('Действие недоступно.',405)
 if(url.searchParams.has('q')){
  if(!admin)return fail('Поиск доступен администратору.',403)
  const q=(url.searchParams.get('q')||'').trim().toLowerCase().slice(0,160)
  const {results}=await db.prepare(`SELECT ${contactFields} FROM ${contactFrom}
   WHERE NOT EXISTS(SELECT 1 FROM crm_customer_contacts x WHERE x.contact_id=p.id)
   AND c.id=(SELECT id FROM crm_conversations WHERE contact_id=p.id ORDER BY last_at DESC,id LIMIT 1)
   AND instr(p.search_text,?)>0 ORDER BY c.last_at DESC,c.id LIMIT 11 OFFSET ?`).bind(q,offset).all()
  return reply({items:results.slice(0,10),more:results.length>10})
 }
 // Apply ownership before returning any lead, contact or thread identifier.
 const visible=admin?'1=1':'l.owner_user_id=?'
 const {results}=await db.prepare(`${target}, matched AS (
 SELECT l.id,l.name,l.pipeline_id AS pipelineId,COALESCE(l.custom_stage,l.stage) AS stage,l.updated_at,l.archived,l.subject,
 COALESCE(NULLIF(u.display_name,''),u.login,'') AS owner FROM crm_leads l CROSS JOIN target b
 LEFT JOIN app_users u ON u.id=l.owner_user_id
 WHERE ${visible} AND ${compatible} AND ((${digits}<>'' AND ${digits}=b.phone)
 OR EXISTS(SELECT 1 FROM ${orders} AND o.customer_id=b.id) OR EXISTS(SELECT 1 FROM ${links} AND m.customer_id=b.id))
 ), activity AS (
 SELECT id AS leadId,name,pipelineId,stage,archived,subject,owner,updated_at AS at,NULL AS threadId,NULL AS contactId,
 NULL AS contactName,NULL AS channel,NULL AS account,NULL AS linkId FROM matched
 UNION ALL
 SELECT l.id,l.name,l.pipelineId,l.stage,l.archived,l.subject,l.owner,c.last_at,c.id,p.id,p.name,a.channel,a.label,${admin?'x.link_id':'NULL'}
 FROM ${contactFrom} LEFT JOIN matched l ON l.id=c.lead_id
 LEFT JOIN crm_customer_contacts x ON x.contact_id=p.id AND x.customer_id=?
 WHERE l.id IS NOT NULL ${admin?'OR x.link_id IS NOT NULL':''}
 ) SELECT * FROM activity ORDER BY at DESC,leadId,threadId LIMIT 21 OFFSET ?`)
 .bind(id,...(admin?[]:[user.id]),id,offset).all()
 return reply({items:results.slice(0,20),more:results.length>20})
}
