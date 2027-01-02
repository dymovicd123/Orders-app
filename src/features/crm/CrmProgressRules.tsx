import {crmClosed,type CrmStage} from '../../../shared/crm'
import type {Rules} from '../../../shared/crm-automation'
import type {PipelineStage} from '../../../shared/crm-pipeline'

type Props={rules:Rules;change:(patch:Partial<Rules>)=>void;stages:PipelineStage[];won:string}

export function CrmProgressRules({rules,change,stages,won}:Props){
 const limits=rules.limits??[]
 const unused=stages.find(([id])=>!limits.some(t=>t.stage===id))
 function edit(i:number,patch:Partial<Rules['limits'][number]>){
  change({limits:limits.map((item,j)=>i===j?{...item,...patch}:item)})
 }
 function destination(key:'replyStage'|'orderStage',label:string){
  const selected=rules[key]||''
  return <label>{label}<select value={selected} onChange={e=>change({[key]:e.target.value})}>
   <option value="">Не менять этап</option>
   {selected&&!crmClosed(selected)&&!stages.some(([id])=>id===selected)&&<option value={selected}>Этап в архиве</option>}
   {stages.filter(([id])=>id!=='new').map(([id,name])=><option key={id} value={id}>{name}</option>)}
   {key==='orderStage'&&<option value="won">{won}</option>}
  </select></label>
 }
 return <>
  <section className="card"><h3>Автоматическая смена этапа</h3>
   <div className="crm-rule-pair crm-progress-selects">
    {destination('replyStage','После ответа клиенту')}
    {destination('orderStage','После оформления заказа')}
   </div>
   <small>Ответ с подтверждением отправки переводит сделку с первого этапа. Связанный заказ может продвинуть открытую сделку вперёд. Каждое правило срабатывает один раз на сделку.</small>
   {rules.orderStage==='won'&&<strong className="crm-progress-warn">Сделка закроется при оформлении заказа, до оплаты и отправки.</strong>}
  </section>
  <section className="card"><h3>Сроки на этапах</h3>
   <small>Если сделка задержится на этапе, менеджер и администратор увидят напоминание в CRM. Срок считается в календарных часах с момента перехода.</small>
   {limits.map((item,i)=><div className="crm-rule-limit" key={i}>
    <label>Этап<select value={item.stage} onChange={e=>edit(i,{stage:e.target.value as CrmStage})}>
     {!stages.some(([key])=>key===item.stage)&&<option value={item.stage}>Этап в архиве</option>}
     {stages.map(([key,name])=><option key={key} value={key} disabled={limits.some((v,j)=>j!==i&&v.stage===key)}>{name}</option>)}
    </select></label>
    <label>Срок, часов<input type="number" required min={1} max={8760} value={Number.isNaN(item.hours)?'':item.hours} onChange={e=>edit(i,{hours:e.target.valueAsNumber})}/></label>
    <button type="button" className="secondary compact" onClick={()=>change({limits:limits.filter((_,j)=>i!==j)})}>Убрать</button>
   </div>)}
   {unused&&<button type="button" className="secondary compact" onClick={()=>change({limits:[...limits,{stage:unused[0],hours:24}]})}>+ Добавить срок</button>}
  </section>
 </>
}
