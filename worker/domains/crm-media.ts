import {json} from '../core/http.ts'
import type {AuthUser} from '../core/types.ts'
import {canUseCrm} from '../../shared/crm.ts'
import {CRM_D1_LIMIT_BYTES,CRM_MAX_FILE_BYTES,crmMediaKind,type CrmMediaFile,type CrmMediaAdminFile} from '../../shared/crm-media.ts'
const fail=(message:string,status=400)=>json({ok:false,message},{status,headers:{'Cache-Control':'no-store'}})
const ok=(body:object)=>json({ok:true,...body},{headers:{'Cache-Control':'no-store'}})
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v)
const scope=(user:AuthUser)=>user.role==='admin'?'1=1':'EXISTS(SELECT 1 FROM crm_leads l WHERE l.id=c.lead_id AND l.owner_user_id=?)'
const args=(user:AuthUser)=>user.role==='admin'?[]:[user.id]
const projection='f.id,f.name,f.mime,f.kind,f.bytes,f.state,f.created_at AS createdAt'
type InternalFile=CrmMediaFile&{conversationId:string;key:string;sha256:string}
async function getFile(db:D1Database,user:AuthUser,id:string){return db.prepare('SELECT '+projection+',f.conversation_id AS conversationId,f.object_key AS key,f.sha256 FROM crm_media_files f JOIN crm_conversations c ON c.id=f.conversation_id WHERE f.id=? AND '+scope(user)).bind(id,...args(user)).first<InternalFile>()}
const protectedSql="EXISTS(SELECT 1 FROM crm_media_links k JOIN crm_outbox o ON o.message_id=k.message_id WHERE k.file_id=f.id AND o.state IN ('pending','sending','uncertain'))"
const policy=async(db:D1Database)=>{const p=await db.prepare('SELECT budget_bytes AS budgetBytes,hard_limit AS hardLimit,retention_days AS retentionDays FROM crm_media_policy WHERE id=1').first<{budgetBytes:number;hardLimit:number;retentionDays:number}>();if(!p)throw Error('Missing media policy');return p}
function publicFile(f:InternalFile):CrmMediaFile{const {id,name,mime,kind,bytes,state,createdAt}=f;return{id,name,mime,kind,bytes,state,createdAt}}
export async function readMessageAttachments(db:D1Database,messageIds:string[]):Promise<Map<string,CrmMediaFile>>{
 const result=new Map<string,CrmMediaFile>();if(!messageIds.length)return result
 const placeholders=messageIds.map(()=>'?').join(',')
 const rows=await db.prepare(`SELECT COALESCE(m.merged_into_id,m.id) AS messageId,`+projection+` FROM crm_media_links k JOIN crm_messages m ON m.id=k.message_id JOIN crm_media_files f ON f.id=k.file_id WHERE COALESCE(m.merged_into_id,m.id) IN (${placeholders}) AND f.conversation_id=m.conversation_id`).bind(...messageIds).all<CrmMediaFile&{messageId:string}>()
 for(const {messageId,...f} of rows.results||[])result.set(messageId,f)
 return result
}
// Store incoming media via authenticated provider adapter later; no public provider upload endpoint.
export async function handleCrmMediaRoute(db:D1Database,bucket:R2Bucket|undefined,request:Request,user:AuthUser|null):Promise<Response|null>{
 const url=new URL(request.url),path=url.pathname,method=request.method
 if(!path.startsWith('/api/crm/media'))return null
 if(!user)return fail('Войдите в систему.',401)
 if(!canUseCrm(user))return fail('Нет доступа.',403)
 try{
 if(path==='/api/crm/media/stats'&&method==='GET'){
  if(user.role!=='admin')return fail('Только для администратора.',403)
  const p=await policy(db),data=await db.prepare("SELECT kind,SUM(CASE WHEN state='ready' THEN bytes ELSE 0 END) AS bytes,SUM(CASE WHEN state='ready' THEN 1 ELSE 0 END) AS count,SUM(CASE WHEN state IN ('uploading','deleting','failed') THEN bytes ELSE 0 END) AS reserved FROM crm_media_files WHERE state<>'deleted' GROUP BY kind").all<{kind:string;bytes:number;count:number;reserved:number}>()
  const rows=data.results||[],size=Number(data.meta?.size_after)
  return ok({enabled:!!bucket,d1Bytes:Number.isFinite(size)&&size>0?size:null,d1Limit:CRM_D1_LIMIT_BYTES,usedBytes:rows.reduce((n,r)=>n+r.bytes,0),reservedBytes:rows.reduce((n,r)=>n+r.reserved,0),budgetBytes:p.budgetBytes,hardLimit:!!p.hardLimit,retentionDays:p.retentionDays,byKind:rows.map(({kind,bytes,count})=>({kind,bytes,count}))})
 }
 if(path==='/api/crm/media/policy'&&method==='PATCH'){
  if(user.role!=='admin')return fail('Только для администратора.',403)
  const p=await request.json() as {budgetBytes?:number;hardLimit?:boolean;retentionDays?:number}
  if(!Number.isSafeInteger(p.budgetBytes)||Number(p.budgetBytes)<1000000||Number(p.budgetBytes)>1000000000000||typeof p.hardLimit!=='boolean'||!Number.isInteger(p.retentionDays)||Number(p.retentionDays)<0||Number(p.retentionDays)>3650)return fail('Проверьте настройки хранения.')
  await db.prepare('UPDATE crm_media_policy SET budget_bytes=?,hard_limit=?,retention_days=? WHERE id=1').bind(Number(p.budgetBytes),p.hardLimit?1:0,Number(p.retentionDays)).run()
  return ok({})
 }
 if(path==='/api/crm/media/files'&&method==='GET'){
  if(user.role!=='admin')return fail('Только для администратора.',403)
  const p=url.searchParams,q=(p.get('q')||'').trim().toLowerCase().slice(0,120),kind=p.get('kind')||'',sort=p.get('sort')==='date'?'f.created_at DESC,f.id':'f.bytes DESC,f.id',offset=Number(p.get('offset')||0),before=p.get('before')||'',after=p.get('after')||''
  if(!Number.isSafeInteger(offset)||offset<0||offset>100000||kind&&!['image','video','audio','document'].includes(kind)||[before,after].some(d=>d&&!/^\d{4}-\d{2}-\d{2}$/.test(d)))return fail('Проверьте фильтры.')
  const clauses=["f.state<>'deleted'"],params:(string|number)[]=[]
  if(kind){clauses.push('f.kind=?');params.push(kind)}
  if(q){clauses.push('(instr(p.search_text,?)>0 OR instr(COALESCE(l.search_text,\'\'),?)>0 OR instr(lower(f.name),?)>0)');params.push(q,q,q)}
  if(before){clauses.push('substr(f.created_at,1,10)<=?');params.push(before)}
  if(after){clauses.push('substr(f.created_at,1,10)>=?');params.push(after)}
  const rows=await db.prepare('SELECT '+projection+',f.conversation_id AS conversationId,p.name AS contactName,(SELECT COUNT(*) FROM crm_media_links k WHERE k.file_id=f.id) AS "references",CASE WHEN '+protectedSql+" OR f.state='uploading' THEN 1 ELSE 0 END AS protected FROM crm_media_files f JOIN crm_conversations c ON c.id=f.conversation_id JOIN crm_contacts p ON p.id=c.contact_id LEFT JOIN crm_leads l ON l.id=c.lead_id WHERE "+clauses.join(' AND ')+' ORDER BY '+sort+' LIMIT 51 OFFSET ?').bind(...params,offset).all<CrmMediaAdminFile>()
  return ok({files:(rows.results||[]).slice(0,50),hasMore:(rows.results||[]).length>50})
 }
 if(path==='/api/crm/media/capability'&&method==='GET')return ok({enabled:!!bucket,maxBytes:CRM_MAX_FILE_BYTES})
 if(path==='/api/crm/media/upload'&&method==='PUT'){
  if(!bucket)return fail('Хранилище не подключено.',503)
  const id=url.searchParams.get('id'),thread=url.searchParams.get('conversationId')||'',sha=(request.headers.get('X-File-SHA256')||'').toLowerCase(),mime=(request.headers.get('Content-Type')||'').toLowerCase().split(';')[0],kind=crmMediaKind(mime),bytes=Number(request.headers.get('Content-Length')),name=(url.searchParams.get('name')||'Файл').replace(/[\x00-\x1f\x7f/\\]/g,'_').slice(0,180)
  if(!uuid(id)||!thread||thread.length>128||!kind||!request.body||!Number.isSafeInteger(bytes)||bytes<=0||bytes>CRM_MAX_FILE_BYTES||!/^[a-f0-9]{64}$/.test(sha))return fail('Неподдерживаемый тип или размер файла.')
  const allowed=await db.prepare('SELECT c.id FROM crm_conversations c JOIN crm_channel_accounts a ON a.id=c.account_id WHERE c.id=? AND a.state=\'connected\' AND '+scope(user)).bind(thread,...args(user)).first()
  if(!allowed)return fail('Диалог недоступен.',404)
  const existing=await db.prepare('SELECT '+projection+',f.conversation_id AS conversationId,f.object_key AS key,f.sha256 FROM crm_media_files f JOIN crm_conversations c ON c.id=f.conversation_id WHERE c.id=? AND f.sha256=? AND f.mime=? AND f.bytes=? AND f.state IN (\'uploading\',\'ready\',\'deleting\') AND '+scope(user)).bind(thread,sha,mime,bytes,...args(user)).first<InternalFile>()
  if(existing?.state==='ready')return ok({file:publicFile(existing),reused:true})
  if(existing?.state==='uploading'){
   // Recover a successful object write followed by a lost D1 acknowledgement, never start a second writer.
   const object=await bucket.head(existing.key)
   if(object&&object.size===bytes&&object.checksums.sha256&&Array.from(new Uint8Array(object.checksums.sha256)).map(b=>b.toString(16).padStart(2,'0')).join('')===sha){
    await db.prepare("UPDATE crm_media_files SET state='ready' WHERE id=? AND state='uploading'").bind(existing.id).run()
    const found=await getFile(db,user,existing.id);if(found?.state==='ready')return ok({file:publicFile(found),reused:true})
   }
   return fail('Файл ещё загружается. Повторите запрос позднее.',409)
  }
  if(existing)return fail('Файл удаляется. Повторите позже.',409)
  const key='crm/'+id,now=new Date().toISOString()
  const inserted=await db.prepare(`INSERT INTO crm_media_files(id,conversation_id,actor_id,name,mime,kind,bytes,sha256,object_key,state,created_at)
 SELECT ?,c.id,?,?,?,?,?,?,?,'uploading',? FROM crm_conversations c JOIN crm_channel_accounts a ON a.id=c.account_id JOIN crm_media_policy p ON p.id=1
 WHERE c.id=? AND a.state='connected' AND `+scope(user)+" AND (p.hard_limit=0 OR (SELECT COALESCE(SUM(bytes),0) FROM crm_media_files WHERE state<>'deleted')+?<=p.budget_bytes) ON CONFLICT DO NOTHING").bind(id,user.id,name,mime,kind,bytes,sha,key,now,thread,...args(user),bytes).run()
  if(!inserted.meta.changes)return fail('Достигнут лимит хранения или файл уже загружается.',409)
  try{
   // R2 validates the checksum and consumes the known-length request stream, not an in-memory video buffer.
   const object=await bucket.put(key,request.body,{sha256:sha,onlyIf:{etagDoesNotMatch:'*'},httpMetadata:{contentType:mime}})
   if(!object||object.size!==bytes)throw Error('Invalid stored object')
  }catch{
   // Keep reserved bytes until an administrator confirms deletion; never free quota on an ambiguous object write.
   await db.prepare("UPDATE crm_media_files SET state='failed' WHERE id=? AND state='uploading'").bind(id).run()
   return fail('Не удалось загрузить файл. Попробуйте снова.',503)
  }
  await db.prepare("UPDATE crm_media_files SET state='ready' WHERE id=? AND state='uploading'").bind(id).run()
  const saved=await getFile(db,user,id);return saved?.state==='ready'?ok({file:publicFile(saved),reused:false}):fail('Не удалось подтвердить загрузку.',409)
 }
 const match=path.match(/^\/api\/crm\/media\/files\/([^/]+)$/)
 if(!match||!uuid(match[1]))return fail('Файл не найден.',404)
 const file=await getFile(db,user,match[1]);if(!file)return fail('Файл не найден.',404)
 if(method==='GET'){
  if(file.state!=='ready')return fail('Вложение недоступно.',410)
  if(!bucket)return fail('Хранилище не подключено.',503)
  const raw=request.headers.get('Range'),rangeMatch=raw?.match(/^bytes=(\d*)-(\d*)$/)
  let range:R2Range|undefined,start=0,end=file.bytes-1
  if(raw){
   if(!rangeMatch||(!rangeMatch[1]&&!rangeMatch[2]))return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+file.bytes}})
   if(!rangeMatch[1]){const suffix=Number(rangeMatch[2]);start=Math.max(0,file.bytes-suffix)}else{start=Number(rangeMatch[1]);end=rangeMatch[2]?Math.min(end,Number(rangeMatch[2])):end}
   if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||start>end||start>=file.bytes)return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+file.bytes}})
   range={offset:start,length:end-start+1}
  }
  const object=await bucket.get(file.key,range?{range}:undefined)
  if(!object||!('body' in object))return fail('Файл не найден.',404)
  const disposition=file.kind==='document'||url.searchParams.get('download')==='1'?'attachment':'inline'
  return new Response(object.body,{status:range?206:200,headers:{'Content-Type':file.mime,'Content-Length':String(end-start+1),'Content-Disposition':disposition+"; filename*=UTF-8''"+encodeURIComponent(file.name),'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox",'Accept-Ranges':'bytes',...(range?{'Content-Range':'bytes '+start+'-'+end+'/'+file.bytes}:{})}})
 }
 if(method==='DELETE'){
  if(user.role!=='admin')return fail('Только для администратора.',403)
  if(file.state==='deleted')return ok({freedBytes:0})
  if(!bucket)return fail('Хранилище не подключено.',503)
  const reserved=await db.prepare("UPDATE crm_media_files AS f SET state='deleting' WHERE id=? AND state IN ('ready','failed','deleting') AND NOT "+protectedSql).bind(file.id).run()
  if(!reserved.meta.changes)return fail('Файл загружается или ожидает отправки.',409)
  await bucket.delete(file.key)
  const deleted=await db.prepare("UPDATE crm_media_files SET state='deleted',deleted_at=?,deleted_by=? WHERE id=? AND state='deleting'").bind(new Date().toISOString(),user.id,file.id).run()
  return ok({freedBytes:deleted.meta.changes?file.bytes:0})
 }
 return fail('Действие не поддерживается.',405)
 }catch(e){if(e instanceof SyntaxError)return fail('Неверный запрос.');console.error('CRM media request failed');return fail('Не удалось выполнить операцию с хранилищем.',503)}
}
