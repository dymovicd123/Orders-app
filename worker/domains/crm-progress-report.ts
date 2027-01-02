// The caller supplies an ownership-scoped cohort and batches these with the sales report.
export function progressReport(db:D1Database,cohort:string,params:(string|number)[],now:string,firstReplies:string,start:string,end:string,admin:boolean){
 const clocks=cohort+`, clocks AS (
  SELECT l.id,l.name,l.ownerName,k.pipeline_id AS pipelineId,k.stage,
   MAX(0,unixepoch(?)-unixepoch(k.entered)) AS seconds,t.hours
  FROM cohort l JOIN crm_stage_clock k ON k.id=l.id
  LEFT JOIN crm_stage_limits t ON t.pipeline_id=k.pipeline_id AND t.stage=k.stage
  WHERE l.stage NOT IN ('won','lost')
 )`
 const stages=db.prepare(clocks+` SELECT pipelineId,stage,COUNT(*) AS count,ROUND(AVG(seconds)) AS averageSeconds,
  MAX(seconds) AS maxSeconds,hours,SUM(CASE WHEN seconds>=hours*3600 THEN 1 ELSE 0 END) AS overdue
  FROM clocks GROUP BY pipelineId,stage,hours ORDER BY overdue DESC,averageSeconds DESC,pipelineId,stage`).bind(...params,now)
 const delayed=db.prepare(clocks+` SELECT * FROM clocks WHERE seconds>=hours*3600
  ORDER BY seconds-hours*3600 DESC,id LIMIT 20`).bind(...params,now)
 const automation=db.prepare(cohort+`,
  routing AS (SELECT COUNT(r.owner_id) AS assigned,COUNT(*)-COUNT(r.owner_id) AS waiting
   FROM crm_routing_log r JOIN cohort l ON l.id=r.lead_id),
  moves AS (SELECT COUNT(CASE WHEN g.kind='reply' THEN 1 END) AS replies,COUNT(CASE WHEN g.kind='order' THEN 1 END) AS orders
   FROM crm_progress_log g JOIN cohort l ON l.id=g.lead_id),
  tasks AS (SELECT COUNT(*) AS tasks,COUNT(t.completed_at) AS completed FROM crm_tasks t JOIN cohort l ON l.id=t.lead_id WHERE t.creator_id=0),
  cycle AS (SELECT ROUND(AVG(MAX(0,unixepoch(k.entered)-unixepoch(l.created_at)))) AS wonSeconds
   FROM cohort l JOIN crm_stage_clock k ON k.id=l.id WHERE l.stage='won')
  SELECT * FROM routing,moves,tasks,cycle`).bind(...params)
 const accounts=db.prepare(cohort+','+firstReplies+`
  SELECT a.id,a.label,a.channel,COUNT(*) AS threads,COUNT(r.replyAt) AS answered,
   COALESCE(SUM(unixepoch(r.replyAt)-unixepoch(r.occurred_at)),0) AS replySeconds
  FROM replies r JOIN crm_conversations c ON c.id=r.conversationId JOIN crm_channel_accounts a ON a.id=c.account_id
  GROUP BY a.id,a.label,a.channel ORDER BY threads DESC,a.label,a.id`).bind(...params,start,end,now,end,now)
 if(!admin)return [stages,delayed,automation,accounts]
 const authors=db.prepare(cohort+`, confirmed AS (
  SELECT c.id AS thread,c.account_id,CASE WHEN m.origin='crm' THEN m.actor_id END AS author
  FROM cohort l JOIN crm_conversations c ON c.lead_id=l.id JOIN crm_messages m ON m.conversation_id=c.id
  WHERE m.direction='out' AND m.status IN ('sent','delivered','read') AND m.merged_into_id IS NULL
  AND m.occurred_at>=? AND m.occurred_at<? AND m.occurred_at<=?
 ) SELECT a.id AS accountId,a.label,a.channel,x.author AS actorId,
  CASE WHEN x.author IS NULL THEN 'Автор неизвестен' ELSE COALESCE(NULLIF(u.display_name,''),u.login,'Сотрудник №'||x.author) END AS actor,
  COUNT(*) AS messages,COUNT(DISTINCT x.thread) AS dialogs
 FROM confirmed x JOIN crm_channel_accounts a ON a.id=x.account_id LEFT JOIN app_users u ON u.id=x.author
 GROUP BY a.id,a.label,a.channel,x.author ORDER BY a.label,a.id,messages DESC,actor,x.author`).bind(...params,start,end,now)
 return [stages,delayed,automation,accounts,authors]
}
