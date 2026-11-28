import { useEffect, useMemo, useState } from 'react'
import './inventory-stock-coverage.css'

type Row = {
  variantId:number; productId:number|null; product:string; gender:string|null; color:string|null; material:string|null; length:string|null; size:string|null;
  active:number; stockRows:number; physical:number|null; reserved:number|null; activeReserved:number; issued:number;
  free:number|null; rate:number|null; daysLeft:number|null; risk:string
}
type Coverage = {
  ok:boolean; message?:string; source:string; days:number; start:string; end:string; reserveModel:boolean;
  gaps:{unjournaledLines:number;unidentifiedDispatches:number;unidentifiedStock:number}|null; rows:Row[]
}
const labels:Record<string,string>={empty:'Нет свободных',low:'Риск дефицита',ok:'Есть запас',check:'Проверить учёт',archived:'Архивный SKU','no-evidence':'Нет записанных выдач'}
const priority:Record<string,number>={empty:0,low:1,check:2,ok:3,'no-evidence':4,archived:5}
const fmt=(n:number|null,digits=0)=>n===null?'—':n.toLocaleString('ru-RU',{maximumFractionDigits:digits})
export function InventoryStockCoverage({active}:{active:boolean}) {
  const [source,setSource]=useState('warehouse'),[days,setDays]=useState(30),[query,setQuery]=useState('')
  const [filter,setFilter]=useState('all'),[refresh,setRefresh]=useState(0),[limit,setLimit]=useState(50)
  const [data,setData]=useState<Coverage|null>(null),[loading,setLoading]=useState(false),[error,setError]=useState('')
  useEffect(()=>{
    if(!active)return
    const ctrl=new AbortController();setData(null);setLoading(true);setError('');setLimit(50)
    const params=new URLSearchParams({mode:'coverage',source,days:String(days)})
    void fetch('/api/reports/warehouse-demand?'+params,{credentials:'same-origin',cache:'no-store',signal:ctrl.signal})
      .then(async r=>{const j=await r.json() as Coverage;if(!r.ok||!j.ok)throw Error(j.message||'Не удалось загрузить запасы.');return j})
      .then(j=>{if(!ctrl.signal.aborted)setData(j)})
      .catch(e=>{if(!ctrl.signal.aborted)setError(e instanceof Error?e.message:'Ошибка загрузки.')})
      .finally(()=>{if(!ctrl.signal.aborted)setLoading(false)})
    return ()=>ctrl.abort()
  },[active,source,days,refresh])
  const rows=data?.rows||[]
  const shown=useMemo(()=>rows.filter(r=>{
    const matches=filter==='all'||(filter==='risk'&&['empty','low'].includes(r.risk))||filter===r.risk
    return matches&&[r.product,r.color,r.size,r.gender,r.material,r.length].join(' ').toLocaleLowerCase('ru').includes(query.trim().toLocaleLowerCase('ru'))
  }).sort((a,b)=>(priority[a.risk]??9)-(priority[b.risk]??9)||(a.daysLeft??Infinity)-(b.daysLeft??Infinity)||b.issued-a.issued||a.product.localeCompare(b.product,'ru')),[rows,query,filter])
  const risks=rows.filter(r=>['empty','low'].includes(r.risk)).length
  const check=rows.filter(r=>r.risk==='check').length
  const evidence=rows.filter(r=>r.issued>0).length
  const gaps=data?.gaps
  return <section className="demand-page stock-coverage" aria-label="Запасы и дефицит">
    <header className="demand-top"><div><span className="demand-eyebrow">УПРАВЛЕНИЕ ЗАПАСАМИ</span><h2>Запасы и риск дефицита</h2><p>Текущий остаток по вариантам и ориентировочная скорость зарегистрированных выдач.</p></div><button type="button" className="demand-refresh" disabled={loading} onClick={()=>setRefresh(x=>x+1)}>Обновить</button></header>
    <div className="coverage-controls">
      <label>Точка<select value={source} onChange={e=>setSource(e.target.value)}><option value="warehouse">Склад</option><option value="boutique">Бутик</option></select></label>
      <label>Период выдач<select value={days} onChange={e=>setDays(Number(e.target.value))}>{[30,60,90].map(n=><option value={n} key={n}>{n} дней</option>)}</select></label>
      <label>Показать<select value={filter} onChange={e=>{setFilter(e.target.value);setLimit(50)}}><option value="all">Все позиции</option><option value="risk">Риск дефицита</option>{Object.entries(labels).map(([key,label])=><option value={key} key={key}>{label}</option>)}</select></label>
      <label>Поиск<input value={query} onChange={e=>{setQuery(e.target.value);setLimit(50)}} placeholder="Модель, цвет, размер"/></label>
    </div>
    {loading&&<p className="demand-notice" role="status">Загрузка запасов…</p>}
    {error&&<p className="demand-notice" role="alert">{error}</p>}
    {data&&<>
      <div className="coverage-summary">
        <div><span>Позиции с риском</span><strong>{risks}</strong></div>
        <div><span>Нужно сверить остаток / резерв</span><strong>{check}</strong></div>
        <div><span>Варианты с зарегистрированными выдачами</span><strong>{evidence}</strong></div>
      </div>
      <p className="demand-notice">История выдач: {data.start} — {data.end} (только завершённые дни). Остатки — на текущий момент. Расчёт по журналу отправок с вычетом отменённых выдач, не чистые продажи. Старые отправки, возвраты и обмены не всегда полностью представлены в журнале, поэтому оценка не является гарантированным прогнозом. Отсутствие записей не означает отсутствие спроса.</p>
      {gaps&&(gaps.unjournaledLines>0||gaps.unidentifiedDispatches>0||gaps.unidentifiedStock>0)&&<p className="demand-notice">Ограничения данных: позиций старых отправленных заказов без журнала — {gaps.unjournaledLines}; выдач без SKU — {gaps.unidentifiedDispatches}; остатков без SKU — {gaps.unidentifiedStock}. Не включены в прогноз.</p>}
      {!data.reserveModel&&<p className="demand-notice" role="alert">Модель резервирования не подтверждена. Дни запаса не рассчитываются.</p>}
      <p className="muted-note">Предварительный порог риска: при наличии зарегистрированных выдач свободно не более 3 шт. или запас не более 7 дней. Свободно = остаток − резерв; скорость = выдачи / дни; дни запаса = свободно / скорость. При расхождении резерва или отсутствии остатка прогноз не выводится.</p>
      <div className="table-shell coverage-table"><table className="data-table"><thead><tr><th>Товар / вариант</th><th>Остаток</th><th>Резерв</th><th>Свободно</th><th>Выдано</th><th>Шт./день</th><th>Дни запаса</th><th>Оценка</th></tr></thead><tbody>
        {shown.slice(0,limit).map(r=><tr key={r.variantId}><th><strong>{r.product}</strong><small>{[r.gender,r.color,r.material,r.length,r.size].filter(Boolean).join(' · ')} · SKU {r.variantId}</small></th><td>{fmt(r.physical)}</td><td>{fmt(r.reserved)}</td><td>{fmt(r.free)}</td><td>{r.issued||'—'}</td><td>{fmt(r.rate,2)}</td><td>{fmt(r.daysLeft,1)}</td><td><span className={'coverage-state coverage-'+r.risk}>{labels[r.risk]||r.risk}</span>{r.risk==='check'&&<small>{r.stockRows===0?'Нет записи остатка':r.stockRows!==1?'Несколько записей остатка':r.reserved!==r.activeReserved?'Резерв журнала: '+r.activeReserved:'Учёт не подтверждён'}</small>}</td></tr>)}
        {!shown.length&&<tr><td colSpan={8}>Нет подходящих позиций.</td></tr>}
      </tbody></table></div>
      <div className="coverage-footer"><span>Показано {Math.min(limit,shown.length)} из {shown.length}</span>{limit<shown.length&&<button type="button" className="secondary" onClick={()=>setLimit(n=>n+50)}>Показать ещё</button>}</div>
    </>}
  </section>
}
