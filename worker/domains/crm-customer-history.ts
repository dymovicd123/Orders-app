import {json} from '../core/http.ts'
import {crmContactPhone,type CrmLead,type CrmLinkedOrder} from '../../shared/crm.ts'
import {getClientDetails} from './clients.ts'

export async function readCrmLeadCustomer(db:D1Database,lead:CrmLead){
 const phone=crmContactPhone(lead.phone)
 const links=await db.prepare(`SELECT x.order_id AS id,x.order_ref AS externalId,x.created_at AS createdAt,x.customer_id AS customerId,
 CASE WHEN o.id IS NOT NULL THEN o.order_status WHEN s.original_order_id IS NOT NULL THEN 'archived' ELSE 'unavailable' END AS status,
 COALESCE(o.order_date,s.order_date,'') AS orderDate,COALESCE(o.shipping_status,s.shipping_status,'') AS shippingStatus,
 COALESCE(o.total_amount,s.total_amount,0) AS totalAmount,COALESCE(o.received_amount,s.received_amount,0) AS receivedAmount,
 COALESCE(o.debt_amount,s.debt_amount,0) AS debtAmount,COALESCE(o.return_amount,s.return_amount,0) AS returnAmount,
 CASE WHEN (o.id IS NOT NULL AND COALESCE(o.customer_id,0)<>x.customer_id) OR (s.original_order_id IS NOT NULL AND COALESCE(s.customer_id,0)<>x.customer_id) THEN 1 ELSE 0 END AS customerChanged
 FROM crm_order_links x LEFT JOIN orders o ON o.id=x.order_id AND o.external_id=x.order_ref AND o.sales_channel='retail'
 LEFT JOIN retained_order_summaries s ON s.original_order_id=x.order_id AND s.external_id=x.order_ref AND s.sales_channel='retail' AND o.id IS NULL
 WHERE x.lead_id=? ORDER BY x.created_at DESC,x.order_id DESC LIMIT 51`).bind(lead.id).all<CrmLinkedOrder&{customerId:number}>()
 const rows=links.results||[]
 const identities=await db.prepare(`SELECT customer_id AS customerId FROM crm_order_links WHERE lead_id=?
 UNION SELECT m.customer_id FROM crm_customer_contacts m JOIN crm_conversations c ON c.contact_id=m.contact_id WHERE c.lead_id=? LIMIT 2`).bind(lead.id,lead.id).all<{customerId:number}>()
 const ids=(identities.results||[]).map(x=>x.customerId)
 let customerId:number|null=null,ambiguous=false
 if(phone){
  const match=await db.prepare('SELECT id FROM customers WHERE phone_normalized=? AND COALESCE(is_active,1)=1 LIMIT 2').bind(phone).all<{id:number}>()
  const candidates=match.results||[]
  if(candidates.length===1)customerId=candidates[0].id
  else if(candidates.length>1)ambiguous=true
  if(ids.length&&(ids.length!==1||ids[0]!==customerId)){customerId=null;ambiguous=true}
 }else if(ids.length===1)customerId=ids[0]
 else if(ids.length>1)ambiguous=true
 let customer=null
 if(customerId&&!ambiguous){
  const res=await getClientDetails(db,customerId,new URL('https://internal.invalid/?salesChannel=retail&limit=20'))
  if(res.ok)customer=await res.json()
  else if(res.status!==404)return res
 }
 return json({ok:true,customer,ambiguous,linkedOrders:rows.slice(0,50).map(({customerId:_,...row})=>row.customerChanged?{...row,totalAmount:0,receivedAmount:0,debtAmount:0,returnAmount:0}:row),hasMore:rows.length>50})
}
