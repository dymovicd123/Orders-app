import type {ProgressReport} from '../../../shared/crm-analytics'
import {crmChannels} from '../../../shared/crm-inbox'
import {pipelineFor,pipelineLabel,type PipelineConfig} from '../../../shared/crm-pipeline'
import type {CrmStage} from '../../../shared/crm'

function elapsed(seconds:number|null){
 if(seconds===null)return '—'
 if(seconds<60)return '< 1 мин'
 const m=Math.floor(seconds/60),h=Math.floor(m/60)
 return h>=24?Math.floor(h/24)+' д '+h%24+' ч':h?h+' ч '+m%60+' мин':m+' мин'
}
function Stat({label,value}:{label:string;value:string|number}){
 return <div className="crm-analytics-metric"><small>{label}</small><strong>{value}</strong></div>
}
type Props={report:ProgressReport;config:PipelineConfig;openDeal:(id:string)=>void}
export function CrmProgressReport({report,config,openDeal}:Props){
 const {stages,delayed,automation:a}=report
 const open=stages.reduce((n,s)=>n+s.count,0),late=stages.reduce((n,s)=>n+s.overdue,0)
 const label=(pid:string,id:CrmStage)=>{
  const p=pipelineFor(config,pid)
  return (config.pipelines.length>1?p.name+' · ':'')+pipelineLabel(p.stages,id)
 }
 return <>
  <section className="card crm-analytics-panel crm-progress">
   <h3>Сроки сделок</h3>
   <small>По сделкам, созданным за выбранный период. Срок на текущем этапе считается с последнего перехода.</small>
   <div className="crm-analytics-grid">
    <Stat label="Сейчас открыто" value={open}/><Stat label="Превысили срок" value={late}/>
    <Stat label="До успешного закрытия в среднем" value={elapsed(a.wonSeconds)}/>
   </div>
   {stages.map(s=><div className="crm-progress-row" key={s.pipelineId+s.stage}>
    <div><strong>{label(s.pipelineId,s.stage)}</strong><small>Сделок — {s.count} · {s.hours?'срок '+s.hours+' ч':'без срока'}</small></div>
    <div><strong>{elapsed(s.averageSeconds)}</strong><small>В среднем · максимум {elapsed(s.maxSeconds)}</small></div>
    <span className={s.overdue?'crm-progress-warn':''}>{s.hours?'Просрочено — '+s.overdue:'—'}</span>
   </div>)}
   {!open&&<small>Открытых сделок в выборке нет.</small>}
  </section>
  {!!delayed.length&&<section className="card crm-analytics-panel crm-progress">
   <h3>Где задержались сделки</h3>
   {late>delayed.length&&<small>Показано 20 сделок с самой большой просрочкой.</small>}
   {delayed.map(d=><div key={d.id} className="crm-progress-row">
    <div><strong>{d.name}</strong><small>{d.ownerName}</small></div>
    <div><strong>{label(d.pipelineId,d.stage)}</strong><small className="crm-progress-warn">Сверх срока · {elapsed(d.seconds-d.hours*3600)}</small></div>
    <button type="button" className="secondary compact" onClick={()=>openDeal(d.id)}>Открыть сделку</button>
   </div>)}
  </section>}
  <section className="card crm-analytics-panel crm-progress">
   <h3>Что сделала автоматизация</h3>
   <div className="crm-analytics-grid">
    <Stat label="Назначено автоматически" value={a.assigned}/><Stat label="Остались без назначения" value={a.waiting}/>
    <Stat label="Переходы после ответа" value={a.replies}/><Stat label="Переходы после заказа" value={a.orders}/>
    <Stat label="Выполнено автоматических задач" value={a.completed+' из '+a.tasks}/>
   </div>
   <small>Учитывается вся история выбранных сделок. Результат распределения показан на момент создания сделки.</small>
  </section>
 </>
}
export function CrmAccountReport({report}:{report:ProgressReport}){
 const name=(a:{channel:string;label:string})=>[crmChannels.find(([id])=>id===a.channel)?.[1],a.label].join(' · ')
 return <>
  <section className="card crm-analytics-panel crm-progress">
   <h3>Ответы по аккаунтам</h3>
   <small>По сделкам, созданным за период. Для каждого диалога учитываются первое входящее сообщение периода и первый подтверждённый ответ в том же периоде.</small>
   {report.accounts.map(a=><div className="crm-progress-row" key={a.id}>
    <div><strong>{name(a)}</strong><small>Диалогов — {a.threads}</small></div>
    <div><strong>С ответом — {a.answered}</strong><small>Без ответа — {a.threads-a.answered}</small></div>
    <div><strong>{a.answered?elapsed(a.replySeconds/a.answered):'—'}</strong><small>До ответа в среднем</small></div>
   </div>)}
   {!report.accounts.length&&<small>Входящих сообщений за этот период нет.</small>}
  </section>
  {report.authors&&<section className="card crm-analytics-panel crm-progress">
   <h3>Кто и с какого аккаунта писал</h3>
   <small>Все подтверждённые исходящие за период по выбранным сделкам. Если сотрудника определить нельзя, автор остаётся неизвестным.</small>
   {report.authors.map(a=><div className="crm-progress-row" key={a.accountId+':'+a.actorId}>
    <strong>{name(a)}</strong><span>{a.actor}</span>
    <div><strong>Сообщений — {a.messages}</strong><small>Диалогов — {a.dialogs}</small></div>
   </div>)}
   {!report.authors.length&&<small>Подтверждённых исходящих пока нет.</small>}
  </section>}
 </>
}
