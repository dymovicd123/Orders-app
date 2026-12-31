import {CompareTable} from '../../components/mobile/CompareTable'
import {MobileFold,usePhone} from '../../components/mobile/MobileWorkspace'
import {CreativeSection} from '../target/CreativeSection'
import {useEffect,useState} from 'react'
import {blankMetrics,indicators,metricKeys,monthDates,summarize,type Campaign,type Daily,type MetricKey,type Metrics} from '../../../shared/targetMetrics'
import '../../styles/target-rnp.css'
type Props={account?:import('react').ReactNode;apiFetch:(input:RequestInfo|URL,init?:RequestInit)=>Promise<Response>}
type Lead={records:number;accepted:number;bad:number;qualified:number;invalid:number}
type BusinessDay={date:string;budget:number|null;complete:boolean;knownBudgets:number;lead:Lead|null;newCustomers:number;orders:number;anonymousOrders:number}
type CostCoverage={value:number|null;dates:string[];complete:boolean;budget:number;count:number}
type Business={days:BusinessDay[];lead:Lead&{reportedDays:number};sales:{orders:number;newCustomers:number;anonymousOrders:number};budget:number|null;complete:boolean;knownBudgets:number;expectedBudgets:number;messagesBudget:number|null;trafficBudget:number|null;costPerCustomer:number|null;costPerQualified:number|null;customerCost?:CostCoverage;qualifiedCost?:CostCoverage;buyerLeadRatio:number|null;buyerLeadCoverage?:{days:number;expectedDays:number;buyers:number;qualified:number}}
const tenge=(n:number|null)=>n===null?'—':fmt(n,2)+' ₸'
const enteredBudget=(n:number|null)=>n===null?'—':tenge(n/100)
function costNote(cost:CostCoverage|undefined){
 if(!cost?.dates.length)return 'Нет данных для расчёта'
 const dates=cost.dates.map(d=>d.slice(8)+'.'+d.slice(5,7))
 const period=dates.length===1?dates[0]:dates[0]+'–'+dates.at(-1)+' · '+dates.length+' дн.'
 return (cost.complete?'По заполненным дням: ':'Предварительно, неполный бюджет: ')+period+(cost.count===0?' · Нет покупок/лидов':'')
}
function BusinessOverview({business}:{business:Business}){
 const {lead,sales}=business
 const stages=[['Принято лидов',lead.records?lead.accepted:null],['Квалифицированные лиды',lead.records?lead.qualified:null],['Новые покупатели',sales.newCustomers]] as const
 const max=Math.max(1,...stages.map(([,n])=>n??0))
 return <div className="target-business">
  <div className="target-business-head"><div><h3>Результаты розничной рекламы за месяц</h3></div><span className="target-budget-status">{business.complete?'Бюджеты заполнены':'Бюджет: '+business.knownBudgets+' / '+business.expectedBudgets}</span></div>
  <div className="target-business-kpis">
   <div><span>Внесённый расход</span><strong>{enteredBudget(business.budget)}</strong><small>Таргет {enteredBudget(business.messagesBudget)} · Переход {enteredBudget(business.trafficBudget)}</small></div>
   <div><span>Купили — новые клиенты</span><strong>{fmt(sales.newCustomers)}</strong>{sales.anonymousOrders>0&&<small>Заказов без привязки к клиенту: {sales.anonymousOrders}</small>}</div>
   <div className="target-cac"><span>Цена нового клиента</span><strong>{tenge(business.costPerCustomer)}</strong><small title="Если расходов не было, укажите 0.">{costNote(business.customerCost)}</small></div>
  </div>
  <div className="target-business-grid">
   <div className="target-funnel"><h4>Лиды и покупки</h4>{stages.map(([label,n])=><div key={label}><div className="target-funnel-label"><span>{label}</span><strong>{fmt(n)}</strong></div><div className="target-funnel-track"><div style={{width:(n??0)/max*100+'%'}}/></div></div>)}<small>Неквал: {fmt(lead.records?lead.bad:null)} · Заполнено дней: {lead.reportedDays} / {business.days.length}</small></div>
   <div className="target-business-metrics"><div><span>Цена квалифицированного лида</span><strong>{tenge(business.costPerQualified)}</strong><small>{costNote(business.qualifiedCost)}</small></div><div><span>Покупатели / квал. лиды</span><strong>{business.buyerLeadRatio===null?'—':fmt(business.buyerLeadRatio,1)+'%'}</strong>{business.buyerLeadCoverage&&<small>По заполненным дням: {business.buyerLeadCoverage.days} / {business.buyerLeadCoverage.expectedDays} · {business.buyerLeadCoverage.buyers} / {business.buyerLeadCoverage.qualified}</small>}<small>Соотношение, не точная конверсия отдельных лидов</small></div><div><span>Оплаченные заказы (включая частично оплаченные)</span><strong>{fmt(sales.orders)}</strong></div></div>
  </div>
  {lead.invalid>0&&<p className="muted-note">Проверьте неквалифицированные лиды.</p>}
  <details className="target-daily-business"><summary>Результаты по дням</summary><div className="table-shell target-table"><CompareTable className="data-table"><thead><tr><th>Дата</th><th>Расход, ₸</th><th>Лиды</th><th>Неквал</th><th>Квал</th><th>Купили</th><th>Цена клиента, ₸</th></tr></thead><tbody>{business.days.map(d=><tr key={d.date}><th>{d.date.slice(8)}.{d.date.slice(5,7)}</th><td>{d.complete?fmt(d.budget!/100,2):d.budget===null?'—':fmt(d.budget/100,2)+' (часть)'}</td><td>{fmt(d.lead?.accepted??null)}</td><td>{fmt(d.lead?.bad??null)}</td><td>{fmt(d.lead?.qualified??null)}</td><td>{fmt(d.newCustomers)}</td><td>{fmt(d.budget!==null&&d.newCustomers>0?d.budget/100/d.newCustomers:null,2)}{!d.complete&&d.budget!==null&&d.newCustomers>0?' (предв.)':''}</td></tr>)}</tbody></CompareTable></div></details>
 </div>
}
function WholesaleOverview({business,summary}:{business:Business;summary:ReturnType<typeof summarize>}){
 return <div className="target-business"><div className="target-business-head"><h3>Результаты оптовой рекламы</h3><span className="target-budget-status">Бюджет: {business.knownBudgets} / {business.expectedBudgets}</span></div><div className="target-business-kpis">
 <div><span>Расход на оптовую рекламу</span><strong>{enteredBudget(business.budget)}</strong></div>
 <div><span>Обращения в WhatsApp</span><strong>{fmt(summary.sums.whatsapp)}</strong></div>
 <div><span>Новые покупатели опта</span><strong>{fmt(business.sales.newCustomers)}</strong><small>Первая оплаченная покупка в опте</small></div>
 <div><span>Цена нового клиента</span><strong>{tenge(business.costPerCustomer)}</strong><small>{costNote(business.customerCost)}</small></div>
 <div><span>Оплаченные оптовые заказы</span><strong>{fmt(business.sales.orders)}</strong></div>
 <div><span>Цена обращения</span><strong>{tenge(summary.indicators.cpl)}</strong></div>
 </div></div>
}
const labels:Record<MetricKey,string>={budgetKzt:'Бюджет, ₸',budgetUsd:'Бюджет, $',impressions:'Показы',allClicks:'Все клики',linkClicks:'Клики по ссылке',whatsapp:'Обращения в WhatsApp'}
const money=(k:MetricKey)=>k==='budgetKzt'||k==='budgetUsd'
const fmt=(n:number|null,digits=0)=>n===null?'—':n.toLocaleString('ru-RU',{maximumFractionDigits:digits})
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Almaty',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())
const empty=()=>Object.fromEntries(metricKeys.map(k=>[k,''])) as Record<MetricKey,string>
const strings=(m:Metrics)=>Object.fromEntries(metricKeys.map(k=>[k,m[k]===null?'':String(m[k]!/(money(k)?100:1))])) as Record<MetricKey,string>
export function TargetSection({apiFetch,account}:Props){
 const [profile,setProfile]=useState(false)
 const phone=usePhone()
 const [creativeMode,setCreativeMode]=useState(false)
 const [month,setMonth]=useState(today().slice(0,7)),[type,setType]=useState<Campaign>('messages')
 const [overview,setOverview]=useState(!phone),[ready,setReady]=useState(false)
 const [business,setBusiness]=useState<Business|null>(null)
 const [wholesaleOverview,setWholesaleOverview]=useState<{business:Business;summary:ReturnType<typeof summarize>}|null>(null)
 const [pendingChange,setPendingChange]=useState<(()=>void)|null>(null)
 const [rows,setRows]=useState<Daily[]>([]),[loading,setLoading]=useState(true),[saving,setSaving]=useState(false)
 const [error,setError]=useState(''),[notice,setNotice]=useState(''),[date,setDate]=useState(today()),[draft,setDraft]=useState(empty),[revision,setRevision]=useState(0),[dirty,setDirty]=useState(false),[reload,setReload]=useState(0)
 useEffect(()=>{let alive=true;setLoading(true);setError('');setNotice('');setRows([]);setBusiness(null);setWholesaleOverview(null);setReady(false);setDraft(empty());setDirty(false);setRevision(0)
  const chosen=month===today().slice(0,7)?today():month+'-01';setDate(chosen)
  void (async()=>{try{const res=await apiFetch('/api/target/month?month='+encodeURIComponent(month)+'&type='+type+(overview?'&overview=1':''),{cache:'no-store'}),data=await res.json()
   if(!res.ok||!data.ok)throw Error(data.message||'Не удалось загрузить данные.')
   if(alive){setReady(data.ready!==false);setBusiness(data.business||null);setWholesaleOverview(data.wholesaleOverview||null);const loaded=data.rows as Daily[];setRows(loaded);const row=loaded.find(r=>r.date===chosen);if(row){setDraft(strings(row));setRevision(row.revision)}}
  }catch(e){if(alive)setError(e instanceof Error?e.message:'Ошибка загрузки.')}finally{if(alive)setLoading(false)}})()
  return()=>{alive=false}
 },[month,type,overview,reload,apiFetch])
 const change=(fn:()=>void)=>{if(dirty)setPendingChange(()=>()=>{const saved=rows.find(r=>r.date===date);setDraft(saved?strings(saved):empty());setRevision(saved?.revision||0);setDirty(false);fn()});else fn()}
 const select=(d:string)=>change(()=>{const row=rows.find(r=>r.date===d);setDate(d);setDraft(row?strings(row):empty());setRevision(row?.revision||0);setDirty(false);setError('');setNotice('')})
 const summary=summarize(rows),calc=summary.indicators
 const dates=monthDates(month)
 async function save(){
  if(saving||loading||!ready||date>today())return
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
 const dayForm=(<form className="target-entry mini-panel" onSubmit={e=>{e.preventDefault();void save()}}>
   <div className="target-head"><h3>Показатели за день</h3><select aria-label="Дата записи" value={date} disabled={saving||loading} onChange={e=>select(e.target.value)}>{dates.filter(d=>d<=today()).map(d=><option key={d} value={d}>{d.split('-').reverse().join('.')}</option>)}</select></div>
   <div className="target-fields">{metricKeys.map(k=><label key={k}>{labels[k]}<input inputMode={money(k)?'decimal':'numeric'} value={draft[k]} placeholder="Не заполнено" disabled={loading||saving||!ready||date>today()} onChange={e=>{setDraft(v=>({...v,[k]:e.target.value}));setDirty(true)}}/></label>)}</div>
   <div className="target-actions"><button className="primary" disabled={loading||saving||!ready||!dirty||date>today()}>{saving?'Сохраняю…':'Сохранить день'}</button><span>{revision?'Запись сохранена ранее':'Новая запись'}</span></div>
  </form>)
 const shortcuts=phone&&account?<>{profile&&<section className="target-profile">{account}</section>}
   <nav className="target-phone-menu" aria-label="Работа с рекламой">
     <button type="button" className={!creativeMode&&!overview?'primary':'secondary'} disabled={saving} onClick={()=>{setProfile(false);if(creativeMode||overview)change(()=>{setCreativeMode(false);setOverview(false)})}}>За день</button>
     <button type="button" className={creativeMode?'primary':'secondary'} disabled={saving} onClick={()=>{setProfile(false);if(!creativeMode)change(()=>setCreativeMode(true))}}>Крео</button>
     <button type="button" className={!creativeMode&&overview?'primary':'secondary'} disabled={saving} onClick={()=>{setProfile(false);if(creativeMode||!overview)change(()=>{setCreativeMode(false);setOverview(true);if(type==='wholesale')setType('messages')})}}>РНП</button>
     <button type="button" className="secondary" aria-expanded={profile} onClick={()=>setProfile(v=>!v)}>Ещё</button>
   </nav></>:null
 if(creativeMode)return <><CreativeSection apiFetch={apiFetch} onBack={()=>setCreativeMode(false)}/>{shortcuts}</>
 return <section className="target-rnp card">{shortcuts}
  {pendingChange&&<div className="modal-backdrop" role="presentation"><section className="modal-card" role="dialog" aria-modal="true" aria-label="Несохранённые изменения" onKeyDown={e=>{if(e.key==='Escape')setPendingChange(null)}}><h3>Несохранённые изменения</h3><p>Отбросить введённые данные и перейти к другой записи?</p><div className="modal-actions"><button type="button" className="secondary" autoFocus onClick={()=>setPendingChange(null)}>Продолжить ввод</button><button type="button" className="danger" onClick={()=>{const action=pendingChange;setPendingChange(null);action()}}>Отбросить</button></div></section></div>}
  <div className="target-head"><div><h2>Таргет / РНП</h2></div><label>Месяц<input type="month" value={month} max={today().slice(0,7)} disabled={saving} onChange={e=>{if(e.target.value)change(()=>setMonth(e.target.value))}}/></label><button className="secondary" disabled={saving||loading} onClick={()=>change(()=>setReload(n=>n+1))}>Обновить</button></div>
  <div className="target-tabs"><button className={overview?'primary':'secondary'} disabled={saving} onClick={()=>{if(!overview)change(()=>{setOverview(true);if(type==='wholesale')setType('messages')})}}>{phone?'Результаты':'Общие результаты'}</button>{([['messages',phone?'Ввод за день':'Обычный таргет'],['traffic','Переход'],['wholesale','Оптовка']] as const).map(([id,name])=><button key={id} className={!overview&&type===id?'primary':'secondary'} disabled={saving} onClick={()=>{if(overview||type!==id)change(()=>{setOverview(false);setType(id)})}}>{name}</button>)}<button type="button" className="secondary" disabled={saving} onClick={()=>change(()=>setCreativeMode(true))}>Крео</button></div>
  {overview?(loading?<p>Загрузка…</p>:business?<>{wholesaleOverview&&<div className="target-summary"><div className="summary-card"><span>Общий внесённый рекламный расход</span><strong>{enteredBudget(business.budget===null&&wholesaleOverview.business.budget===null?null:(business.budget??0)+(wholesaleOverview.business.budget??0))}</strong><small>{business.complete&&wholesaleOverview.business.complete?'Бюджеты заполнены':'По внесённым данным'}</small></div><div className="summary-card"><span>Розница</span><strong>{enteredBudget(business.budget)}</strong></div><div className="summary-card"><span>Оптовка</span><strong>{enteredBudget(wholesaleOverview.business.budget)}</strong></div></div>}<BusinessOverview business={business}/></>:<p className="muted-note">Нет данных для общей сводки. Обновите месяц.</p>):<>{phone&&dayForm}
   {!loading&&<>

  {type==='wholesale'&&!loading&&business&&<WholesaleOverview business={business} summary={summary}/>}
  {type==='wholesale'&&!loading&&!ready&&<p className="error" role="alert">Оптовая реклама пока недоступна.</p>}
  <div className="target-summary">{[['Расход',cell(summary.sums,'budgetKzt')+' ₸'],['Обращения',cell(summary.sums,'whatsapp')],['CTR',fmt(calc.ctr,2)+' %'],['Цена обращения',fmt(calc.cpl,2)+' ₸'],['CPM / 1 000 показов',fmt(calc.cpm,2)+' ₸'],['Заполнено дней',summary.entered+' / '+dates.filter(d=>d<=today()).length]].map(([label,value])=><div className="summary-card" key={label}><span>{label}</span><strong>{value}</strong></div>)}</div>
  {Object.values(summary.missing).some(Boolean)&&<p className="muted-note">Есть незаполненные показатели.</p>}
</>}
   {!phone&&dayForm}
  <MobileFold title="Все дни месяца и показатели">{loading?<p>Загрузка…</p>:<div className="table-shell target-table"><CompareTable className="data-table"><thead><tr><th>Дата</th>{metricKeys.map(k=><th key={k}>{labels[k]}</th>)}<th>CPM, ₸</th><th>CTR</th><th>CPC, ₸</th><th>Цена заявки, ₸</th></tr></thead><tbody>
   <tr className="target-total"><th>Итого</th>{metricKeys.map(k=><td key={k}>{cell(summary.sums,k)}</td>)}<td>{fmt(calc.cpm,2)}</td><td>{fmt(calc.ctr,2)}{calc.ctr!==null?'%':''}</td><td>{fmt(calc.cpc,2)}</td><td>{fmt(calc.cpl,2)}</td></tr>
   {dates.map(d=>{const r=rows.find(r=>r.date===d)||blankMetrics(),v=indicators(r);return <tr key={d} className={d===date?'target-selected':''}><th><button type="button" className="secondary compact" disabled={saving||d>today()} onClick={()=>select(d)}>{d.slice(8)}.{d.slice(5,7)}</button></th>{metricKeys.map(k=><td key={k}>{cell(r,k)}</td>)}<td>{fmt(v.cpm,2)}</td><td>{fmt(v.ctr,2)}{v.ctr!==null?'%':''}</td><td>{fmt(v.cpc,2)}</td><td>{fmt(v.cpl,2)}</td></tr>})}
  </tbody></CompareTable></div>}</MobileFold>
  </>}
  {error&&<p className="error" role="alert">{error}</p>}{notice&&<p className="success" role="status">{notice}</p>}
 </section>
}
