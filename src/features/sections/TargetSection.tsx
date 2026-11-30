import {useEffect,useState} from 'react'
import {blankMetrics,indicators,metricKeys,monthDates,summarize,type Campaign,type Daily,type MetricKey,type Metrics} from '../../../shared/targetMetrics'
import '../../styles/target-rnp.css'
type Props={apiFetch:(input:RequestInfo|URL,init?:RequestInit)=>Promise<Response>}
type Lead={records:number;accepted:number;bad:number;qualified:number;invalid:number}
type BusinessDay={date:string;budget:number|null;complete:boolean;knownBudgets:number;lead:Lead|null;newCustomers:number;orders:number;anonymousOrders:number}
type Business={days:BusinessDay[];lead:Lead&{reportedDays:number};sales:{orders:number;newCustomers:number;anonymousOrders:number};budget:number|null;complete:boolean;knownBudgets:number;expectedBudgets:number;messagesBudget:number|null;trafficBudget:number|null;costPerCustomer:number|null;costPerQualified:number|null;buyerLeadRatio:number|null}
const tenge=(n:number|null)=>n===null?'—':fmt(n,2)+' ₸'
const enteredBudget=(n:number|null)=>n===null?'—':tenge(n/100)
function BusinessOverview({business}:{business:Business}){
 const {lead,sales}=business
 const stages=[['Принято лидов',lead.records?lead.accepted:null],['Квалифицированные лиды',lead.records?lead.qualified:null],['Новые покупатели',sales.newCustomers]] as const
 const max=Math.max(1,...stages.map(([,n])=>n??0))
 return <div className="target-business">
  <div className="target-business-head"><div><h3>Общие результаты рекламы за месяц</h3><p>Обычный таргет и переход — общая оценка по компании.</p></div><span className="target-budget-status">{business.complete?'Бюджеты заполнены':'Бюджет: '+business.knownBudgets+' из '+business.expectedBudgets+' записей'}</span></div>
  <div className="target-business-kpis">
   <div><span>Внесённый расход</span><strong>{enteredBudget(business.budget)}</strong><small>Таргет {enteredBudget(business.messagesBudget)} · Переход {enteredBudget(business.trafficBudget)}</small></div>
   <div><span>Купили — новые клиенты</span><strong>{fmt(sales.newCustomers)}</strong><small>Уникальные покупатели по доступной истории</small></div>
   <div className="target-cac"><span>Цена нового клиента</span><strong>{tenge(business.costPerCustomer)}</strong><small>{!business.complete?'Заполните бюджеты обоих направлений':sales.newCustomers===0?'Пока нет новых покупателей':'Общий расход / новые покупатели'}</small></div>
  </div>
  <div className="target-business-grid">
   <div className="target-funnel"><h4>Лиды и покупки</h4>{stages.map(([label,n])=><div key={label}><div className="target-funnel-label"><span>{label}</span><strong>{fmt(n)}</strong></div><div className="target-funnel-track"><div style={{width:(n??0)/max*100+'%'}}/></div></div>)}<small>Неквал: {fmt(lead.records?lead.bad:null)} · Лиды внесены за {lead.reportedDays} из {business.days.length} дней</small></div>
   <div className="target-business-metrics"><div><span>Цена квалифицированного лида</span><strong>{tenge(business.costPerQualified)}</strong></div><div><span>Новые покупатели / квал. лиды</span><strong>{business.buyerLeadRatio===null?'—':fmt(business.buyerLeadRatio,1)+'%'}</strong></div><div><span>Оплаченные заказы (включая частично оплаченные)</span><strong>{fmt(sales.orders)}</strong></div></div>
  </div>
  {!business.complete&&<p className="muted-note">Незаполненный бюджет не считается нулём. Если расходов в день не было, укажите 0 в соответствующем направлении. Цена клиента появится после заполнения обоих бюджетов за прошедшие даты и сегодня.</p>}
  {lead.invalid>0&&<p className="muted-note">Есть записи, в которых неквал больше принятых лидов. Проверьте журнал лидов.</p>}
  {sales.anonymousOrders>0&&<p className="muted-note">Заказов без ID клиента: {sales.anonymousOrders}. Они не учитываются как новые покупатели.</p>}
  <details className="target-daily-business"><summary>Результаты по дням</summary><div className="table-shell target-table"><table className="data-table"><thead><tr><th>Дата</th><th>Расход, ₸</th><th>Лиды</th><th>Неквал</th><th>Квал</th><th>Купили</th><th>Цена клиента, ₸</th></tr></thead><tbody>{business.days.map(d=><tr key={d.date}><th>{d.date.slice(8)}.{d.date.slice(5,7)}</th><td>{d.complete?fmt(d.budget!/100,2):d.budget===null?'—':fmt(d.budget/100,2)+' (часть)'}</td><td>{fmt(d.lead?.accepted??null)}</td><td>{fmt(d.lead?.bad??null)}</td><td>{fmt(d.lead?.qualified??null)}</td><td>{fmt(d.newCustomers)}</td><td>{fmt(d.complete&&d.budget!==null&&d.newCustomers>0?d.budget/100/d.newCustomers:null,2)}</td></tr>)}</tbody></table></div></details>
  <p className="muted-note">Новые клиенты — первый известный заказ с положительной стоимостью и чистой оплатой (получено больше, чем возвращено), по дате заказа, включая сохранённый архив. Исторические цифры могут уточняться после оплат, возвратов и исправлений. Лиды включают повторные обращения, покупки не привязаны к конкретному лиду или кампании. Цена клиента — общий ориентир, а не точная рекламная атрибуция. Бюджеты направлений должны быть раздельными расходами, без дублей.</p>
 </div>
}
const labels:Record<MetricKey,string>={budgetKzt:'Бюджет, ₸',budgetUsd:'Бюджет, $',impressions:'Показы',allClicks:'Все клики',linkClicks:'Клики по ссылке',whatsapp:'Обращения в WhatsApp'}
const money=(k:MetricKey)=>k==='budgetKzt'||k==='budgetUsd'
const fmt=(n:number|null,digits=0)=>n===null?'—':n.toLocaleString('ru-RU',{maximumFractionDigits:digits})
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Almaty',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())
const empty=()=>Object.fromEntries(metricKeys.map(k=>[k,''])) as Record<MetricKey,string>
const strings=(m:Metrics)=>Object.fromEntries(metricKeys.map(k=>[k,m[k]===null?'':String(m[k]!/(money(k)?100:1))])) as Record<MetricKey,string>
export function TargetSection({apiFetch}:Props){
 const [month,setMonth]=useState(today().slice(0,7)),[type,setType]=useState<Campaign>('messages')
 const [overview,setOverview]=useState(true)
 const [business,setBusiness]=useState<Business|null>(null)
 const [pendingChange,setPendingChange]=useState<(()=>void)|null>(null)
 const [rows,setRows]=useState<Daily[]>([]),[loading,setLoading]=useState(true),[saving,setSaving]=useState(false)
 const [error,setError]=useState(''),[notice,setNotice]=useState(''),[date,setDate]=useState(today()),[draft,setDraft]=useState(empty),[revision,setRevision]=useState(0),[dirty,setDirty]=useState(false),[reload,setReload]=useState(0)
 useEffect(()=>{let alive=true;setLoading(true);setError('');setNotice('');setRows([]);setBusiness(null);setDraft(empty());setDirty(false);setRevision(0)
  const chosen=month===today().slice(0,7)?today():month+'-01';setDate(chosen)
  void (async()=>{try{const res=await apiFetch('/api/target/month?month='+encodeURIComponent(month)+'&type='+type,{cache:'no-store'}),data=await res.json()
   if(!res.ok||!data.ok)throw Error(data.message||'Не удалось загрузить данные.')
   if(alive){setBusiness(data.business||null);const loaded=data.rows as Daily[];setRows(loaded);const row=loaded.find(r=>r.date===chosen);if(row){setDraft(strings(row));setRevision(row.revision)}}
  }catch(e){if(alive)setError(e instanceof Error?e.message:'Ошибка загрузки.')}finally{if(alive)setLoading(false)}})()
  return()=>{alive=false}
 },[month,type,reload,apiFetch])
 const change=(fn:()=>void)=>{if(dirty)setPendingChange(()=>()=>{const saved=rows.find(r=>r.date===date);setDraft(saved?strings(saved):empty());setRevision(saved?.revision||0);setDirty(false);fn()});else fn()}
 const select=(d:string)=>change(()=>{const row=rows.find(r=>r.date===d);setDate(d);setDraft(row?strings(row):empty());setRevision(row?.revision||0);setDirty(false);setError('');setNotice('')})
 const summary=summarize(rows),calc=summary.indicators
 const dates=monthDates(month)
 async function save(){
  if(saving||loading||date>today())return
  setSaving(true);setError('');setNotice('')
  try{
   const metrics=blankMetrics()
   for(const k of metricKeys){const raw=draft[k].trim().replace(',','.');if(!raw){metrics[k]=null;continue}
    if(!(money(k)?/^\d+(\.\d{1,2})?$/:/^\d+$/).test(raw))throw Error('Проверьте поле «'+labels[k]+'».')
    metrics[k]=Math.round(Number(raw)*(money(k)?100:1))
   }
   const res=await apiFetch('/api/target/day',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({type,date,revision,metrics})})
   const data=await res.json();if(!res.ok||!data.ok)throw Error(data.message||'Не удалось сохранить.')
   setRows(r=>[...r.filter(x=>x.date!==date),data.row].sort((a,b)=>a.date.localeCompare(b.date)));setRevision(data.row.revision);setDirty(false);setNotice('Данные сохранены.');{const result=await apiFetch('/api/target/month?month='+encodeURIComponent(month)+'&type='+type,{cache:'no-store'}).catch(()=>null);if(result?.ok){const next=await result.json().catch(()=>null);setBusiness(next?.business||null)}else setBusiness(null)}
  }catch(e){setError(e instanceof Error?e.message:'Ошибка сохранения.')}finally{setSaving(false)}
 }
 const cell=(r:Metrics,k:MetricKey)=>fmt(r[k]===null?null:r[k]!/(money(k)?100:1),money(k)?2:0)
 return <section className="target-rnp card">
  {pendingChange&&<div className="modal-backdrop" role="presentation"><section className="modal-card" role="dialog" aria-modal="true" aria-label="Несохранённые изменения" onKeyDown={e=>{if(e.key==='Escape')setPendingChange(null)}}><h3>Несохранённые изменения</h3><p>Отбросить введённые данные и перейти к другой записи?</p><div className="modal-actions"><button type="button" className="secondary" autoFocus onClick={()=>setPendingChange(null)}>Продолжить ввод</button><button type="button" className="danger" onClick={()=>{const action=pendingChange;setPendingChange(null);action()}}>Отбросить</button></div></section></div>}
  <div className="target-head"><div><h2>Таргет / РНП</h2><p>Рекламные расходы и результаты по дням.</p></div><label>Месяц<input type="month" value={month} max={today().slice(0,7)} disabled={saving} onChange={e=>{if(e.target.value)change(()=>setMonth(e.target.value))}}/></label><button className="secondary" disabled={saving||loading} onClick={()=>change(()=>setReload(n=>n+1))}>Обновить</button></div>
  <div className="target-tabs"><button className={overview?'primary':'secondary'} disabled={saving} onClick={()=>{if(!overview)change(()=>setOverview(true))}}>Общие результаты</button>{([['messages','Обычный таргет'],['traffic','Переход']] as const).map(([id,name])=><button key={id} className={!overview&&type===id?'primary':'secondary'} disabled={saving} onClick={()=>{if(overview||type!==id)change(()=>{setOverview(false);setType(id)})}}>{name}</button>)}</div>
  {overview?(loading?<p>Загрузка…</p>:business?<BusinessOverview business={business}/>:<p className="muted-note">Нет данных для общей сводки. Обновите месяц.</p>):<>
  <p className="muted-note">{type==='messages'?'Кампании для получения обращений.':'Кампании для перехода на страницу компании. Клики по ссылке не равны подтверждённым посещениям профиля.'} Данные направлений хранятся отдельно.</p>
  <div className="target-summary">{[['Расход',cell(summary.sums,'budgetKzt')+' ₸'],['Обращения',cell(summary.sums,'whatsapp')],['CTR',fmt(calc.ctr,2)+' %'],['Цена обращения',fmt(calc.cpl,2)+' ₸'],['CPM / 1 000 показов',fmt(calc.cpm,2)+' ₸'],['Заполнено дней',summary.entered+' / '+dates.length]].map(([label,value])=><div className="summary-card" key={label}><span>{label}</span><strong>{value}</strong></div>)}</div>
  {Object.values(summary.missing).some(Boolean)&&<p className="muted-note">Есть неполные записи. Итоги исходных данных учитывают введённые значения; коэффициенты с пропущенными исходными полями не рассчитываются.</p>}
  <form className="target-entry mini-panel" onSubmit={e=>{e.preventDefault();void save()}}>
   <div className="target-head"><h3>Показатели за день</h3><select aria-label="Дата записи" value={date} disabled={saving||loading} onChange={e=>select(e.target.value)}>{dates.filter(d=>d<=today()).map(d=><option key={d} value={d}>{d.split('-').reverse().join('.')}</option>)}</select></div>
   <div className="target-fields">{metricKeys.map(k=><label key={k}>{labels[k]}<input inputMode={money(k)?'decimal':'numeric'} value={draft[k]} placeholder="Не заполнено" disabled={loading||saving||date>today()} onChange={e=>{setDraft(v=>({...v,[k]:e.target.value}));setDirty(true)}}/></label>)}</div>
   <div className="target-actions"><button className="primary" disabled={loading||saving||!dirty||date>today()}>{saving?'Сохраняю…':'Сохранить день'}</button><span>{revision?'Запись сохранена ранее':'Новая запись'}</span></div>
  </form>
  {loading?<p>Загрузка…</p>:<div className="table-shell target-table"><table className="data-table"><thead><tr><th>Дата</th>{metricKeys.map(k=><th key={k}>{labels[k]}</th>)}<th>CPM, ₸</th><th>CTR</th><th>CPC, ₸</th><th>Цена заявки, ₸</th></tr></thead><tbody>
   <tr className="target-total"><th>Итого</th>{metricKeys.map(k=><td key={k}>{cell(summary.sums,k)}</td>)}<td>{fmt(calc.cpm,2)}</td><td>{fmt(calc.ctr,2)}{calc.ctr!==null?'%':''}</td><td>{fmt(calc.cpc,2)}</td><td>{fmt(calc.cpl,2)}</td></tr>
   {dates.map(d=>{const r=rows.find(r=>r.date===d)||blankMetrics(),v=indicators(r);return <tr key={d} className={d===date?'target-selected':''}><th><button type="button" className="secondary compact" disabled={saving||d>today()} onClick={()=>select(d)}>{d.slice(8)}.{d.slice(5,7)}</button></th>{metricKeys.map(k=><td key={k}>{cell(r,k)}</td>)}<td>{fmt(v.cpm,2)}</td><td>{fmt(v.ctr,2)}{v.ctr!==null?'%':''}</td><td>{fmt(v.cpc,2)}</td><td>{fmt(v.cpl,2)}</td></tr>})}
  </tbody></table></div>}
  <p className="muted-note">CPM — цена 1 000 показов; CTR и CPC — по кликам на ссылку; цена заявки — расход / обращения. Бюджеты ₸ и $ вводятся независимо и не суммируются.</p>
  </>}
  {error&&<p className="error" role="alert">{error}</p>}{notice&&<p className="success" role="status">{notice}</p>}
 </section>
}
