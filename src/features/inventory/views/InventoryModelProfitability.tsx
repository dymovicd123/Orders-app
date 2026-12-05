import {useEffect,useMemo,useState} from 'react'
import type {PerformanceChannel,PerformanceSnapshot,ProfitVariant} from '../../../../shared/business-performance.ts'
import {performanceChannelLabel} from '../../../../shared/business-performance.ts'
import {profitGroups,profitGroupEvidence,profitExecutionKey,profitExecutionName,type ProfitGroup} from '../../../../shared/realized-profit.ts'
import '../../finance/business-performance.css'

const money=(n:number|null)=>n===null?'—':n.toLocaleString('ru-RU',{maximumFractionDigits:2})+' ₸'
const pct=(n:number|null)=>n===null?'—':n.toLocaleString('ru-RU',{maximumFractionDigits:1})+'%'
const dateNow=()=>new Date(Date.now()+5*3600000).toISOString().slice(0,10)
const label=(s:string)=>s||'Не указано'
function Totals({g}:{g:ProfitGroup}){
 const e=profitGroupEvidence(g)
 return <div className="model-profit-values"><div><span>Шт.</span><b>{g.quantity}</b></div><div><span>Выручка</span><b>{money(g.revenue)}</b></div><div><span>{e.partial?'Известная себестоимость':'Себестоимость'}</span><b>{money(e.cost)}</b></div><div><span>{e.partial?'Известная прибыль':'Прибыль'}</span><b className={e.profit!==null&&e.profit<0?'profit-negative':''}>{money(e.profit)}</b></div><div><span>Маржа</span><b>{pct(e.margin)}</b>{e.missing>0&&<small>Без оценки: {money(e.missing)}</small>}</div></div>
}
function ModelDetail({model}:{model:ProfitGroup}){
 const [opened,setOpened]=useState(false)
 const executions=useMemo(()=>profitGroups(model.rows,profitExecutionKey,profitExecutionName),[model])
 return <details className="model-profit-model" onToggle={e=>setOpened(e.currentTarget.open)}>
  <summary><div className="model-profit-name"><strong>{model.name}</strong><small>{model.unknown?'Не вся себестоимость известна':model.estimated?'Частично оценка':''}</small></div><Totals g={model}/><span aria-hidden="true">⌄</span></summary>
  {opened&&<div className="model-profit-executions">{executions.map(g=><Execution key={g.key} group={g}/>)}</div>}
 </details>
}
function Execution({group}:{group:ProfitGroup}){
 const [opened,setOpened]=useState(false)
 const colors=useMemo(()=>profitGroups(group.rows,r=>r.color,r=>label(r.color)),[group])
 return <details className="model-profit-execution" onToggle={e=>setOpened(e.currentTarget.open)}><summary><strong>{group.name}</strong><Totals g={group}/><span aria-hidden="true">⌄</span></summary>
  {opened&&colors.map(c=><section className="model-profit-color" key={c.key}><header><strong>{c.name}</strong><Totals g={c}/></header><div className="model-profit-sizes">{profitGroups(c.rows,r=>r.variantKey,r=>label(r.size)).map(v=><Size key={v.key} group={v}/>)}</div></section>)}
 </details>
}
function Size({group:g}:{group:ProfitGroup}){
 const e=profitGroupEvidence(g)
 return <details className="model-profit-size"><summary><strong>Размер {g.name}</strong><span>{g.quantity} шт.</span><b className={e.profit!==null&&e.profit<0?'profit-negative':''}>{money(e.profit)}{e.partial&&e.profit!==null?' *':''}</b><small>Маржа {pct(e.margin)}</small></summary><div><span>Выручка <b>{money(g.revenue)}</b></span><span>{e.partial?'Известная себестоимость':'Себестоимость'} <b>{money(e.cost)}</b></span>{profitGroups(g.rows,r=>r.channel,r=>performanceChannelLabel(r.channel)).map(c=><span key={c.key}>{c.name} <b>{money(c.profit)}</b></span>)}{g.unknown&&<small>Не вся себестоимость известна</small>}{g.estimated&&<small>Частично оценка</small>}</div></details>
}
export function InventoryModelProfitability(){
 const today=dateNow()
 const [startDate,setStartDate]=useState(today.slice(0,7)+'-01'),[endDate,setEndDate]=useState(today),[channel,setChannel]=useState<PerformanceChannel>('all')
 const [data,setData]=useState<PerformanceSnapshot|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(false),[refresh,setRefresh]=useState(0),[query,setQuery]=useState(''),[sort,setSort]=useState('profit'),[limit,setLimit]=useState(30),[exporting,setExporting]=useState(false)
 useEffect(()=>{
  const ctrl=new AbortController();setError('');setData(null);setLimit(30)
  if(!startDate||!endDate||startDate>endDate){setLoading(false);return}
  setLoading(true)
  void fetch('/api/reports/business-performance?'+new URLSearchParams({startDate,endDate,salesChannel:channel}),{credentials:'same-origin',cache:'no-store',signal:ctrl.signal})
   .then(async r=>{const j=await r.json();if(!r.ok||!j.ok)throw Error(j.message||'Не удалось загрузить отчёт');if(!ctrl.signal.aborted)setData(j)})
   .catch(e=>{if(!ctrl.signal.aborted)setError(String(e.message||e))}).finally(()=>{if(!ctrl.signal.aborted)setLoading(false)})
  return ()=>ctrl.abort()
 },[startDate,endDate,channel,refresh])
 const rows=useMemo<ProfitVariant[]>(()=>data?.variants||[],[data])
 const filtered=useMemo(()=>rows.filter(r=>r.name.toLocaleLowerCase('ru').includes(query.trim().toLocaleLowerCase('ru'))),[rows,query])
 const groups=useMemo(()=>profitGroups(filtered,r=>r.modelKey,r=>r.name).sort((a,b)=>sort==='profit'?(profitGroupEvidence(b).profit??-Infinity)-(profitGroupEvidence(a).profit??-Infinity):sort==='margin'?(b.margin??-Infinity)-(a.margin??-Infinity):sort==='quantity'?b.quantity-a.quantity:b.revenue-a.revenue),[filtered,sort])
 const total=useMemo(()=>profitGroups(rows,()=> 'all',()=> 'Всего')[0],[rows])
 async function download(kind:'xlsx'|'docx'){
  if(!data||exporting)return
  setExporting(true);setError('')
  try{const blob=kind==='xlsx'?new Blob([new Uint8Array((await import('./warehouseReportExcel')).buildBusinessPerformanceXlsx(data,'models'))],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}):await (await import('./warehouseReportDocument')).buildBusinessPerformanceDocx(data,'models')
   const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='Прибыльность-моделей-'+endDate+'.'+kind;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000)
  }catch(e){setError(String(e instanceof Error?e.message:e))}finally{setExporting(false)}
 }
 return <section className="model-profit-page">
  <header className="profit-report-header"><div><h3>Прибыльность моделей</h3><small>Валовая прибыль по заказам независимо от отправки</small></div><div className="business-performance-actions"><button className="secondary compact" type="button" disabled={loading||exporting||!data} onClick={()=>void download('docx')}>Word</button><button className="secondary compact" type="button" disabled={loading||exporting||!data} onClick={()=>void download('xlsx')}>Excel</button><button className="secondary compact" type="button" disabled={loading} onClick={()=>setRefresh(n=>n+1)}>Обновить</button></div></header>
  <div className="model-profit-controls"><label>С <input type="date" value={startDate} max={endDate} onChange={e=>setStartDate(e.target.value)}/></label><label>По <input type="date" value={endDate} min={startDate} max={today} onChange={e=>setEndDate(e.target.value)}/></label><label>Продажи <select value={channel} onChange={e=>setChannel(e.target.value as PerformanceChannel)}><option value="all">Все</option><option value="retail">Розница</option><option value="wholesale">Опт</option></select></label><label>Поиск <input type="search" placeholder="Название" value={query} onChange={e=>{setQuery(e.target.value);setLimit(30)}}/></label><label>Сортировка <select value={sort} onChange={e=>{setSort(e.target.value);setLimit(30)}}><option value="profit">По известной прибыли</option><option value="revenue">По выручке</option><option value="margin">По марже</option><option value="quantity">По количеству</option></select></label></div>
  {error&&<p role="alert">{error}</p>}{loading&&<p role="status">Загрузка…</p>}
  {data&&!loading&&<>{(data.unallocatedOrders>0||data.unknownQuantity>0||data.retainedOrders>0)&&<p className="profit-data-warning">Неполный расчёт: {data.unallocatedOrders?'заказов без полной истории — '+data.unallocatedOrders+'. ':''}{data.unknownQuantity?'Есть товары без себестоимости. Показана известная часть прибыли, знак * обозначает неполный расчёт. ':''}{data.retainedOrders?'Есть архив без детализации.':''}</p>}
   {total&&<div className="model-profit-total"><strong>Распределено по моделям</strong><Totals g={total}/></div>}
   <div className="model-profit-list">{groups.slice(0,limit).map(g=><ModelDetail key={g.key} model={g}/>)}</div>
   {!groups.length&&<p className="profit-empty">Нет товаров по выбранным условиям.</p>}{groups.length>limit&&<button type="button" className="secondary compact" onClick={()=>setLimit(n=>n+30)}>Показать ещё {Math.min(30,groups.length-limit)}</button>}
  </>}
 </section>
}
