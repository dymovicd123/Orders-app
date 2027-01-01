import {deliveryReason} from '../../shared/crm-channels.ts'
import {readMessageAttachments} from './crm-media.ts'
import {json} from '../core/http.ts'
import type {AuthUser} from '../core/types.ts'
import {canUseCrm} from '../../shared/crm.ts'
import {crmChannels,type InboxAccount,type InboxConversation,type InboxMessage} from '../../shared/crm-inbox.ts'
const reply=(body:unknown,status=200)=>json(body,{status,headers:{'Cache-Control':'no-store'}})
const fail=(message:string,status=400)=>reply({ok:false,message},status)
const validId=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=128&&/^[a-zA-Z0-9_-]+$/.test(v)
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v)
const safeInt=(v:unknown,max=Number.MAX_SAFE_INTEGER)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=max
const from=` FROM crm_conversations c JOIN crm_channel_status a ON a.id=c.account_id
 JOIN crm_contacts p ON p.id=c.contact_id LEFT JOIN crm_leads l ON l.id=c.lead_id
 LEFT JOIN app_users u ON u.id=l.owner_user_id LEFT JOIN crm_conversation_reads r ON r.conversation_id=c.id AND r.user_id=? `
const scope=(u:AuthUser)=>u.role==='admin'?{where:'1=1',args:[] as number[]}:{where:'l.owner_user_id=?',args:[u.id]}
const guard=(u:AuthUser)=>u.role==='admin'?'1=1':'EXISTS(SELECT 1 FROM crm_leads l WHERE l.id=c.lead_id AND l.owner_user_id=?)'
const guardArgs=(u:AuthUser)=>u.role==='admin'?[]:[u.id]
const unread="(SELECT COUNT(*) FROM crm_messages m WHERE m.conversation_id=c.id AND m.direction='in' AND m.seq>COALESCE(r.last_read_seq,0))"
const projection=`c.id,c.account_id AS accountId,a.channel,a.label AS accountLabel,a.state AS accountState,
 p.name,c.lead_id AS leadId,COALESCE(l.name,'') AS leadName,COALESCE(NULLIF(u.display_name,''),u.login,'') AS ownerName,c.last_at AS lastAt,
 COALESCE((SELECT CASE WHEN m.body<>'' THEN m.body ELSE CASE m.kind WHEN 'image' THEN 'Фото' WHEN 'video' THEN 'Видео' WHEN 'audio' THEN 'Аудио' WHEN 'document' THEN 'Документ' ELSE 'Сообщение' END END FROM crm_messages m WHERE m.conversation_id=c.id AND m.merged_into_id IS NULL ORDER BY m.occurred_at DESC,m.seq DESC LIMIT 1),'') AS preview,`+unread+' AS unread'
