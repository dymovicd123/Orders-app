import {json} from '../core/http.ts'
import type {AuthUser} from '../core/types.ts'
import {crmChannels} from '../../shared/crm-inbox.ts'
import {deliveryReason,type ChannelChange,type ChannelProfile,type ChannelIssue} from '../../shared/crm-channels.ts'
import {expireCrmLeases} from './crm-outbox.ts'

const reply=(data:unknown,status=200)=>json(data,{status,headers:{'Cache-Control':'no-store'}})
const fail=(message:string,status=400)=>reply({ok:false,message},status)
const modes=['enabled','paused','archived']
const profileSql=`WITH totals AS (
 SELECT m.account_id, SUM(o.state='pending') AS pending,SUM(o.state='sending') AS sending,
 SUM(o.state='failed') AS failed,SUM(o.state='uncertain') AS uncertain
 FROM crm_outbox o JOIN crm_messages m ON m.id=o.message_id WHERE o.state IN ('pending','sending','failed','uncertain')
 GROUP BY m.account_id)
 SELECT a.id,a.channel,a.label,a.state,a.mode,a.revision,(a.external_account_id='draft:'||a.id) AS draft,
 (SELECT r.pipeline_id FROM crm_rules r,json_each(r.settings,'$.accounts') j WHERE j.value=a.id) AS pipelineId,
 (SELECT max(m.occurred_at) FROM crm_messages m WHERE m.account_id=a.id AND m.direction='in') AS lastIn,
 (SELECT max(m.occurred_at) FROM crm_messages m WHERE m.account_id=a.id AND m.direction='out'
 AND m.status IN ('sent','delivered','read') AND m.merged_into_id IS NULL) AS lastOut,
 COALESCE(t.pending,0) AS pending,COALESCE(t.sending,0) AS sending,COALESCE(t.failed,0) AS failed,COALESCE(t.uncertain,0) AS uncertain
 FROM crm_channel_status a LEFT JOIN totals t ON t.account_id=a.id ORDER BY a.channel,a.label,a.id`
async function report(db:D1Database,url:URL){
 const account=url.searchParams.get('account')||'',offset=Number(url.searchParams.get('offset')||0)
 if(!Number.isSafeInteger(offset)||offset<0||offset>100000)return fail('Неверная страница.')
 const [profiles,issues]=await db.batch([
  db.prepare(profileSql),
  db.prepare(`SELECT m.id,m.conversation_id AS conversationId,m.account_id AS accountId,p.name,m.status,
    m.occurred_at AS occurredAt,o.attempts,o.last_error AS reason
   FROM crm_outbox o JOIN crm_messages m ON m.id=o.message_id JOIN crm_conversations c ON c.id=m.conversation_id
   JOIN crm_contacts p ON p.id=c.contact_id WHERE o.state IN ('failed','uncertain') AND m.merged_into_id IS NULL
   AND (?='' OR m.account_id=?) ORDER BY m.occurred_at DESC,m.seq DESC LIMIT 31 OFFSET ?`).bind(account,account,offset)
 ])
 return reply({ok:true,accounts:(profiles.results as unknown as ChannelProfile[]).map(a=>({...a,draft:!!a.draft})),
  issues:(issues.results as unknown as ChannelIssue[]).slice(0,30).map(i=>({...i,reason:deliveryReason(i.status,i.reason)})),hasMore:issues.results.length>30})
}
async function save(db:D1Database,request:Request,user:AuthUser){
 const b=await request.json() as ChannelChange
 const creating=request.method==='POST'
 if(!b||typeof b.id!=='string'||!/^[a-z0-9_-]{1,128}$/i.test(b.id)||typeof b.label!=='string'
  ||!b.label.trim()||b.label.length>64||/[\u0000-\u001f]/.test(b.label)||!crmChannels.some(([c])=>c===b.channel)
  ||!Number.isSafeInteger(b.revision)||b.revision<0||!modes.includes(b.mode))return fail('Проверьте название и канал.')
 if(creating&&(b.mode!=='enabled'||b.revision!==0||!/^[0-9a-f-]{36}$/i.test(b.id)))return fail('Проверьте новый канал.')
 const label=b.label.trim()
 const predicate=creating?`NOT EXISTS(SELECT 1 FROM crm_channel_accounts WHERE id=?)
   AND (SELECT count(*) FROM crm_channel_accounts)<100`:
  `EXISTS(SELECT 1 FROM crm_channel_status a WHERE a.id=? AND a.revision=? AND a.channel=?
    AND (?<>'archived' OR (a.external_account_id='draft:'||a.id AND NOT EXISTS(
     SELECT 1 FROM crm_rules r,json_each(r.settings,'$.accounts') j WHERE j.value=a.id))))`
 const result=await db.prepare(`INSERT INTO crm_channel_events(account_id,revision,channel,label,mode,actor_id,created_at)
  SELECT ?,?,?,?,?,?,? WHERE ${predicate} AND NOT EXISTS(
   SELECT 1 FROM crm_channel_accounts WHERE channel=? AND id<>? AND label=? COLLATE NOCASE)
  ON CONFLICT DO NOTHING RETURNING revision`)
  .bind(b.id,b.revision+1,b.channel,label,b.mode,user.id,new Date().toISOString(),b.id,
   ...creating?[]:[b.revision,b.channel,b.mode],b.channel,b.id,label).first<{revision:number}>()
 if(!result){
  const saved=await db.prepare('SELECT revision FROM crm_channel_status WHERE id=? AND channel=? AND label=? AND mode=? AND revision=?')
   .bind(b.id,b.channel,label,b.mode,b.revision+1).first()
  if(!saved)return fail('Проверьте уникальность названия и привязку к воронке. Обновите список каналов.',409)
 }
 return reply({ok:true,id:b.id,revision:b.revision+1})
}
export async function handleChannels(db:D1Database,request:Request,user:AuthUser){
 if(user.role!=='admin')return fail('Каналы доступны администратору.',403)
 const url=new URL(request.url)
 try{
  if(request.method==='GET')return await report(db,url)
  if(request.method==='POST'&&url.searchParams.get('check')==='1'){
   await expireCrmLeases(db)
   return await report(db,url)
  }
  if(['POST','PATCH'].includes(request.method))return await save(db,request,user)
  return fail('Действие не поддерживается.',405)
 }catch(e){
  if(e instanceof SyntaxError)return fail('Неверные данные запроса.')
  console.error('CRM channel management failed')
  return fail('Не удалось обновить каналы.',503)
 }
}
