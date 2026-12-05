import {useEffect,useMemo,useState} from 'react'
import {performanceChannelLabel,marginBasisLabel,performanceNote} from '../../../shared/business-performance.ts'
import type {PerformanceSnapshot,PerformanceChannel} from '../../../shared/business-performance.ts'
import {expenseGroupLabels} from '../../../shared/automatic-profit.ts'
import './business-performance.css'
const money=(n:number|null)=>n===null?'—':n.toLocaleString('ru-RU',{maximumFractionDigits:2})+' ₸'
const pct=(n:number|null)=>n===null?'—':n.toLocaleString('ru-RU',{maximumFractionDigits:1})+'%'
const num=(n:number)=>n.toLocaleString('ru-RU')
function Amount({label,value,sub}:{label:string;value:number|null;sub?:string}){
 return <div className="profit-metric"><span>{label}</span><strong>{money(value)}</strong>{sub&&<small>{sub}</small>}</div>
}
export function BusinessPerformanceWorkspace({startDate,endDate,channel}:{startDate:string;endDate:string;channel:PerformanceChannel}){
 const [data,setData]=useState<PerformanceSnapshot|null>(null),[loading,setLoading]=useState(false),[error,setError]=useState(''),[refresh,setRefresh]=useState(0),[query,setQuery]=useState(''),[sort,setSort]=useState('revenue'),[limit,setLimit]=useState(30),[exporting,setExporting]=useState(false)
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
 const auto=ready?.automaticProfit
 const parts=ready?[ready.historical,ready.retailHistorical,ready.estimated].filter(p=>p!==undefined):[]
 const cost=parts.reduce((n,p)=>n+p.cost,0),covered=parts.reduce((n,p)=>n+p.revenue,0),gross=covered-cost
 const missing=ready?Math.max(0,ready.orderRevenue-covered):0
 const incomplete=!!ready&&(ready.unallocatedOrders>0||ready.unknownQuantity>0||missing>0||ready.retainedOrders>0)
 const net=auto?.net??null
 const breakdown=ready?[
  {name:'Опт',quantity:ready.historical.quantity,revenue:ready.historical.revenue,cost:ready.historical.cost,profit:ready.historical.profit,margin:ready.historical.margin,estimated:false},
  {name:'Розница',quantity:(ready.retailHistorical?.quantity??0)+ready.estimated.quantity,revenue:(ready.retailHistorical?.revenue??0)+ready.estimated.revenue,cost:(ready.retailHistorical?.cost??0)+ready.estimated.cost,profit:(ready.retailHistorical?.profit??0)+ready.estimated.profit,margin:null,estimated:ready.estimated.quantity>0}
 ].filter(r=>channel==='all'||(channel==='retail'?r.name==='Розница':r.name==='Опт')):[]
 return <section className="business-performance profit-report">
  <header className="profit-report-header"><div><h3>Прибыльность</h3><small>{startDate.split('-').reverse().join('.')} — {endDate.split('-').reverse().join('.')} · {performanceChannelLabel(channel)}</small></div><div className="business-performance-actions"><button className="secondary compact" disabled={loading} type="button" onClick={()=>setRefresh(v=>v+1)}>Обновить</button><button className="secondary compact" disabled={!ready||exporting||loading} type="button" onClick={()=>void download('docx')}>Word</button><button className="secondary compact" disabled={!ready||exporting||loading} type="button" onClick={()=>void download('xlsx')}>Excel</button></div></header>
  {loading&&<p role="status">Загрузка…</p>}{error&&<p role="alert">{error}</p>}
  {ready&&!loading&&<>
   <div className="profit-headline">
    <div className="profit-main-result"><span>{auto?(net===null?'Прибыль по учтённым данным':'Расчётная чистая прибыль'):'Валовая прибыль'+(incomplete?' по известной себестоимости':'')}</span><strong className={(auto?auto.result:gross)<0?'profit-negative':''}>{money(auto?auto.result:gross)}</strong><small>{auto?net===null?'Неполный расчёт':('По данным системы'+(auto.estimated?' · себестоимость частично оценочная':'')):parts.some(p=>p.quantity>0)?'До расходов компании':'Нет оценённых продаж'}</small>{net!==null&&auto?.margin!==null&&auto?.margin!==undefined&&<div>Рентабельность <b>{pct(auto.margin)}</b></div>}</div>
    <div className="profit-metrics"><Amount label="Продажи" value={ready.orderRevenue} sub={num(ready.orderCount)+' заказов · по дате отправки'}/><Amount label={incomplete?'Известная себестоимость':'Себестоимость'} value={covered>0||!incomplete?cost:null} sub={ready.estimated.quantity?'Частично по каталогу':undefined}/><Amount label={incomplete?'Известная валовая прибыль':'Валовая прибыль'} value={covered>0||!incomplete?gross:null}/>{channel==='all'&&<Amount label="Учтённые расходы" value={auto?.expenseTotal??null} sub="Включая налоги"/>}</div>
   </div>
   {auto&&auto.issues.length>0&&<div className="profit-data-warning" role="status"><strong>Не все данные учтены</strong><span>{auto.issues.join(' · ')}{auto.missingRevenue>0?' · Продажи без расчёта: '+money(auto.missingRevenue):''}</span></div>}
   {!auto&&incomplete&&<div className="profit-data-warning"><span>Продажи без расчёта себестоимости: {money(missing)}</span></div>}
   {channel==='all'&&!auto&&<p role="status" className="profit-data-warning">Расчёт расходов недоступен.</p>}
   <div className="profit-report-columns">
    <section className="profit-panel"><h4>Продажи по каналам</h4><div className="profit-channel-list">{breakdown.map(r=><div className="profit-channel-row" key={r.name}><div><strong>{r.name}</strong><small>{num(r.quantity)} шт. с себестоимостью{r.estimated?' · оценка по каталогу':''}</small></div><div><span>Продажи</span><b>{money(r.revenue)}</b></div><div><span>Себестоимость</span><b>{money(r.cost)}</b></div><div><span>Прибыль</span><b>{money(r.profit)}</b></div><div><span>Маржа</span><b>{pct(r.revenue>0?r.profit/r.revenue*100:null)}</b></div></div>)}</div>{incomplete&&<small className="profit-panel-foot">Без расчёта: {money(missing)}{ready.retainedOrders?' · архив '+num(ready.retainedOrders)+' заказов':''}</small>}</section>
    {channel==='all'&&auto&&<section className="profit-panel"><h4>Расходы</h4><div className="profit-expense-list">{auto.expenseGroups.map(r=><div key={r.group}><span>{expenseGroupLabels[r.group]}</span><b>{money(r.amount)}</b></div>)}{!auto.expenseGroups.length&&<p className="profit-empty">Нет учтённых расходов</p>}<div className="profit-total"><strong>Всего</strong><strong>{money(auto.expenseTotal)}</strong></div></div>
     <details className="profit-more"><summary>Все статьи и другие суммы</summary>{auto.expenseLines.map((r,i)=><div className="business-performance-expense" key={i}><span>{r.category} · {r.article}{!r.included&&<small> · не включено в расчёт</small>}</span><b>{money(r.amount)}</b></div>)}<div className="business-performance-expense"><span>Цех · начислено за работу</span><b>{money(auto.workshop)}</b></div><div className="business-performance-expense"><span>Реклама · бюджет</span><b>{money(auto.adBudgetKzt)}</b></div></details>
    </section>}
   </div>
   <section className="profit-panel profit-models"><div className="business-performance-header"><h4>Прибыльность моделей</h4><label>Поиск <input value={query} type="search" placeholder="Название" onChange={e=>{setQuery(e.target.value);setLimit(30)}}/></label><label>Сортировка <select value={sort} onChange={e=>{setSort(e.target.value);setLimit(30)}}><option value="revenue">Продажи</option><option value="profit">Прибыль</option><option value="margin">Маржа</option></select></label></div>
   <div className="table-shell"><table className="data-table business-performance-table"><thead><tr><th>Модель</th><th>Канал и метод</th><th className="num">Шт.</th><th className="num">Продажи</th><th className="num">Себестоимость</th><th className="num">Валовая прибыль</th><th className="num">Маржа</th></tr></thead><tbody>{models.slice(0,limit).map(m=><tr key={JSON.stringify([m.name,m.channel,m.basis])}><td>{m.name}</td><td>{performanceChannelLabel(m.channel)}<small>{marginBasisLabel(m.basis)}</small></td><td className="num">{num(m.quantity)}</td><td className="num">{money(m.revenue)}</td><td className="num">{money(m.cost)}</td><td className="num">{money(m.profit)}</td><td className="num">{pct(m.margin)}</td></tr>)}{!models.length&&<tr><td colSpan={7}>Нет товаров за выбранный период.</td></tr>}</tbody></table></div>
   {models.length>limit&&<button className="secondary compact" type="button" onClick={()=>setLimit(n=>n+30)}>Показать ещё {Math.min(30,models.length-limit)}</button>}
   </section>
   <details className="profit-more profit-method"><summary>Как считается прибыль</summary><p>{performanceNote} Продажи относятся к дате полной отправки. Расходы берутся из ДДС и заказов; рекламный бюджет и начисления цеха отдельно не вычитаются. Для отдельных каналов общие расходы не распределяются.</p></details>
  </>}
 </section>
}
