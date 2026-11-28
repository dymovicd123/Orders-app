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
type Filter='attention'|'check'|'ok'|'no-evidence'|'archived'|'all'
const labels:Record<string,string>={empty:'Нет свободных',low:'Мало в запасе',ok:'Есть запас',check:'Нужно сверить',archived:'Архивный вариант','no-evidence':'Нет данных о выдачах'}
const priority:Record<string,number>={empty:0,low:1,check:2,ok:3,'no-evidence':4,archived:5}
const fmt=(n:number|null,digits=0)=>n===null?'—':n.toLocaleString('ru-RU',{maximumFractionDigits:digits})
const isRisk=(r:Row)=>r.risk==='empty'||r.risk==='low'
const modelKey=(r:Row)=>r.productId===null?'unknown:'+r.variantId:'product:'+r.productId
const variantTitle=(r:Row)=>[r.color||'Цвет не указан',r.size?'Размер '+r.size:'Размер не указан'].join(' · ')
const matchesFilter=(r:Row,f:Filter)=>f==='all'||(f==='attention'?isRisk(r):r.risk===f)
const compareRows=(a:Row,b:Row)=>(priority[a.risk]??9)-(priority[b.risk]??9)||(a.daysLeft??Infinity)-(b.daysLeft??Infinity)||b.issued-a.issued||a.variantId-b.variantId
function groupModels(rows:Row[]) {
  const groups=new Map<string,{key:string;name:string;rows:Row[]}>()
  for(const row of rows){
    const key=modelKey(row)
    let group=groups.get(key)
    if(!group){group={key,name:row.product,rows:[]};groups.set(key,group)}
    group.rows.push(row)
  }
  return [...groups.values()].map(g=>({...g,rows:g.rows.sort(compareRows)}))
    .sort((a,b)=>compareRows(a.rows[0],b.rows[0])||a.name.localeCompare(b.name,'ru'))
}
function VariantCard({row:r,days}:{row:Row;days:number}) {
  return <div className="coverage-variant">
    <div className="coverage-variant-main">
      <div className="coverage-variant-title"><strong>{variantTitle(r)}</strong><span className={'coverage-state coverage-'+r.risk}>{labels[r.risk]||r.risk}</span></div>
      <small className="coverage-characteristics">{[r.gender,r.material,r.length].filter(Boolean).join(' · ')}</small>
      <div className="coverage-variant-values">
        <span>Свободно<strong>{fmt(r.free)}{r.free!==null?' шт.':''}</strong></span>
        <span>Выдано за {days} дн.<strong>{r.issued>0?r.issued+' шт.':'—'}</strong></span>
        <span>Хватит примерно на<strong>{r.daysLeft===null?'—':fmt(r.daysLeft,1)+' дн.'}</strong></span>
      </div>
    </div>
    <details className="coverage-variant-detail">
      <summary>Остаток и расчёт</summary>
      <div className="coverage-detail-values"><span>Остаток <b>{fmt(r.physical)}</b></span><span>Резерв <b>{fmt(r.reserved)}</b></span><span>Выдач в день <b>{fmt(r.rate,2)}</b></span></div>
      {r.risk==='check'&&<p>{r.stockRows===0?'Нет записи остатка.':r.stockRows!==1?'Несколько записей остатка.':r.reserved!==r.activeReserved?'Резерв по журналу: '+r.activeReserved+' шт. Не совпадает с остатками.':'Учёт не подтверждён.'}</p>}
    </details>
  </div>
}
export function InventoryStockCoverage({active}:{active:boolean}) {
  const [source,setSource]=useState('warehouse'),[days,setDays]=useState(30),[query,setQuery]=useState('')
  const [filter,setFilter]=useState<Filter>('attention'),[refresh,setRefresh]=useState(0),[limit,setLimit]=useState(12)
  const [expanded,setExpanded]=useState<string|null>(null)
  const [data,setData]=useState<Coverage|null>(null),[loading,setLoading]=useState(false),[error,setError]=useState('')
  useEffect(()=>{
    if(!active)return
    const ctrl=new AbortController();setData(null);setLoading(true);setError('');setLimit(12);setExpanded(null)
    const params=new URLSearchParams({mode:'coverage',source,days:String(days)})
    void fetch('/api/reports/warehouse-demand?'+params,{credentials:'same-origin',cache:'no-store',signal:ctrl.signal})
      .then(async r=>{const j=await r.json() as Coverage;if(!r.ok||!j.ok)throw Error(j.message||'Не удалось загрузить запасы.');return j})
      .then(j=>{if(!ctrl.signal.aborted)setData(j)})
      .catch(e=>{if(!ctrl.signal.aborted)setError(e instanceof Error?e.message:'Ошибка загрузки.')})
      .finally(()=>{if(!ctrl.signal.aborted)setLoading(false)})
    return ()=>ctrl.abort()
  },[active,source,days,refresh])
  const rows=useMemo(()=>data?.rows||[],[data])
  const totals=useMemo(()=>({
    attention:rows.filter(isRisk).length,
    check:rows.filter(r=>r.risk==='check').length,
    ok:rows.filter(r=>r.risk==='ok').length,
    'no-evidence':rows.filter(r=>r.risk==='no-evidence').length,
    archived:rows.filter(r=>r.risk==='archived').length,
    all:rows.length,
  }),[rows])
  const shown=useMemo(()=>{
    const tokens=query.trim().toLocaleLowerCase('ru').split(/\s+/).filter(Boolean)
    return groupModels(rows.filter(r=>{
      const hay=[r.product,r.color,r.size,r.gender,r.material,r.length].join(' ').toLocaleLowerCase('ru')
      return matchesFilter(r,filter)&&tokens.every(t=>hay.includes(t))
    }))
  },[rows,query,filter])
  const modelTotals=useMemo(()=>new Map(groupModels(rows).map(g=>[g.key,g.rows.length])),[rows])
  const gaps=data?.gaps
  const hasGaps=!!gaps&&(gaps.unjournaledLines>0||gaps.unidentifiedDispatches>0||gaps.unidentifiedStock>0)
  const filters:{key:Filter;title:string;note:string}[]=[
    {key:'attention',title:'Требуют внимания',note:'Закончились или скоро закончатся'},
    {key:'check',title:'Нужно сверить',note:'Есть вопросы к учёту'},
    {key:'ok',title:'Есть запас',note:'Дефицит не прогнозируется'},
    {key:'no-evidence',title:'Без данных о выдачах',note:'Спрос пока неизвестен'},
  ]
  function chooseFilter(next:Filter){setFilter(next);setLimit(12);setExpanded(null)}
  return <section className="demand-page stock-coverage" aria-label="Запасы и дефицит">
    <header className="demand-top"><div><h2>Запасы и дефицит</h2><p>Какие товары заканчиваются и на сколько хватит запаса.</p></div><button type="button" className="demand-refresh" disabled={loading} onClick={()=>setRefresh(x=>x+1)}>Обновить</button></header>
    <div className="coverage-toolbar">
      <div className="coverage-switch" aria-label="Точка">{[['warehouse','Склад'],['boutique','Бутик']].map(([key,label])=><button type="button" key={key} aria-pressed={source===key} className={source===key?'is-active':''} onClick={()=>setSource(key)}>{label}</button>)}</div>
      <div className="coverage-switch" aria-label="Период выдач">{[30,60,90].map(n=><button type="button" key={n} aria-pressed={days===n} className={days===n?'is-active':''} onClick={()=>setDays(n)}>{n} дней</button>)}</div>
      {data&&<span className="coverage-date">{data.start.split('-').reverse().join('.')} — {data.end.split('-').reverse().join('.')}</span>}
    </div>
    {loading&&<p className="demand-notice" role="status">Загрузка запасов…</p>}
    {error&&<p className="demand-notice" role="alert">{error}</p>}
    {data&&<>
      <div className="coverage-summary" aria-label="Фильтр по состоянию">{filters.map(f=><button type="button" key={f.key} className={'coverage-summary-card coverage-summary-'+f.key+(filter===f.key?' is-active':'')} aria-pressed={filter===f.key} onClick={()=>chooseFilter(f.key)}><span>{f.title}</span><strong>{totals[f.key]}</strong><small>{f.note}</small></button>)}</div>
      {!data.reserveModel&&<p className="demand-notice" role="alert">Учёт резервов не подтверждён. Дни запаса не рассчитываются.</p>}
      <div className="coverage-method">
        <span>{hasGaps?'История выдач неполная. Прогноз ориентировочный.':'Прогноз ориентировочный, по зарегистрированным выдачам.'}</span>
        <details><summary>Как считается</summary><div><p>Остатки на текущий момент. Период включает только завершённые дни. Выдачи берутся из журнала отправок за вычетом отменённых выдач; это не чистые продажи. Старые отправки, возвраты и обмены могут быть представлены неполностью.</p><p>Свободно = остаток − резерв. Скорость = выдачи / дни периода. Дни запаса = свободно / скорость. Предварительный порог: не более 3 свободных единиц или 7 дней запаса при наличии зарегистрированных выдач. Без надёжного остатка прогноз не выводится.</p>{gaps&&<p>Не включены: старые позиции без журнала — {gaps.unjournaledLines}, выдачи без идентификатора товара — {gaps.unidentifiedDispatches}, остатки без идентификатора — {gaps.unidentifiedStock}.</p>}<p>Отсутствие выдач в журнале не означает отсутствие спроса.</p></div></details>
      </div>
      <div className="coverage-list-head">
        <div><h3>{filter==='all'?'Все товары':filter==='archived'?'Архивные товары':filters.find(f=>f.key===filter)?.title}</h3><small>{shown.length} моделей · {shown.reduce((n,g)=>n+g.rows.length,0)} вариантов</small></div>
        <div className="coverage-list-tools"><button type="button" className={'secondary'+(filter==='all'?' coverage-tool-active':'')} aria-pressed={filter==='all'} onClick={()=>chooseFilter('all')}>Все товары</button>{totals.archived>0&&<button type="button" className="secondary" aria-pressed={filter==='archived'} onClick={()=>chooseFilter('archived')}>Архив</button>}</div>
      </div>
      <label className="coverage-search"><span>Поиск по выбранной группе</span><input value={query} onChange={e=>{setQuery(e.target.value);setLimit(12);setExpanded(null)}} placeholder="Название, цвет или размер"/></label>
      <div className="coverage-models">
        {shown.slice(0,limit).map(g=>{
          const open=expanded===g.key
          const risk=g.rows.filter(isRisk).length
          const empty=g.rows.filter(r=>r.risk==='empty').length
          const checks=g.rows.filter(r=>r.risk==='check').length
          const freeKnown=g.rows.every(r=>r.free!==null)
          const free=freeKnown?g.rows.reduce((n,r)=>n+(r.free??0),0):null
          const quantity=g.rows.reduce((n,r)=>n+r.issued,0)
          return <article className={'coverage-model'+(open?' is-open':'')} key={g.key}>
            <button type="button" className="coverage-model-head" aria-expanded={open} onClick={()=>setExpanded(open?null:g.key)}>
              <span className="coverage-model-name"><strong>{g.name}</strong><small>{g.rows.length} из {modelTotals.get(g.key)} вариантов{risk?' · '+risk+' с риском':''}{empty?' · '+empty+' без свободных':''}{checks?' · '+checks+' на сверку':''}</small></span>
              <span className="coverage-model-stat"><small>Свободно в выборке</small><b>{fmt(free)}{free!==null?' шт.':''}</b></span>
              <span className="coverage-model-stat"><small>Выдано в выборке</small><b>{quantity>0?quantity+' шт.':'—'}</b></span>
              <span className="coverage-open-label">{open?'Свернуть ↑':'Варианты ↓'}</span>
            </button>
            {open&&<div className="coverage-variants">{g.rows.map(r=><VariantCard key={r.variantId} row={r} days={days}/>)}</div>}
          </article>
        })}
        {!shown.length&&<div className="coverage-empty-message"><strong>{query?'Ничего не найдено':filter==='attention'?'Нет вариантов с выявленным риском':'Нет подходящих товаров'}</strong><p>{query?'Попробуйте изменить запрос.':'Можно посмотреть другие группы или все товары.'}</p>{filter!=='all'&&<button type="button" className="secondary" onClick={()=>chooseFilter('all')}>Все товары</button>}</div>}
      </div>
      {limit<shown.length&&<button type="button" className="demand-show-more" onClick={()=>setLimit(n=>n+12)}>Показать ещё ({shown.length-limit}) ↓</button>}
    </>}
  </section>
}
