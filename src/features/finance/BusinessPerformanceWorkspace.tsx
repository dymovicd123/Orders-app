import {useEffect,useMemo,useState} from 'react'
import {performanceChannelLabel,marginBasisLabel,performanceNote} from '../../../shared/business-performance.ts'
import type {PerformanceSnapshot,PerformanceChannel,MarginPart} from '../../../shared/business-performance.ts'
import { ProfitClosingWorkspace } from './ProfitClosingWorkspace'
import './business-performance.css'
const money=(n:number|null)=>n===null?'—':n.toLocaleString('ru-RU',{maximumFractionDigits:2})+' ₸'
const pct=(n:number|null)=>n===null?'—':n.toLocaleString('ru-RU',{maximumFractionDigits:1})+'%'
const num=(n:number)=>n.toLocaleString('ru-RU')
function MarginCard({label,part}:{label:string;part:MarginPart}){
 return <div className="business-performance-card"><span>{label}</span><strong>{part.quantity?money(part.profit):'—'}</strong><small>{part.quantity?num(part.quantity)+' шт. · '+pct(part.margin):'Нет оценённых позиций'}</small><div><span>Стоимость продаж</span><b>{part.quantity?money(part.revenue):'—'}</b></div><div><span>Себестоимость</span><b>{part.quantity?money(part.cost):'—'}</b></div></div>
}
export function BusinessPerformanceWorkspace({startDate,endDate,channel}:{startDate:string;endDate:string;channel:PerformanceChannel}){
 const [view,setView]=useState<'overview'|'models'|'expenses'|'profit'>('overview'),[data,setData]=useState<PerformanceSnapshot|null>(null),[loading,setLoading]=useState(false),[error,setError]=useState(''),[refresh,setRefresh]=useState(0),[query,setQuery]=useState(''),[sort,setSort]=useState('revenue'),[limit,setLimit]=useState(30),[exporting,setExporting]=useState(false)
 useEffect(()=>{
  const ctrl=new AbortController();setData(null);setError('');setLoading(true);setLimit(30)
  const params=new URLSearchParams({startDate,endDate,salesChannel:channel})
  void fetch('/api/reports/business-performance?'+params,{credentials:'same-origin',cache:'no-store',signal:ctrl.signal}).then(async r=>{const j=await r.json();if(!r.ok||!j.ok)throw Error(j.message||'Не удалось загрузить прибыльность.');if(!ctrl.signal.aborted)setData(j)}).catch(e=>{if(!ctrl.signal.aborted)setError(String(e.message||e))}).finally(()=>{if(!ctrl.signal.aborted)setLoading(false)})
  return ()=>ctrl.abort()
 },[startDate,endDate,channel,refresh])
 const ready=data&&data.startDate===startDate&&data.endDate===endDate&&data.channel===channel?data:null
 const models=useMemo(()=>[...(ready?.models||[])].filter(m=>m.name.toLocaleLowerCase('ru').includes(query.trim().toLocaleLowerCase('ru'))).sort((a,b)=>sort==='profit'?(b.profit??-Infinity)-(a.profit??-Infinity):sort==='margin'?(b.margin??-Infinity)-(a.margin??-Infinity):b.revenue-a.revenue),[ready,query,sort])
 async function download(kind:'docx'|'xlsx'){
  if(!ready||exporting)return
  setExporting(true);setError('')
  try{const blob=kind==='xlsx'?new Blob([new Uint8Array((await import('../inventory/views/warehouseReportExcel')).buildBusinessPerformanceXlsx(ready))],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}):await (await import('../inventory/views/warehouseReportDocument')).buildBusinessPerformanceDocx(ready)
   const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='Аналитика-прибыли-'+endDate+'.'+kind;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000)
  }catch(e){setError(e instanceof Error?e.message:'Не удалось выгрузить отчёт.')}finally{setExporting(false)}
 }
 return <section className="business-performance"><header className="business-performance-title"><div><h3>Прибыльность и расходы</h3><p>Себестоимость, валовая прибыль и расходы бизнеса. {startDate.split('-').reverse().join('.')} — {endDate.split('-').reverse().join('.')}</p></div></header>
 <nav className="business-performance-nav" aria-label="Разделы прибыльности">{([['overview','Обзор'],['models','По моделям'],['expenses','Расходы'],['profit','Чистая прибыль']] as const).map(([key,label])=><button type="button" key={key} className={'secondary compact'+(view===key?' is-active':'')} aria-pressed={view===key} onClick={()=>setView(key)}>{label}</button>)}</nav>
 <p className="business-performance-note">Сводка показывает движение денег; здесь — результат реализации. Подтверждённые и оценочные суммы разделены.</p>
  {loading&&<p role="status">Загрузка…</p>}{error&&<p role="alert">{error}</p>}
  {view!=='profit'&&<div className="business-performance-actions"><button className="secondary compact" disabled={loading} type="button" onClick={()=>setRefresh(v=>v+1)}>Обновить</button><button className="secondary compact" disabled={!ready||exporting||loading} type="button" onClick={()=>void download('docx')}>Word</button><button className="secondary compact" disabled={!ready||exporting||loading} type="button" onClick={()=>void download('xlsx')}>Excel</button></div>}
  {ready&&!loading&&<>
   {view==='overview'&&<>
   <div className="business-performance-grid">
    <div className="business-performance-card"><span>Продажи · полностью отправленные заказы</span><strong>{money(ready.orderRevenue)}</strong><small>{num(ready.orderCount)} заказов · по дате оформления</small><div><span>Без распределения по моделям</span><b>{money(ready.unallocatedRevenue)}</b></div><small>{ready.unallocatedOrders} заказов требуют проверки расчёта</small></div>
    {channel!=='retail'&&<MarginCard label="Валовая прибыль опта · подтверждённая часть" part={ready.historical}/>}
    {channel!=='wholesale'&&ready.retailHistorical&&ready.retailHistorical.quantity>0&&<MarginCard label="Валовая прибыль розницы · себестоимость при выдаче" part={ready.retailHistorical}/>}
    {channel!=='wholesale'&&<MarginCard label="Валовая прибыль розницы · оценка" part={ready.estimated}/>}
    <div className="business-performance-card"><span>Продажи с неизвестной себестоимостью</span><strong>{money(ready.unknownRevenue)}</strong><small>{num(ready.unknownQuantity)} шт. с известной стоимостью продаж</small><div><span>Архив без товарной детализации (все статусы)</span><b>{money(ready.retainedRevenue)}</b></div><small>{ready.retainedOrders} заказов, отдельно от отправленных</small></div>
   </div>
   <details className="business-performance-method"><summary>Как считается прибыльность</summary><p>{performanceNote}</p></details></>}
   {view==='models'&&<><div className="business-performance-header"><h4>Прибыльность моделей</h4><label>Поиск <input value={query} type="search" placeholder="Название" onChange={e=>{setQuery(e.target.value);setLimit(30)}}/></label><label>Сортировка <select value={sort} onChange={e=>{setSort(e.target.value);setLimit(30)}}><option value="revenue">Стоимость продаж</option><option value="profit">Валовая прибыль</option><option value="margin">Маржинальность</option></select></label></div>
   <div className="table-shell"><table className="data-table business-performance-table"><thead><tr><th>Модель</th><th>Канал и метод</th><th className="num">Шт.</th><th className="num">Продажи</th><th className="num">Себестоимость</th><th className="num">Валовая прибыль</th><th className="num">Маржа</th></tr></thead><tbody>{models.slice(0,limit).map(m=><tr key={JSON.stringify([m.name,m.channel,m.basis])}><td>{m.name}</td><td>{performanceChannelLabel(m.channel)}<small>{marginBasisLabel(m.basis)}</small></td><td className="num">{num(m.quantity)}</td><td className="num">{money(m.revenue)}</td><td className="num">{money(m.cost)}</td><td className="num">{money(m.profit)}</td><td className="num">{pct(m.margin)}</td></tr>)}{!models.length&&<tr><td colSpan={7}>Нет оценённых позиций по выбранным условиям.</td></tr>}</tbody></table></div>
   {models.length>limit&&<button className="secondary compact" type="button" onClick={()=>setLimit(n=>n+30)}>Показать ещё {Math.min(30,models.length-limit)}</button>}
   </>}
   {view==='expenses'&&<><div className="business-performance-header"><h4>Общие расходы и обязательства компании</h4><small>Не распределяются по каналам продаж</small></div>
   <div className="business-performance-grid">
    <div className="business-performance-card"><span>Расходы ДДС по журналу</span><strong>{money(ready.expenses.dds.reduce((n,r)=>n+r.amount,0))}</strong><small>За вычетом отмен расходов</small></div>
    <div className="business-performance-card"><span>Цех · начислено за работу</span><strong>{money(ready.expenses.workshop.charged)}</strong><small>Без ручных изменений долга</small><div><span>Выплачено за вычетом отмен</span><b>{money(ready.expenses.workshop.paid)}</b></div><small>Записей готовности без цены за период: {ready.expenses.workshop.unpriced}</small></div>
    <div className="business-performance-card"><span>Реклама · внесённый бюджет</span>{ready.expenses.target.length?ready.expenses.target.map(r=><div key={r.type}><span>{r.type==='messages'?'Основная':r.type==='traffic'?'Переход':r.type} · {r.days} дн.</span><b>{r.kztMinor===null?'—':money(r.kztMinor/100)}{r.usdMinor===null?'':' · '+(r.usdMinor/100).toLocaleString('ru-RU')+' $'}</b></div>):<strong>—</strong>}<small>Не подтверждённые оплаты; валюты не складываются.</small></div>
   </div>
   <details className="business-performance-method"><summary>Статьи ДДС ({ready.expenses.dds.length})</summary>{ready.expenses.dds.map(r=><div className="business-performance-expense" key={JSON.stringify([r.category,r.article])}><span>{r.category} · {r.article}</span><b>{money(r.amount)}</b></div>)}</details>
   </>}
  </>}
  {view==='profit'&&(channel==='all'?<ProfitClosingWorkspace key={startDate+':'+endDate} startDate={startDate} endDate={endDate}/>:<p className="business-performance-unavailable">Для чистой прибыли компании выберите «Все продажи». Общие расходы не распределяются по каналам.</p>)}
 </section>
}
