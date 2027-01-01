// Internal transport contract. No scheduled dispatcher or network calls until a real adapter is configured.
export type OutboxJob={id:string;hasAttachment:number;accountId:string;threadId:string;body:string;replyExternalId:string|null;attempts:number;leaseToken:string;attachmentKey:string|null;attachmentMime:string|null;attachmentBytes:number|null;attachmentName:string|null}
export type Outcome={kind:'accepted';externalMessageId:string}|{kind:'retry';reason:string}|{kind:'failed'|'uncertain';reason:string}
const leaseGuard="EXISTS(SELECT 1 FROM crm_outbox o WHERE o.message_id=crm_messages.id AND o.state='sending' AND o.lease_token=?)"
export async function expireCrmLeases(db:D1Database,accountId?:string){
 const now=new Date().toISOString()
 const filter=accountId?' AND message_id IN (SELECT id FROM crm_messages WHERE account_id=?)':''
 const values=accountId?[now,accountId]:[now]
 // A timed-out submission may have been accepted. Never automatically resend it.
 await db.batch([
  db.prepare("UPDATE crm_messages SET status='uncertain' WHERE id IN (SELECT message_id FROM crm_outbox WHERE state='sending' AND lease_until<=?"+filter+")").bind(...values),
  db.prepare("UPDATE crm_outbox SET state='uncertain',lease_token=NULL,lease_until=NULL,last_error='timeout' WHERE state='sending' AND lease_until<=?"+filter).bind(...values)
 ])
}
export async function claimCrmOutbox(db:D1Database,accountId:string):Promise<OutboxJob|null>{
 const now=new Date().toISOString(),leaseToken=crypto.randomUUID(),until=new Date(Date.now()+60000).toISOString()
 await expireCrmLeases(db,accountId)
 const row=await db.prepare(`SELECT o.message_id AS id FROM crm_outbox o JOIN crm_messages m ON m.id=o.message_id JOIN crm_channel_status a ON a.id=m.account_id WHERE m.account_id=? AND a.state='connected' AND o.state='pending' AND o.retry_at<=? AND NOT EXISTS(
  SELECT 1 FROM crm_messages x JOIN crm_outbox y ON y.message_id=x.id WHERE x.conversation_id=m.conversation_id
  AND y.state IN ('pending','sending') AND x.seq<m.seq) ORDER BY o.retry_at,m.seq LIMIT 1`).bind(accountId,now).first<{id:string}>()
 if(!row)return null
 const updated=await db.prepare("UPDATE crm_outbox SET state='sending',attempts=attempts+1,lease_token=?,lease_until=? WHERE message_id=? AND state='pending' AND retry_at<=? AND EXISTS(SELECT 1 FROM crm_messages m JOIN crm_channel_status a ON a.id=m.account_id WHERE m.id=crm_outbox.message_id AND a.id=? AND a.state='connected')").bind(leaseToken,until,row.id,now,accountId).run()
 if(!updated.meta.changes)return null
 return db.prepare(`SELECT m.id,(m.kind<>'text') AS hasAttachment,m.account_id AS accountId,c.external_thread_id AS threadId,m.body,COALESCE(canonical.external_message_id,reply.external_message_id) AS replyExternalId,o.attempts,o.lease_token AS leaseToken,f.object_key AS attachmentKey,f.mime AS attachmentMime,f.bytes AS attachmentBytes,f.name AS attachmentName FROM crm_outbox o JOIN crm_messages m ON m.id=o.message_id JOIN crm_conversations c ON c.id=m.conversation_id LEFT JOIN crm_messages reply ON reply.id=m.reply_to_id LEFT JOIN crm_messages canonical ON canonical.id=reply.merged_into_id LEFT JOIN crm_media_links k ON k.message_id=m.id LEFT JOIN crm_media_files f ON f.id=k.file_id AND f.state='ready' WHERE o.message_id=? AND o.lease_token=? AND o.state='sending'`).bind(row.id,leaseToken).first<OutboxJob>()
}
export async function settleCrmOutbox(db:D1Database,job:OutboxJob,outcome:Outcome){
 const now=new Date().toISOString(),token=job.leaseToken
 if(outcome.kind==='accepted'){
  const external=outcome.externalMessageId
  if(typeof external!=='string'||!external||external.length>250)throw Error('Invalid provider acknowledgement')
  const original=await db.prepare("SELECT conversation_id,actor_id FROM crm_messages WHERE id=? AND account_id=? AND "+leaseGuard).bind(job.id,job.accountId,token).first<{conversation_id:string;actor_id:number}>()
  if(!original)return false
  // The provider echo may have arrived before the send response. Reuse its canonical row if present.
  const compatible="EXISTS(SELECT 1 FROM crm_messages echo WHERE echo.account_id=crm_messages.account_id AND echo.external_message_id=? AND echo.conversation_id=crm_messages.conversation_id AND echo.direction='out' AND echo.origin='provider')"
  const rank="CASE COALESCE((SELECT rank FROM crm_delivery_receipts r WHERE r.account_id=crm_messages.account_id AND r.external_message_id=?),1) WHEN 3 THEN 'read' WHEN 2 THEN 'delivered' ELSE 'sent' END"
  const statements=[
   db.prepare("UPDATE crm_messages SET external_message_id=?,status="+rank+" WHERE id=? AND account_id=? AND external_message_id IS NULL AND NOT EXISTS(SELECT 1 FROM crm_messages x WHERE x.account_id=crm_messages.account_id AND x.external_message_id=?) AND "+leaseGuard).bind(external,external,job.id,job.accountId,external,token),
   db.prepare("UPDATE crm_messages SET merged_into_id=(SELECT echo.id FROM crm_messages echo WHERE echo.account_id=crm_messages.account_id AND echo.external_message_id=?),status='sent' WHERE id=? AND account_id=? AND external_message_id IS NULL AND "+compatible+" AND "+leaseGuard).bind(external,job.id,job.accountId,external,token),
   db.prepare("UPDATE crm_messages SET origin='crm',actor_id=?,status=CASE WHEN status='read' THEN 'read' WHEN status='delivered' AND ("+rank+")<>'read' THEN 'delivered' ELSE "+rank+" END WHERE account_id=? AND external_message_id=? AND EXISTS(SELECT 1 FROM crm_messages local JOIN crm_outbox o ON o.message_id=local.id WHERE local.id=? AND local.merged_into_id=crm_messages.id AND o.state='sending' AND o.lease_token=?)").bind(original.actor_id,external,external,job.accountId,external,job.id,token),
   db.prepare("UPDATE crm_outbox SET state=CASE WHEN EXISTS(SELECT 1 FROM crm_messages m WHERE m.id=crm_outbox.message_id AND (m.external_message_id=? OR m.merged_into_id IS NOT NULL)) THEN 'sent' ELSE 'uncertain' END,lease_token=NULL,lease_until=NULL,last_error='' WHERE message_id=? AND state='sending' AND lease_token=?").bind(external,job.id,token),
   db.prepare("UPDATE crm_messages SET status='uncertain' WHERE id=? AND EXISTS(SELECT 1 FROM crm_outbox o WHERE o.message_id=crm_messages.id AND o.state='uncertain')").bind(job.id)
  ]
  const result=await db.batch(statements);return result[3].meta.changes===1
 }
 // Only a provider-proven non-acceptance may be retried. Timeouts/ambiguous results are uncertain.
 const retry=outcome.kind==='retry'&&job.attempts<5,state=retry?'pending':outcome.kind==='uncertain'?'uncertain':'failed',status=retry?'queued':state,reason=String(outcome.reason||'').slice(0,250),retryAt=retry?new Date(Date.now()+Math.min(300000,5000*2**job.attempts)).toISOString():now
 const result=await db.batch([
  db.prepare("UPDATE crm_messages SET status=? WHERE id=? AND "+leaseGuard).bind(status,job.id,token),
  db.prepare("UPDATE crm_outbox SET state=?,retry_at=?,last_error=?,lease_token=NULL,lease_until=NULL WHERE message_id=? AND state='sending' AND lease_token=?").bind(state,retryAt,reason,job.id,token)
 ])
 return result[1].meta.changes===1
}
