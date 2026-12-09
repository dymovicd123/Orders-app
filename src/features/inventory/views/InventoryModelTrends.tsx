import {useEffect,useMemo,useState} from 'react'
import {modelTrends,trendChannelLabel} from '../../../../shared/warehouse-model-trends.ts'
import type {TrendResponse,TrendChannel} from '../../../../shared/warehouse-model-trends.ts'
const fmt=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:1})
const qty=(n:number)=>fmt.format(n)
const money=(n:number)=>new Intl.NumberFormat('ru-RU',{maximumFractionDigits:0}).format(n)+' ₸'
const signed=(n:number)=>n>0?'+'+qty(n):qty(n)
const percent=(n:number|null)=>n===null?'—':signed(n)+'%'
const date=(s:string)=>s.split('-').reverse().join('.')
export function InventoryModelTrends({active}:{active:boolean}){
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Almaty',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())
 const [comparison,setComparison]=useState<'calendar'|'rolling'>('calendar'),[month,setMonth]=useState(today.slice(0,7))
 const [days,setDays]=useState<30|60|90>(30),[channel,setChannel]=useState<TrendChannel>('all')
 const [source,setSource]=useState('all'),[category,setCategory]=useState('all'),[data,setData]=useState<TrendResponse|null>(null),[loading,setLoading]=useState(false),[error,setError]=useState('')
 const [sort,setSort]=useState('current'),[query,setQuery]=useState(''),[filter,setFilter]=useState('all'),[limit,setLimit]=useState(30),[picked,setPicked]=useState<string|null>(null),[refresh,setRefresh]=useState(0),[exporting,setExporting]=useState(false)
 useEffect(()=>{
  if(!active)return
  const ctrl=new AbortController()
  setLoading(true);setData(null);setError('');setPicked(null);setLimit(30)
  const params=new URLSearchParams({mode:'trends',days:String(days),channel,scope:'orders'})
  if(comparison==='calendar')params.set('month',month)
  void fetch('/api/reports/warehouse-demand?'+params,{signal:ctrl.signal,credentials:'same-origin',cache:'no-store'}).then(async r=>{const j=await r.json();if(!r.ok||!j.ok)throw Error(j.message||'Не удалось загрузить динамику.');if(!ctrl.signal.aborted)setData(j)}).catch(e=>{if(!ctrl.signal.aborted)setError(String(e.message||e))}).finally(()=>{if(!ctrl.signal.aborted)setLoading(false)})
  return ()=>ctrl.abort()
 },[active,days,channel,refresh,comparison,month])
 const analysis=useMemo(()=>data?modelTrends(data,{source,category}):null,[data,source,category])
 const shown=useMemo(()=>{const rows=(analysis?.models||[]).filter(m=>m.name.toLocaleLowerCase('ru').includes(query.trim().toLocaleLowerCase('ru'))&&(filter==='all'||(filter==='up'?m.delta>0:filter==='down'?m.delta<0:m.current.sold===0)));return [...rows].sort((a,b)=>sort==='growth'?b.delta-a.delta:sort==='decline'?a.delta-b.delta:sort==='revenue'?b.current.revenue-a.current.revenue:b.current.sold-a.current.sold||b.previous.sold-a.previous.sold||a.name.localeCompare(b.name,'ru'))},[analysis,query,filter,sort])
 const max=Math.max(1,...(analysis?.models||[]).map(m=>Math.max(m.current.sold,m.previous.sold)))
 function resetList(){setLimit(30);setPicked(null)}
 async function download(kind:'xlsx'|'docx'){
  if(!data||loading||exporting)return
  setExporting(true);setError('')
  try{
   const args={data,choice:{source,category}}
   const blob=kind==='xlsx'?new Blob([new Uint8Array((await import('./warehouseReportExcel')).buildModelTrendsXlsx(args))],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}):await (await import('./warehouseReportDocument')).buildModelTrendsDocx(args)
   const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='Динамика-моделей-'+data.current.end+'.'+kind;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000)
  }catch(e){setError(e instanceof Error?e.message:'Не удалось подготовить отчёт.')}finally{setExporting(false)}
 }
 return <section className="demand-page model-trend-page" aria-label="Динамика моделей">
  <header className="demand-top"><div><span className="demand-eyebrow">СТАТИСТИКА ТОВАРОВ</span><h2>Динамика моделей</h2><p>Сравнение количества заказанных товаров и текущей суммы продаж по равным периодам.</p></div><div className="demand-top-actions"><button type="button" className="demand-download" disabled={!data||loading||exporting} onClick={()=>void download('docx')}>Отчёт Word</button><button type="button" className="demand-refresh" disabled={!data||loading||exporting} onClick={()=>void download('xlsx')}>Отчёт Excel</button><button type="button" className="demand-refresh" disabled={loading} onClick={()=>setRefresh(v=>v+1)}>Обновить</button></div></header>
  <div className="trend-filters">
   <div><small>Сравнение</small><div className="coverage-switch"><button type="button" aria-pressed={comparison==='calendar'} className={comparison==='calendar'?'is-active':''} onClick={()=>setComparison('calendar')}>По месяцам</button><button type="button" aria-pressed={comparison==='rolling'} className={comparison==='rolling'?'is-active':''} onClick={()=>setComparison('rolling')}>По дням</button></div>{comparison==='calendar'?<label>Месяц<input type="month" value={month} max={today.slice(0,7)} onChange={e=>{if(e.target.value)setMonth(e.target.value)}}/></label>:<div className="coverage-switch">{([30,60,90] as const).map(n=><button key={n} type="button" aria-pressed={n===days} className={n===days?'is-active':''} onClick={()=>setDays(n)}>{n} дней</button>)}</div>}</div>
   <div><small>Канал</small><div className="coverage-switch">{(['all','retail','wholesale'] as const).map(c=><button key={c} type="button" aria-pressed={c===channel} className={c===channel?'is-active':''} onClick={()=>setChannel(c)}>{trendChannelLabel(c)}</button>)}</div></div>
   <details className="trend-extra"><summary>Дополнительные фильтры</summary><div>   <label>Источник<select value={source} onChange={e=>{setSource(e.target.value);resetList()}}><option value="all">Все источники</option><option value="warehouse">Склад</option><option value="boutique">Бутик</option><option value="workshop">Цех</option></select></label>
   <label>Категория<select value={category} onChange={e=>{setCategory(e.target.value);resetList()}}><option value="all">Все категории</option><option value="adult">Взрослые</option><option value="child">Детские</option><option value="unknown">Не указана</option></select></label></div></details>
  </div>
  {loading&&<p className="demand-notice" role="status">Загружаем данные…</p>}{error&&<p className="demand-notice" role="alert">{error}</p>}
  {data&&analysis&&!loading&&<>
   <div className="trend-periods"><span><i className="trend-previous-dot"/>Предыдущий: {date(data.previous.start)} — {date(data.previous.end)}</span><span><i className="trend-current-dot"/>Текущий: {date(data.current.start)} — {date(data.current.end)}</span></div>
   {analysis.missing&&<p className="demand-notice">Часть старых заказов без товаров. Сравнение неполное.</p>}
   <div className="demand-kpis">
    <div><small>Заказано товаров</small><strong>{qty(analysis.current.sold)} шт.</strong><small>Было {qty(analysis.previous.sold)} · {signed(analysis.delta)} шт.</small></div>
    <div><small>Изменение количества</small><strong className={analysis.delta>0?'trend-positive':analysis.delta<0?'trend-negative':''}>{percent(analysis.percent)}</strong><small>{analysis.missing?'Нет полного состава заказов':analysis.previous.sold===0?'Нет базы для процента':'К предыдущему периоду'}</small></div>
    <div><small>{source==='all'&&category==='all'?'Сумма продаж':'Стоимость выбранных товаров'}</small><strong>{analysis.current.moneyKnown?money(analysis.current.revenue):'—'}</strong><small>Было {analysis.previous.moneyKnown?money(analysis.previous.revenue):'—'}</small></div>
    <div><small>Динамика моделей</small><strong>{analysis.up} ↑ / {analysis.down} ↓ / {analysis.models.filter(m=>m.current.sold>0||m.previous.sold>0).length-analysis.up-analysis.down} =</strong><small>Рост / снижение / без изменений</small></div>
   </div>
   {!!(analysis.current.unallocatedOrders||analysis.previous.unallocatedOrders)&&<p className="demand-notice">В общей сумме учтены продажи, которые нельзя точно распределить по моделям. Текущий период: {money(analysis.current.unallocated)} ({analysis.current.unallocatedOrders} зак.); предыдущий: {money(analysis.previous.unallocated)} ({analysis.previous.unallocatedOrders} зак.).</p>}
   <div className="trend-controls"><label>Найти модель<input type="search" value={query} placeholder="Название" onChange={e=>{setQuery(e.target.value);resetList()}}/></label><label>Показать<select value={filter} onChange={e=>{setFilter(e.target.value);resetList()}}><option value="all">Все модели</option><option value="up">Рост</option><option value="down">Снижение</option><option value="zero">Нет заказов сейчас</option></select></label><label>Сортировка<select value={sort} onChange={e=>{setSort(e.target.value);resetList()}}><option value="current">По текущему количеству</option><option value="growth">По росту, шт.</option><option value="decline">По снижению, шт.</option><option value="revenue">По сумме продаж</option></select></label></div>
   <div className="trend-list"><div className="trend-list-head"><strong>Модели · было / стало</strong><small>{shown.length} из {analysis.models.length}</small></div>
    {shown.slice(0,limit).map(m=><article key={m.key} className="trend-model"><button type="button" className="trend-model-main" aria-expanded={picked===m.key} onClick={()=>setPicked(picked===m.key?null:m.key)}><span className="trend-name"><strong>{m.name}</strong><small>{m.status}</small></span><span className="trend-pair"><span><small>Было</small><i className="trend-previous-bar" style={{width:m.previous.sold/max*100+'%'}}/><b>{qty(m.previous.sold)}</b></span><span><small>Стало</small><i className="trend-current-bar" style={{width:m.current.sold/max*100+'%'}}/><b>{qty(m.current.sold)}</b></span></span><span className={'trend-delta '+(m.delta>0?'trend-positive':m.delta<0?'trend-negative':'')}><strong>{signed(m.delta)} шт.</strong><small>{percent(m.percent)}</small></span><span aria-hidden="true">{picked===m.key?'⌃':'⌄'}</span></button>
      {picked===m.key&&<div className="trend-detail"><span>Показатель</span><b>Предыдущий</b><b>Текущий</b>{[['Заказано товаров',qty(m.previous.sold),qty(m.current.sold)],['Возвраты по модели',qty(m.previous.returned),qty(m.current.returned)],['Продажи по модели',m.previous.moneyKnown?money(m.previous.revenue):'—',m.current.moneyKnown?money(m.current.revenue):'—'],['Товаров с распределённой суммой',qty(m.previous.priced),qty(m.current.priced)],['Средняя цена',m.previous.priced?money(m.previous.revenue/m.previous.priced):'—',m.current.priced?money(m.current.revenue/m.current.priced):'—']].map(r=><div className="trend-detail-row" key={r[0]}>{r.map((v,i)=><span key={i}>{v}</span>)}</div>)}</div>}
    </article>)}
    {!shown.length&&<p className="demand-empty">Нет моделей по выбранным условиям.</p>}
   </div>
   {shown.length>limit&&<button type="button" className="secondary" onClick={()=>setLimit(v=>v+30)}>Показать ещё {Math.min(30,shown.length-limit)}</button>}
   <details className="trend-method"><summary>Как считается</summary><p>Количество — первоначально заказанные товары. Сумма продаж — текущая стоимость заказов с учётом изменений и возвратов, как на инфопанели. При фильтре источника или категории учитываются только суммы выбранных товаров. Возвраты в штуках показаны отдельно. Если модели не было в наличии, снижение заказов не обязательно означает снижение спроса.</p>{!!((data.currentQuality?.fallbackOrders??0)+(data.previousQuality?.fallbackOrders??0))&&<p>Для части старых заказов использован сохранённый состав.</p>}</details>
  </>}
 </section>
}