const messageProjection=`o.attempts,o.last_error AS reason,m.actor_id AS actorId,m.seq,m.id,m.direction,m.body,m.kind,m.origin,m.status,m.occurred_at AS occurredAt,COALESCE(NULLIF(u.display_name,''),u.login,'') AS actorName,m.reply_to_id AS replyToId`
async function findConversation(db:D1Database,user:AuthUser,id:string){
 const s=scope(user)
 return db.prepare('SELECT '+projection+from+'WHERE c.id=? AND '+s.where).bind(user.id,id,...s.args).first<InboxConversation>()
}
export async function handleCrmInboxRoute(db:D1Database,request:Request,user:AuthUser|null):Promise<Response|null>{
 const url=new URL(request.url),path=url.pathname,method=request.method
 if(!path.startsWith('/api/crm/inbox'))return null
 if(!user)return fail('Войдите в систему.',401)
 if(!canUseCrm(user))return fail('Нет доступа к перепискам.',403)
 try{
  if(path==='/api/crm/inbox'&&method==='GET'){
   const p=url.searchParams,channel=p.get('channel')||'',leadId=p.get('leadId')||'',q=(p.get('q')||'').trim().toLowerCase().slice(0,120),offset=Number(p.get('offset')||0),s=scope(user),clauses=[s.where],args:(number|string)[]=[user.id,...s.args]
   if(!safeInt(offset,100000))return fail('Неверная страница.')
   if(channel){if(!crmChannels.some(c=>c[0]===channel))return fail('Неверный канал.');clauses.push('a.channel=?');args.push(channel)}
   const account=p.get('account')
   if(account){if(!validId(account))return fail('Неверный аккаунт.');clauses.push('a.id=?');args.push(account)}
   if(leadId){if(!uuid(leadId))return fail('Неверная сделка.');clauses.push('c.lead_id=?');args.push(leadId)}
   if(p.get('unassigned')==='1'){
    if(user.role!=='admin')return fail('Распределение доступно администратору.',403)
    clauses.push("(c.lead_id IS NULL OR (l.stage NOT IN ('won','lost') AND (l.owner_user_id IS NULL OR NOT EXISTS(SELECT 1 FROM app_users au JOIN managers m ON m.id=au.manager_id WHERE au.id=l.owner_user_id AND au.is_active=1 AND au.role='manager' AND m.is_active=1 AND m.role='Менеджер'))))")
   }
   if(p.get('unread')==='1')clauses.push(unread+'>0')
   if(q){clauses.push("(instr(p.search_text,?)>0 OR instr(COALESCE(l.search_text,''),?)>0 OR EXISTS(SELECT 1 FROM crm_messages m WHERE m.conversation_id=c.id AND m.merged_into_id IS NULL AND instr(m.search_text,?)>0))");args.push(q,q,q)}
   const rows=await db.prepare('SELECT '+projection+from+'WHERE '+clauses.join(' AND ')+' ORDER BY c.last_at DESC,c.id LIMIT 51 OFFSET ?').bind(...args,offset).all<InboxConversation>()
   const accounts=await db.prepare('SELECT id,channel,label,state FROM crm_channel_status WHERE mode<>\'archived\' ORDER BY channel,label,id LIMIT 100').all<InboxAccount>()
   return reply({ok:true,accounts:accounts.results||[],conversations:(rows.results||[]).slice(0,50),hasMore:(rows.results||[]).length>50})
  }
  const match=path.match(/^\/api\/crm\/inbox\/([^/]+)(\/(?:read|messages|lead|retry))?$/)
  if(!match||!validId(match[1]))return fail('Диалог не найден.',404)
  const id=match[1],conversation=await findConversation(db,user,id)
  if(!conversation)return fail('Диалог не найден.',404)
  if(!match[2]&&method==='GET'){
   const before=Number(url.searchParams.get('before')||Number.MAX_SAFE_INTEGER)
   if(!safeInt(before)||before===0)return fail('Неверная страница.')
   const rows=await db.prepare('SELECT '+messageProjection+' FROM crm_messages m JOIN crm_conversations c ON c.id=m.conversation_id LEFT JOIN app_users u ON u.id=m.actor_id LEFT JOIN crm_outbox o ON o.message_id=m.id WHERE c.id=? AND m.seq<? AND m.merged_into_id IS NULL AND '+guard(user)+' ORDER BY m.seq DESC LIMIT 51').bind(id,before,...guardArgs(user)).all<InboxMessage&{actorId:number}>()
   const current=await findConversation(db,user,id);if(!current)return fail('Диалог не найден.',404)
   const messages=(rows.results||[]).slice(0,50).reverse(),attachments=await readMessageAttachments(db,messages.map(m=>m.id))
   return reply({ok:true,conversation:current,messages:messages.map(({reason,actorId,...m})=>({
    ...m,attachment:attachments.get(m.id),
    reason:m.status==='failed'||m.status==='uncertain'?deliveryReason(m.status,reason):undefined,
    canRetry:m.status==='failed'&&current.accountState==='connected'&&(user.role==='admin'||actorId===user.id)
      &&(m.kind==='text'||attachments.get(m.id)?.state==='ready')
   })),hasMore:(rows.results||[]).length>50})
  }
  if(match[2]==='/read'&&method==='POST'){
   const input=await request.json() as {throughSeq?:unknown};if(!safeInt(input?.throughSeq))return fail('Неверный указатель сообщения.')
   await db.prepare(`INSERT INTO crm_conversation_reads(conversation_id,user_id,last_read_seq)
 SELECT c.id,?,COALESCE((SELECT MAX(seq) FROM crm_messages WHERE conversation_id=c.id AND seq<=?),0) FROM crm_conversations c WHERE c.id=? AND `+guard(user)+' ON CONFLICT(conversation_id,user_id) DO UPDATE SET last_read_seq=MAX(last_read_seq,excluded.last_read_seq)').bind(user.id,input.throughSeq,id,...guardArgs(user)).run()
   return reply({ok:true})
  }
  if(match[2]==='/lead'&&method==='POST'){
   if(user.role!=='admin')return fail('Назначение сделки доступно администратору.',403)
   const input=await request.json() as {leadId?:unknown};if(!uuid(input?.leadId))return fail('Выберите сделку.')
   const result=await db.prepare('UPDATE crm_conversations SET lead_id=? WHERE id=? AND (lead_id IS NULL OR lead_id=?) AND EXISTS(SELECT 1 FROM crm_leads WHERE id=?)').bind(input.leadId,id,input.leadId,input.leadId).run()
   if(!result.meta.changes)return fail('Диалог уже связан с другой сделкой или сделка недоступна.',409)
   return reply({ok:true,conversation:await findConversation(db,user,id)})
  }
  if(match[2]==='/retry'&&method==='POST'){
   const b=await request.json() as {id?:unknown;attempts?:unknown}
   if(!uuid(b?.id)||!safeInt(b?.attempts)||!b.attempts)return fail('Проверьте сообщение.')
   const result=await db.prepare(`INSERT INTO crm_retry_events(message_id,attempts,actor_id,created_at)
    SELECT m.id,o.attempts,?,? FROM crm_messages m JOIN crm_conversations c ON c.id=m.conversation_id
    JOIN crm_outbox o ON o.message_id=m.id JOIN crm_channel_status a ON a.id=m.account_id
    WHERE c.id=? AND m.id=? AND a.state='connected' AND o.state='failed' AND o.attempts=?
     AND m.status='failed' AND m.direction='out' AND m.origin='crm' AND m.merged_into_id IS NULL
     AND m.external_message_id IS NULL AND (?=1 OR (m.actor_id=? AND
      (COALESCE((SELECT mask FROM crm_manager_permissions WHERE user_id=m.actor_id),31) & 16)<>0))
     AND (m.kind='text' OR EXISTS(SELECT 1 FROM crm_media_links k JOIN crm_media_files f ON f.id=k.file_id
      WHERE k.message_id=m.id AND f.conversation_id=c.id AND f.state='ready'))
     AND ${guard(user)} ON CONFLICT DO NOTHING RETURNING message_id`)
    .bind(user.id,new Date().toISOString(),id,b.id,b.attempts,user.role==='admin'?1:0,user.id,...guardArgs(user)).first()
   return result?reply({ok:true,messageId:b.id},202):fail('Повтор недоступен. Обновите переписку и проверьте канал.',409)
  }
  if(match[2]==='/messages'&&method==='POST'){
   const input=await request.json() as {id?:unknown;body?:unknown;replyToId?:unknown;attachmentId?:unknown}
   if(!uuid(input?.id)||typeof input?.body!=='string'||(!input.body.trim()&&!input.attachmentId)||input.body.length>3000||(input.replyToId!=null&&!validId(input.replyToId))||(input.attachmentId!=null&&!uuid(input.attachmentId)))return fail('Проверьте сообщение.')
   const body=input.body.trim(),replyToId=input.replyToId??null,fileId=input.attachmentId??null,now=new Date().toISOString()
   if(conversation.accountState!=='connected')return fail('Канал не подключён. Сообщение не отправлено.',409)
   await db.batch([
    db.prepare(`INSERT INTO crm_messages(id,conversation_id,account_id,direction,body,search_text,kind,origin,status,actor_id,occurred_at,created_at,reply_to_id)
 SELECT ?,c.id,c.account_id,'out',?,?,COALESCE((SELECT kind FROM crm_media_files WHERE id=?),'text'),'crm','queued',?,?,?,? FROM crm_conversations c JOIN crm_channel_status a ON a.id=c.account_id
 WHERE c.id=? AND a.state='connected' AND (? IS NULL OR EXISTS(SELECT 1 FROM crm_messages m LEFT JOIN crm_messages canonical ON canonical.id=m.merged_into_id WHERE m.id=? AND m.conversation_id=c.id AND COALESCE(m.external_message_id,canonical.external_message_id) IS NOT NULL)) AND (? IS NULL OR EXISTS(SELECT 1 FROM crm_media_files f WHERE f.id=? AND f.conversation_id=c.id AND f.state='ready')) AND `+guard(user)+' ON CONFLICT(id) DO NOTHING').bind(input.id,body,body.toLowerCase(),fileId,user.id,now,now,replyToId,id,replyToId,replyToId,fileId,fileId,...guardArgs(user)),
    db.prepare(`INSERT INTO crm_media_links(message_id,file_id) SELECT m.id,f.id FROM crm_messages m JOIN crm_conversations c ON c.id=m.conversation_id JOIN crm_media_files f ON f.id=? AND f.conversation_id=c.id AND f.state='ready'
 WHERE m.id=? AND c.id=? AND m.actor_id=? AND m.origin='crm' AND m.direction='out' AND m.body=? AND m.reply_to_id IS ? AND m.kind=f.kind AND NOT EXISTS(SELECT 1 FROM crm_outbox o WHERE o.message_id=m.id) AND `+guard(user)+' ON CONFLICT(message_id) DO NOTHING').bind(fileId,input.id,id,user.id,body,replyToId,...guardArgs(user)),
    db.prepare(`INSERT INTO crm_outbox(message_id,state,retry_at) SELECT m.id,'pending',? FROM crm_messages m JOIN crm_conversations c ON c.id=m.conversation_id LEFT JOIN crm_media_links k ON k.message_id=m.id
 WHERE m.id=? AND c.id=? AND m.actor_id=? AND m.origin='crm' AND m.direction='out' AND m.body=? AND m.reply_to_id IS ? AND k.file_id IS ? AND `+guard(user)+' ON CONFLICT(message_id) DO NOTHING').bind(now,input.id,id,user.id,body,replyToId,fileId,...guardArgs(user)),
    db.prepare('UPDATE crm_conversations AS c SET last_at=MAX(last_at,COALESCE((SELECT occurred_at FROM crm_messages WHERE id=? AND conversation_id=c.id),last_at)) WHERE c.id=? AND '+guard(user)).bind(input.id,id,...guardArgs(user))
   ])
   const saved=await db.prepare('SELECT m.id FROM crm_messages m JOIN crm_outbox o ON o.message_id=m.id JOIN crm_conversations c ON c.id=m.conversation_id LEFT JOIN crm_media_links k ON k.message_id=m.id WHERE m.id=? AND c.id=? AND m.actor_id=? AND m.body=? AND m.reply_to_id IS ? AND k.file_id IS ? AND '+guard(user)).bind(input.id,id,user.id,body,replyToId,fileId,...guardArgs(user)).first()
   return saved?reply({ok:true,messageId:input.id},202):fail('Сообщение не поставлено в очередь.',409)
  }
  return fail('Действие не поддерживается.',405)
 }catch(e){if(e instanceof SyntaxError)return fail('Неверные данные запроса.');console.error('CRM inbox request failed');return fail('Не удалось загрузить переписки.',503)}
}
