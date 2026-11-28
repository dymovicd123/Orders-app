import {useEffect,useState} from 'react'
import {blankMetrics,indicators,metricKeys,monthDates,summarize,type Campaign,type Daily,type MetricKey,type Metrics} from '../../../shared/targetMetrics'
import '../../styles/target-rnp.css'
type Props={apiFetch:(input:RequestInfo|URL,init?:RequestInit)=>Promise<Response>}
type Business={lead:{records:number;accepted:number;bad:number}|null;sales:{orders:number;newCustomers:number}|null;budgets:{type:string;n:number;amount:number|null}[]}
const labels:Record<MetricKey,string>={budgetKzt:'Бюджет, ₸',budgetUsd:'Бюджет, $',impressions:'Показы',allClicks:'Все клики',linkClicks:'Клики по ссылке',whatsapp:'Обращения в WhatsApp'}
const money=(k:MetricKey)=>k==='budgetKzt'||k==='budgetUsd'
const fmt=(n:number|null,digits=0)=>n===null?'—':n.toLocaleString('ru-RU',{maximumFractionDigits:digits})
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Almaty',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())
const empty=()=>Object.fromEntries(metricKeys.map(k=>[k,''])) as Record<MetricKey,string>
const strings=(m:Metrics)=>Object.fromEntries(metricKeys.map(k=>[k,m[k]===null?'':String(m[k]!/(money(k)?100:1))])) as Record<MetricKey,string>
export function TargetSection({apiFetch}:Props){
 const [month,setMonth]=useState(today().slice(0,7)),[type,setType]=useState<Campaign>('messages')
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
 const change=(fn:()=>void)=>{if(dirty)setPendingChange(()=>fn);else fn()}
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
   setRows(r=>[...r.filter(x=>x.date!==date),data.row].sort((a,b)=>a.date.localeCompare(b.date)));setRevision(data.row.revision);setDirty(false);setNotice('Данные сохранены.');if(business){const result=await apiFetch('/api/target/month?month='+encodeURIComponent(month)+'&type='+type,{cache:'no-store'}).catch(()=>null);if(result?.ok){const next=await result.json().catch(()=>null);setBusiness(next?.business||null)}}
  }catch(e){setError(e instanceof Error?e.message:'Ошибка сохранения.')}finally{setSaving(false)}
 }
 const cell=(r:Metrics,k:MetricKey)=>fmt(r[k]===null?null:r[k]!/(money(k)?100:1),money(k)?2:0)
 return <section className="target-rnp card">
  {pendingChange&&<div className="modal-backdrop" role="presentation"><section className="modal-card" role="dialog" aria-modal="true" aria-label="Несохранённые изменения" onKeyDown={e=>{if(e.key==='Escape')setPendingChange(null)}}><h3>Несохранённые изменения</h3><p>Отбросить введённые данные и перейти к другой записи?</p><div className="modal-actions"><button type="button" className="secondary" autoFocus onClick={()=>setPendingChange(null)}>Продолжить ввод</button><button type="button" className="danger" onClick={()=>{const action=pendingChange;setPendingChange(null);action()}}>Отбросить</button></div></section></div>}
  <div className="target-head"><div><h2>Таргет / РНП</h2><p>Рекламные расходы и результаты по дням.</p></div><label>Месяц<input type="month" value={month} max={today().slice(0,7)} disabled={saving} onChange={e=>{if(e.target.value)change(()=>setMonth(e.target.value))}}/></label><button className="secondary" disabled={saving||loading} onClick={()=>change(()=>setReload(n=>n+1))}>Обновить</button></div>
  <div className="target-tabs">{([['messages','Обычный таргет'],['traffic','Переход']] as const).map(([id,name])=><button key={id} className={type===id?'primary':'secondary'} disabled={saving} onClick={()=>{if(type!==id)change(()=>setType(id))}}>{name}</button>)}</div>
  <p className="muted-note">{type==='messages'?'Кампании для получения обращений.':'Кампании для перехода на страницу компании. Клики по ссылке не равны подтверждённым посещениям профиля.'} Данные направлений хранятся отдельно.</p>
  <div className="target-summary">{[['Расход',cell(summary.sums,'budgetKzt')+' ₸'],['Обращения',cell(summary.sums,'whatsapp')],['CTR',fmt(calc.ctr,2)+' %'],['Цена обращения',fmt(calc.cpl,2)+' ₸'],['CPM / 1 000 показов',fmt(calc.cpm,2)+' ₸'],['Заполнено дней',summary.entered+' / '+dates.length]].map(([label,value])=><div className="summary-card" key={label}><span>{label}</span><strong>{value}</strong></div>)}</div>
  {Object.values(summary.missing).some(Boolean)&&<p className="muted-note">Есть неполные записи. Итоги исходных данных учитывают введённые значения; коэффициенты с пропущенными исходными полями не рассчитываются.</p>}
  {business&&<div className="mini-panel target-entry"><h3>Продажи и лиды за месяц</h3><div className="target-summary">{[['Принятые лиды',business.lead?.records?fmt(business.lead.accepted):'—'],['Некачественные лиды',business.lead?.records?fmt(business.lead.bad):'—'],['Заказы',fmt(business.sales?.orders??null)],['Новые покупатели',fmt(business.sales?.newCustomers??null)],['Расход: таргет',fmt((business.budgets.find(b=>b.type==='messages')?.amount??null)===null?null:business.budgets.find(b=>b.type==='messages')!.amount!/100,2)+' ₸'],['Расход: переход',fmt((business.budgets.find(b=>b.type==='traffic')?.amount??null)===null?null:business.budgets.find(b=>b.type==='traffic')!.amount!/100,2)+' ₸']].map(([label,value])=><div className="summary-card" key={label}><span>{label}</span><strong>{value}</strong></div>)}</div><p className="muted-note">Общие показатели компании, не результаты конкретной кампании. Заказы с положительной стоимостью по дате заказа; новые покупатели — первый известный заказ с учётом доступного архива. Расходы направлений не складываются без подтверждения отсутствия пересечения.</p></div>}
  <form className="target-entry mini-panel" onSubmit={e=>{e.preventDefault();void save()}}>
   <div className="target-head"><h3>Показатели за день</h3><select aria-label="Дата записи" value={date} disabled={saving||loading} onChange={e=>select(e.target.value)}>{dates.filter(d=>d<=today()).map(d=><option key={d} value={d}>{d.split('-').reverse().join('.')}</option>)}</select></div>
   <div className="target-fields">{metricKeys.map(k=><label key={k}>{labels[k]}<input inputMode={money(k)?'decimal':'numeric'} value={draft[k]} placeholder="Не заполнено" disabled={loading||saving||date>today()} onChange={e=>{setDraft(v=>({...v,[k]:e.target.value}));setDirty(true)}}/></label>)}</div>
   <div className="target-actions"><button className="primary" disabled={loading||saving||!dirty||date>today()}>{saving?'Сохраняю…':'Сохранить день'}</button><span>{revision?'Запись сохранена ранее':'Новая запись'}</span></div>
  </form>
  {error&&<p className="error" role="alert">{error}</p>}{notice&&<p className="success" role="status">{notice}</p>}
  {loading?<p>Загрузка…</p>:<div className="table-shell target-table"><table className="data-table"><thead><tr><th>Дата</th>{metricKeys.map(k=><th key={k}>{labels[k]}</th>)}<th>CPM, ₸</th><th>CTR</th><th>CPC, ₸</th><th>Цена заявки, ₸</th></tr></thead><tbody>
   <tr className="target-total"><th>Итого</th>{metricKeys.map(k=><td key={k}>{cell(summary.sums,k)}</td>)}<td>{fmt(calc.cpm,2)}</td><td>{fmt(calc.ctr,2)}{calc.ctr!==null?'%':''}</td><td>{fmt(calc.cpc,2)}</td><td>{fmt(calc.cpl,2)}</td></tr>
   {dates.map(d=>{const r=rows.find(r=>r.date===d)||blankMetrics(),v=indicators(r);return <tr key={d} className={d===date?'target-selected':''}><th><button type="button" className="secondary compact" disabled={saving||d>today()} onClick={()=>select(d)}>{d.slice(8)}.{d.slice(5,7)}</button></th>{metricKeys.map(k=><td key={k}>{cell(r,k)}</td>)}<td>{fmt(v.cpm,2)}</td><td>{fmt(v.ctr,2)}{v.ctr!==null?'%':''}</td><td>{fmt(v.cpc,2)}</td><td>{fmt(v.cpl,2)}</td></tr>})}
  </tbody></table></div>}
  <p className="muted-note">CPM — цена 1 000 показов; CTR и CPC — по кликам на ссылку; цена заявки — расход / обращения. Бюджеты ₸ и $ вводятся независимо и не суммируются.</p>
 </section>
}
