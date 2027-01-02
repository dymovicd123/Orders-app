import type {AuthUser} from '../core/types.ts'
import {json} from '../core/http.ts'
import {crmTaskToday,workBuckets,workSummary,type WorkRow,type WorkSummary} from '../../shared/crm-tasks.ts'

// One outstanding reply per conversation. Reading or a failed delivery never resets the clock.
export const waitingJoins=`  JOIN crm_conversations c ON c.lead_id=l.id
  LEFT JOIN crm_messages last_sent ON last_sent.seq=(
    SELECT o.seq FROM crm_messages o WHERE o.conversation_id=c.id AND o.direction='out'
     AND o.merged_into_id IS NULL AND o.status IN ('sent','delivered','read')
    ORDER BY o.occurred_at DESC,o.seq DESC LIMIT 1)
  JOIN crm_messages first ON first.seq=(
    SELECT i.seq FROM crm_messages i WHERE i.conversation_id=c.id AND i.direction='in' AND i.merged_into_id IS NULL
    AND (i.occurred_at,i.seq)>(COALESCE(last_sent.occurred_at,''),COALESCE(last_sent.seq,0))
    ORDER BY i.occurred_at,i.seq LIMIT 1)
`
// Scope before projecting work, including contacts and replies after reassignment.
const work=`WITH params AS (SELECT ? AS today), visible AS (
 SELECT id,name,owner_user_id,subject,next_action,due_date,revision,stage,pipeline_id,custom_stage,created_at,updated_at
 FROM crm_leads WHERE /*scope*/
), active AS (SELECT * FROM visible WHERE stage NOT IN ('won','lost')),
items AS (
 SELECT 'task' AS kind,t.id,l.id AS leadId,l.name AS leadName,l.owner_user_id AS ownerId,l.subject,
 t.title,t.due_date AS dueDate,t.state,t.revision,t.created_at AS createdAt,t.updated_at AS updatedAt,
 t.completed_at AS completedAt,'' AS channel,'' AS account
 FROM visible l JOIN crm_tasks t ON t.lead_id=l.id
 UNION ALL
 SELECT 'contact',l.id,l.id,l.name,l.owner_user_id,l.subject,COALESCE(NULLIF(l.next_action,''),'Связаться с клиентом'),
 l.due_date,'open',l.revision,l.created_at,l.updated_at,NULL,'',''
 FROM active l WHERE l.due_date<>''
 UNION ALL
 SELECT 'waiting',c.id,l.id,l.name,l.owner_user_id,l.subject,'Ответить клиенту','','open',l.revision,
 first.occurred_at,first.occurred_at,NULL,a.channel,a.label
 FROM active l ${waitingJoins} JOIN crm_channel_status a ON a.id=c.account_id
 UNION ALL
 SELECT 'stalled',l.id,l.id,l.name,l.owner_user_id,l.subject,'Проверить этап «'||t.label||'»','','open',
 l.revision,k.entered,strftime('%Y-%m-%dT%H:%M:%fZ',k.entered,'+'||t.hours||' hours'),NULL,'',''
 FROM active l JOIN crm_stage_limits t ON l.pipeline_id=t.pipeline_id AND COALESCE(l.custom_stage,l.stage)=t.stage
 JOIN crm_stage_clock k ON k.id=l.id WHERE unixepoch(k.entered)+t.hours*3600<=unixepoch('now')
), rows AS (
 SELECT i.*,COALESCE(NULLIF(u.display_name,''),u.login,'') AS ownerName,
 CASE WHEN kind IN ('waiting','stalled') THEN kind WHEN state='done' THEN 'done'
 WHEN dueDate<today THEN 'overdue' WHEN dueDate=today THEN 'today' ELSE 'upcoming' END AS bucket
 FROM items i CROSS JOIN params LEFT JOIN app_users u ON u.id=i.ownerId
) `

export async function crmWork(db:D1Database,user:AuthUser,p:URLSearchParams){
 const admin=user.role==='admin',owner=p.get('owner')||'',state=p.get('state')||'open'
 const offset=Number(p.get('offset')||0),today=crmTaskToday()
 if((owner&&(!admin||!/^\d{1,12}$/.test(owner)))||p.has('leadId')||
    !['open',...workBuckets].includes(state)||!Number.isSafeInteger(offset)||offset<0||offset>100000)
  return json({ok:false,message:'Проверьте фильтры задач.'},{status:400})
 const cte=work.replace('/*scope*/',admin?'1=1':'owner_user_id=?')
 const args=admin?[today]:[today,user.id]
 const filter=(state==='open'?"bucket<>'done'":"bucket=?")+(owner?' AND COALESCE(ownerId,0)=?':'')
 const [page,groups]=await Promise.all([
  db.prepare(cte+'SELECT * FROM rows WHERE '+filter+`
    ORDER BY CASE bucket WHEN 'waiting' THEN 0 WHEN 'overdue' THEN 1 WHEN 'today' THEN 2
    WHEN 'stalled' THEN 3 ELSE 4 END, completedAt DESC,dueDate,updatedAt,kind,id LIMIT 51 OFFSET ?`)
    .bind(...args,...(state==='open'?[]:[state]),...(owner?[Number(owner)]:[]),offset).all<WorkRow>(),
  db.prepare(cte+'SELECT ownerId,ownerName,bucket,COUNT(*) AS n FROM rows GROUP BY ownerId,ownerName,bucket')
    .bind(...args).all<WorkSummary>()
 ])
 return json({ok:true,today,...workSummary(groups.results,owner),tasks:page.results.slice(0,50),hasMore:page.results.length>50})
}
