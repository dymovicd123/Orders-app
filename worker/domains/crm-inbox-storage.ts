import type {InboxMessage} from '../../shared/crm-inbox.ts'
type Direction='in'|'out'
type Delivery='sent'|'delivered'|'read'
export type NormalizedMessageEvent={accountId:string;eventId:string;threadId:string;contactId:string;contactName:string;messageId:string;direction:Direction;body:string;kind:InboxMessage['kind'];occurredAt:string}
const valid=(v:unknown,n=250)=>typeof v==='string'&&v.length>0&&v.length<=n
const timestamp=(v:string)=>{if(!valid(v,40)||!Number.isFinite(Date.parse(v)))throw Error('Invalid provider timestamp');return new Date(v).toISOString()}
const hash=async(v:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(v)))).map(b=>b.toString(16).padStart(2,'0')).join('')
const receiptGuard='EXISTS(SELECT 1 FROM crm_webhook_events WHERE account_id=? AND external_event_id=? AND receipt_token=?)'
async function accountExists(db:D1Database,account:string){if(!valid(account)||!await db.prepare("SELECT id FROM crm_channel_status WHERE id=? AND state='connected'").bind(account).first())throw Error('Unknown or disconnected channel account')}
const rankSql="CASE COALESCE((SELECT rank FROM crm_delivery_receipts d WHERE d.account_id=crm_messages.account_id AND d.external_message_id=crm_messages.external_message_id),1) WHEN 3 THEN 'read' WHEN 2 THEN 'delivered' ELSE 'sent' END"
// Internal normalized adapter boundary: callers must authenticate the provider before invoking. No public webhook yet.
export async function ingestCrmMessage(db:D1Database,e:NormalizedMessageEvent){
 await accountExists(db,e.accountId)
 if(![e.eventId,e.threadId,e.contactId,e.messageId].every(x=>valid(x))||!valid(e.contactName,160)||typeof e.body!=='string'||e.body.length>12000||!['in','out'].includes(e.direction)||!['text','image','video','audio','document','unsupported'].includes(e.kind))throw Error('Invalid normalized message')
 const occurred=timestamp(e.occurredAt),now=new Date().toISOString(),token=crypto.randomUUID(),contact=await hash(JSON.stringify([e.accountId,e.contactId])),thread=await hash(JSON.stringify([e.accountId,e.threadId])),id=await hash(JSON.stringify([e.accountId,e.messageId])),guard=[e.accountId,e.eventId,token]
 // Thread identity must not be silently changed by a replay or inconsistent provider data.
 const existing=await db.prepare('SELECT contact_id FROM crm_conversations WHERE id=?').bind(thread).first<{contact_id:string}>()
 if(existing&&existing.contact_id!==contact)throw Error('Thread identity mismatch')
 const duplicate=await db.prepare('SELECT conversation_id,direction FROM crm_messages WHERE account_id=? AND external_message_id=?').bind(e.accountId,e.messageId).first<{conversation_id:string;direction:Direction}>()
 if(duplicate&&(duplicate.conversation_id!==thread||duplicate.direction!==e.direction))throw Error('Message identity mismatch')
 const result=await db.batch([
  db.prepare('INSERT INTO crm_webhook_events(account_id,external_event_id,receipt_token,received_at) SELECT ?,?,?,? FROM crm_channel_status WHERE id=? AND state=\'connected\' ON CONFLICT DO NOTHING').bind(e.accountId,e.eventId,token,now,e.accountId),
  db.prepare('INSERT INTO crm_contacts(id,name,search_text,created_at) SELECT ?,?,?,? WHERE '+receiptGuard+' ON CONFLICT(id) DO NOTHING').bind(contact,e.contactName,e.contactName.toLowerCase(),now,...guard),
  db.prepare('INSERT INTO crm_contact_identities(account_id,external_contact_id,contact_id) SELECT ?,?,? WHERE '+receiptGuard+' ON CONFLICT DO NOTHING').bind(e.accountId,e.contactId,contact,...guard),
  db.prepare('INSERT INTO crm_conversations(id,account_id,external_thread_id,contact_id,last_at) SELECT ?,?,?,?,? WHERE '+receiptGuard+' ON CONFLICT(id) DO NOTHING').bind(thread,e.accountId,e.threadId,contact,occurred,...guard),
  db.prepare(`INSERT INTO crm_messages(id,conversation_id,account_id,external_message_id,direction,body,search_text,kind,origin,status,occurred_at,created_at)
 SELECT ?,?,?,?,?,?,?,?,'provider',?,?,? WHERE `+receiptGuard+' AND EXISTS(SELECT 1 FROM crm_conversations WHERE id=? AND contact_id=?) ON CONFLICT DO NOTHING').bind(id,thread,e.accountId,e.messageId,e.direction,e.body,e.body.toLowerCase(),e.kind,e.direction==='in'?'received':'sent',occurred,now,...guard,thread,contact),
  db.prepare("UPDATE crm_messages SET status="+rankSql+" WHERE account_id=? AND external_message_id=? AND direction='out' AND status IN ('sent','delivered','read') AND "+receiptGuard).bind(e.accountId,e.messageId,...guard),
  db.prepare('UPDATE crm_conversations SET last_at=MAX(last_at,?) WHERE id=? AND EXISTS(SELECT 1 FROM crm_messages WHERE conversation_id=? AND id=?) AND '+receiptGuard).bind(occurred,thread,thread,id,...guard)
 ])
 return{duplicate:result[0].meta.changes===0,conversationId:thread}
}
export async function ingestCrmDelivery(db:D1Database,e:{accountId:string;eventId:string;messageId:string;status:Delivery;occurredAt:string}){
 await accountExists(db,e.accountId)
 if(!valid(e.eventId)||!valid(e.messageId)||!['sent','delivered','read'].includes(e.status))throw Error('Invalid delivery receipt')
 const occurred=timestamp(e.occurredAt),now=new Date().toISOString(),token=crypto.randomUUID(),guard=[e.accountId,e.eventId,token],rank={sent:1,delivered:2,read:3}[e.status]
 await db.batch([
  db.prepare('INSERT INTO crm_webhook_events(account_id,external_event_id,receipt_token,received_at) SELECT ?,?,?,? FROM crm_channel_status WHERE id=? AND state=\'connected\' ON CONFLICT DO NOTHING').bind(e.accountId,e.eventId,token,now,e.accountId),
  db.prepare('INSERT INTO crm_delivery_receipts(account_id,external_message_id,rank,updated_at) SELECT ?,?,?,? WHERE '+receiptGuard+' ON CONFLICT(account_id,external_message_id) DO UPDATE SET rank=MAX(rank,excluded.rank),updated_at=MAX(updated_at,excluded.updated_at)').bind(e.accountId,e.messageId,rank,occurred,...guard),
  db.prepare("UPDATE crm_messages SET status="+rankSql+" WHERE account_id=? AND external_message_id=? AND direction='out' AND status IN ('sent','delivered','read') AND "+receiptGuard).bind(e.accountId,e.messageId,...guard)
 ])
}
