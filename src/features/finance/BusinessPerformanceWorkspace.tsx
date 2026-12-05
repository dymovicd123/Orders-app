import {profitGroups} from '../../../shared/realized-profit.ts'
import {useEffect,useState} from 'react'
import {performanceChannelLabel,performanceNote} from '../../../shared/business-performance.ts'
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
 const [data,setData]=useState<PerformanceSnapshot|null>(null),[loading,setLoading]=useState(false),[error,setError]=useState(''),[refresh,setRefresh]=useState(0),[exporting,setExporting]=useState(false)
 useEffect(()=>{
  const ctrl=new AbortController();setData(null);setError('');setLoading(true)
  const params=new URLSearchParams({startDate,endDate,salesChannel:channel})
  void fetch('/api/reports/business-performance?'+params,{credentials:'same-origin',cache:'no-store',signal:ctrl.signal}).then(async r=>{const j=await r.json();if(!r.ok||!j.ok)throw Error(j.message||'Не удалось загрузить прибыльность.');if(!ctrl.signal.aborted)setData(j)}).catch(e=>{if(!ctrl.signal.aborted)setError(String(e.message||e))}).finally(()=>{if(!ctrl.signal.aborted)setLoading(false)})
  return ()=>ctrl.abort()
 },[startDate,endDate,channel,refresh])
 const ready=data&&data.startDate===startDate&&data.endDate===endDate&&data.channel===channel?data:null
 async function download(kind:'docx'|'xlsx'){
  if(!ready||exporting)return
  setExporting(true);setError('')
  try{const blob=kind==='xlsx'?new Blob([new Uint8Array((await import('../inventory/views/warehouseReportExcel')).buildBusinessPerformanceXlsx(ready,'summary'))],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}):await (await import('../inventory/views/warehouseReportDocument')).buildBusinessPerformanceDocx(ready,'summary')
   const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='Аналитика-прибыли-'+endDate+'.'+kind;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000)
  }catch(e){setError(e instanceof Error?e.message:'Не удалось выгрузить отчёт.')}finally{setExporting(false)}
 }
 const auto=ready?.automaticProfit
 const parts=ready?[ready.historical,ready.retailHistorical,ready.estimated].filter(p=>p!==undefined):[]
 const cost=parts.reduce((n,p)=>n+p.cost,0),covered=parts.reduce((n,p)=>n+p.revenue,0),gross=covered-cost
 const missing=ready?Math.abs(ready.orderRevenue-covered):0
 const incomplete=!!ready&&(ready.unallocatedOrders>0||ready.unknownQuantity>0||missing>0||ready.retainedOrders>0)
 const net=auto?.net??null
 const fallback=ready?[
  {name:'Опт',quantity:ready.historical.quantity,revenue:ready.historical.revenue,cost:ready.historical.cost,profit:ready.historical.profit,margin:ready.historical.margin,estimated:false},
  {name:'Розница',quantity:(ready.retailHistorical?.quantity??0)+ready.estimated.quantity,revenue:(ready.retailHistorical?.revenue??0)+ready.estimated.revenue,cost:(ready.retailHistorical?.cost??0)+ready.estimated.cost,profit:(ready.retailHistorical?.profit??0)+ready.estimated.profit,margin:null,estimated:ready.estimated.quantity>0}
 ].filter(r=>channel==='all'||(channel==='retail'?r.name==='Розница':r.name==='Опт')):[]
 const grouped=ready?.variants?profitGroups(ready.variants,r=>r.channel,r=>performanceChannelLabel(r.channel)):null
 const breakdown=ready?.channelSales?ready.channelSales.map(c=>{const g=grouped?.find(r=>r.key===c.channel);const cost=c.unallocatedRevenue>0||!g?null:g.cost;return {name:performanceChannelLabel(c.channel),quantity:g?.quantity??0,revenue:c.revenue,cost,profit:cost===null?null:g?.profit??null,margin:cost===null?null:g?.margin??null,estimated:g?.estimated??false}}):grouped?(['wholesale','retail'] as const).filter(c=>channel==='all'||channel===c).map(c=>{const g=grouped.find(r=>r.key===c);return {name:performanceChannelLabel(c),quantity:g?.quantity??0,revenue:g?.revenue??0,cost:g?g.cost:0,profit:g?g.profit:0,margin:g?.margin??null,estimated:g?.estimated??false}}):fallback
 return <section className="business-performance profit-report">
  <header className="profit-report-header"><div><h3>Прибыль за период</h3><small>{startDate.split('-').reverse().join('.')} — {endDate.split('-').reverse().join('.')} · {performanceChannelLabel(channel)}</small></div><div className="business-performance-actions"><button className="secondary compact" disabled={loading} type="button" onClick={()=>setRefresh(v=>v+1)}>Обновить</button><button className="secondary compact" disabled={!ready||exporting||loading} type="button" onClick={()=>void download('docx')}>Word</button><button className="secondary compact" disabled={!ready||exporting||loading} type="button" onClick={()=>void download('xlsx')}>Excel</button></div></header>
  {loading&&<p role="status">Загрузка…</p>}{error&&<p role="alert">{error}</p>}
  {ready&&!loading&&<>
   <div className="profit-headline">
    <div className="profit-main-result"><span>{auto?'Расчётная чистая прибыль':'Валовая прибыль'+(incomplete?' по известной себестоимости':'')}</span><strong className={(auto?(net??0):gross)<0?'profit-negative':''}>{money(auto?net:incomplete&&!parts.some(p=>p.quantity!==0||p.cost!==0||p.revenue!==0)?null:gross)}</strong><small>{auto?net===null?'Не установлена — данные неполные':('По данным системы'+(auto.estimated?' · себестоимость частично оценочная':'')):parts.some(p=>p.quantity!==0||p.cost!==0||p.revenue!==0)?'До расходов компании':'Нет оценённых продаж'}</small>{net!==null&&auto?.margin!==null&&auto?.margin!==undefined&&<div>Рентабельность <b>{pct(auto.margin)}</b></div>}</div>
    <div className="profit-metrics"><Amount label={ready.orderCohort?"Продажи по заказам":ready.unallocatedOrders||ready.retainedOrders?"Учтённая выручка":"Чистая выручка"} value={ready.orderRevenue} sub={num(ready.orderCount)+(ready.orderCohort?' заказов · по дате оформления':' заказов · реализация и возвраты')}/><Amount label={incomplete?'Известная себестоимость':'Себестоимость'} value={parts.some(p=>p.quantity!==0||p.cost!==0||p.revenue!==0)||!incomplete?cost:null} sub={(ready.realization?.estimatedEvents??ready.estimated.quantity)>0?'Частично оценка':undefined}/><Amount label={incomplete?'Известная валовая прибыль':'Валовая прибыль'} value={parts.some(p=>p.quantity!==0||p.cost!==0||p.revenue!==0)||!incomplete?gross:null}/>{channel==='all'&&<Amount label="Учтённые расходы" value={auto?.expenseTotal??null} sub="Включая налоги"/>}</div>
   </div>
   {auto&&auto.issues.length>0&&<div className="profit-data-warning" role="status"><strong>Неполный расчёт</strong><span>{auto.issues.join(' · ')}{auto.missingRevenue>0?' · Сумма без себестоимости: '+money(auto.missingRevenue):''}</span></div>}
   {!auto&&incomplete&&<div className="profit-data-warning"><span>Часть операций не удалось оценить.{missing>0?' Сумма без себестоимости: '+money(missing):''}</span></div>}
   {channel==='all'&&!auto&&<p role="status" className="profit-data-warning">Расчёт расходов недоступен.</p>}
   <div className="profit-report-columns">
    <section className="profit-panel"><h4>Продажи по каналам</h4><div className="profit-channel-list">{breakdown.map(r=><div className="profit-channel-row" key={r.name}><div><strong>{r.name}</strong><small>{num(r.quantity)} шт. по распределённым позициям{r.estimated?' · оценка':''}</small></div><div><span>Продажи</span><b>{money(r.revenue)}</b></div><div><span>Себестоимость</span><b>{money(r.cost)}</b></div><div><span>Прибыль</span><b>{money(r.profit)}</b></div><div><span>Маржа</span><b>{pct(r.profit!==null&&r.revenue>0?r.profit/r.revenue*100:null)}</b></div></div>)}</div>{incomplete&&<small className="profit-panel-foot">{missing>0?'Без себестоимости: '+money(missing):''}{ready.unallocatedOrders?' · неполная история: '+num(ready.unallocatedOrders)+' зак.':''}{ready.retainedOrders?' · архив: '+num(ready.retainedOrders)+' зак.':''}</small>}</section>
    {channel==='all'&&auto&&<section className="profit-panel"><h4>Расходы</h4><div className="profit-expense-list">{auto.expenseGroups.map(r=><div key={r.group}><span>{expenseGroupLabels[r.group]}</span><b>{money(r.amount)}</b></div>)}{!auto.expenseGroups.length&&<p className="profit-empty">Нет учтённых расходов</p>}<div className="profit-total"><strong>Всего</strong><strong>{money(auto.expenseTotal)}</strong></div></div>
     {ready.orderCohort&&<div className="profit-expense-list"><div><span>Закупка запасов (отдельно от прибыли)</span><b>{money(auto.stockPurchases??0)}</b></div><div><span>Расходы, требующие уточнения</span><b>{money(auto.unclassifiedExpenses??0)}</b></div><div><span>Комиссии пока не учитываются</span><b>—</b></div></div>}<details className="profit-more"><summary>Все статьи и другие суммы</summary>{auto.expenseLines.map((r,i)=><div className="business-performance-expense" key={i}><span>{r.category} · {r.article}{!r.included&&<small> · не включено в расчёт</small>}</span><b>{money(r.amount)}</b></div>)}<div className="business-performance-expense"><span>Цех · начислено за работу</span><b>{money(auto.workshop)}</b></div>{auto.advertising&&(auto.advertising.source!=='none'||auto.advertising.usdWithoutKztDays>0)&&<div className="profit-expense-list"><div><span>Таргет · в расчёте ({auto.advertising.source==='target'?'Таргет':auto.advertising.source==='dds'?'ДДС':'нет суммы'})</span><b>{money(auto.advertising.includedKzt)}</b></div><div><span>По Таргету</span><b>{money(auto.advertising.targetKzt)}</b></div><div><span>По ДДС</span><b>{money(auto.advertising.ddsKzt)}</b></div>{auto.advertising.differenceKzt!==null&&auto.advertising.differenceKzt!==0&&<div><span>Разница (Таргет − ДДС)</span><b>{money(auto.advertising.differenceKzt)}</b></div>}</div>}</details>
    </section>}
   </div>
   {ready.orderCohort&&<section className="profit-panel profit-adjustments"><h4>Операции периода</h4><div className="profit-adjustment-grid"><Amount label="Денежные возвраты" value={ready.orderCohort.cashRefunds}/><div><b>{ready.orderCohort.returnsCount}</b> возвратов · <b>{ready.orderCohort.exchangeCount}</b> обменов</div></div><small>Возврат денег не равен уменьшению стоимости заказа. Суммы заказов уже изменены возвратами и обменами. Повторное вычитание запрещено.</small></section>}{ready.realization&&<section className="profit-panel profit-adjustments"><h4>Возвраты и обмены</h4><div className="profit-adjustment-grid"><Amount label="Уменьшение выручки" value={ready.realization.returnsAmount}/><Amount label="Себестоимость возвращённых в запас товаров" value={ready.realization.restoredCost}/></div></section>}
   {auto&&net===null&&<details className="profit-more"><summary>Промежуточный расчёт по известной себестоимости</summary><div className="profit-expense-list"><div><span>Продажи с известной себестоимостью</span><b>{money(auto.coveredRevenue)}</b></div><div><span>Минус известная себестоимость</span><b>{money(auto.knownCost)}</b></div><div><span>Минус учтённые расходы</span><b>{money(auto.expenseTotal)}</b></div><div><span>Промежуточный результат (не чистая прибыль)</span><b>{money(auto.result)}</b></div></div></details>}<details className="profit-more profit-method"><summary>Как считается прибыль</summary><p>{performanceNote} {ready.orderCohort?'Продажи по дате оформления заказа, независимо от отправки. Суммы отражают текущий состав заказов. Точный исторический результат по датам возвратов и обменов требует сверки.':'Продажи по фактическим отправкам.'} Общие расходы не распределяются по моделям и каналам.</p></details>
  </>}
 </section>
}
