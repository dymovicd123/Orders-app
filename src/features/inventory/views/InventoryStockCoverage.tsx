import { useEffect, useMemo, useState } from 'react'
import './inventory-stock-coverage.css'

type Row = {
  variantId:number; productId:number|null; product:string; category:string|null; gender:string|null; color:string|null; material:string|null; length:string|null; size:string|null;
  active:number; stockRows:number; physical:number|null; reserved:number|null; activeReserved:number; issued:number;
  free:number|null; rate:number|null; daysLeft:number|null; risk:string
}
type Coverage = {
  ok:boolean; message?:string; source:string; days:number; start:string; end:string; reserveModel:boolean;
  gaps:{unjournaledLines:number;unidentifiedDispatches:number;unidentifiedStock:number}|null; rows:Row[]
}
type Filter='all'|'attention'|'zero'|'check'|'ok'|'unknown'|'archived'
const labels:Record<string,string>={empty:'Нет свободных',low:'Риск дефицита',ok:'Есть запас',check:'Нужно сверить',archived:'Архивный вариант','no-evidence':'Нет выдач в журнале','no-stock':'Нет свободных, спрос неизвестен','not-stocked':'Не числится на точке'}
const priority:Record<string,number>={empty:0,low:1,check:2,ok:3,'no-evidence':4,'no-stock':5,'not-stocked':6,archived:7}
const fmt=(n:number|null,digits=0)=>n===null?'—':n.toLocaleString('ru-RU',{maximumFractionDigits:digits})
const isRisk=(r:Row)=>r.risk==='empty'||r.risk==='low'
const isZero=(r:Row)=>r.free!==null&&r.free<=0
const isUnknown=(r:Row)=>['no-evidence','no-stock','not-stocked'].includes(r.risk)
const modelKey=(r:Row)=>r.productId===null?'unknown:'+r.variantId:'product:'+r.productId
const matchesFilter=(r:Row,f:Filter)=>f==='all'||(f==='attention'?isRisk(r):f==='zero'?isZero(r):f==='unknown'?isUnknown(r):r.risk===f)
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
    .sort((a,b)=>(priority[a.rows[0].risk]??9)-(priority[b.rows[0].risk]??9)||b.rows.filter(isRisk).length-a.rows.filter(isRisk).length||a.name.localeCompare(b.name,'ru'))
}
function totalsFor(rows:Row[]){
  const recorded=rows.filter(r=>r.free!==null)
  const free=recorded.length?recorded.reduce((n,r)=>n+r.free!,0):null
  const issued=rows.reduce((n,r)=>n+r.issued,0)
  const knownDays=rows.flatMap(r=>r.daysLeft===null||!r.active?[]:[r.daysLeft])
  const coverage=knownDays.length?Math.min(...knownDays):null
  return {free,issued,coverage,partial:recorded.length!==rows.length,risk:rows.filter(isRisk).length,zero:rows.filter(isZero).length,checks:rows.filter(r=>r.risk==='check').length}
}
function Metric({label,value,muted=false}:{label:string;value:string;muted?:boolean}){
  return <span className={'coverage-metric'+(muted?' is-muted':'')}><small>{label}</small><b>{value}</b></span>
}
const sizeOrder=(a:string,b:string)=>a.localeCompare(b,'ru',{numeric:true,sensitivity:'base'})
const categoryLabel=(v:string|null)=>v==='adult'?'Взрослые':v==='child'?'Детские':v||'Категория не указана'
function variantGroups(rows:Row[]){
  const groups=new Map<string,{key:string;title:string;rows:Row[]}>()
  for(const r of rows){
    const key=JSON.stringify([r.category,r.gender,r.material,r.length])
    let g=groups.get(key)
    if(!g){g={key,title:[categoryLabel(r.category),r.gender||'Пол не указан',r.material||'Материал не указан',r.length||'Длина не указана'].join(' · '),rows:[]};groups.set(key,g)}
    g.rows.push(r)
  }
  return [...groups.values()].sort((a,b)=>compareRows(a.rows[0],b.rows[0])||a.title.localeCompare(b.title,'ru'))
}
type FocusMetric='free'|'issued'|'daysLeft'
const metricLabels:Record<FocusMetric,string>={free:'Свободно',issued:'Выдано',daysLeft:'Дней запаса'}
const metricShort:Record<FocusMetric,string>={free:'Св.',issued:'Выд.',daysLeft:'Дн.'}
const metricOrder:FocusMetric[]=['free','issued','daysLeft']
const metricText=(r:Row,m:FocusMetric)=>fmt(r[m],m==='daysLeft'?1:0)
const colorTitle=(r:Row)=>r.color||'Без цвета'
const sizeTitle=(r:Row)=>r.size||'Без размера'
const variantState=(r:Row)=>r.free!==null&&r.free<0?'Резерв больше остатка':labels[r.risk]||r.risk
const tone=(r:Row)=>r.free!==null&&r.free<0?'negative':r.risk
function groupColors(rows:Row[]){
  const groups=new Map<string|null,Row[]>()
  for(const row of rows){const items=groups.get(row.color)||[];items.push(row);groups.set(row.color,items)}
  return [...groups.values()].map(items=>({key:JSON.stringify(items[0].color),name:colorTitle(items[0]),rows:items.sort((a,b)=>sizeOrder(sizeTitle(a),sizeTitle(b))||compareRows(a,b))}))
    .sort((a,b)=>compareRows([...a.rows].sort(compareRows)[0],[...b.rows].sort(compareRows)[0])||a.name.localeCompare(b.name,'ru'))
}
function CompactVariants({rows,days}:{rows:Row[];days:number}){
  const groups=useMemo(()=>variantGroups(rows),[rows])
  const [focus,setFocus]=useState<FocusMetric>('free')
  const [full,setFull]=useState(false)
  const [selected,setSelected]=useState<number|null>(null)
  const other=metricOrder.filter(m=>m!==focus)
  return <div className="coverage-assortment">
    <div className="coverage-assortment-toolbar">
      <div><strong>Варианты модели</strong><small>{rows.length} вариантов · выдачи за {days} дней</small></div>
      <div className="coverage-assortment-actions">
        <div className="coverage-switch" aria-label="Выделить показатель">{metricOrder.map(m=><button key={m} type="button" className={focus===m?'is-active':''} aria-pressed={focus===m} onClick={()=>setFocus(m)}>{metricLabels[m]}</button>)}</div>
        <button type="button" className="coverage-extra-toggle" aria-pressed={full} onClick={()=>setFull(v=>!v)}>{full?'Скрыть дополнительные данные':'Остаток, резерв и скорость'}</button>
      </div>
    </div>
    <div className="coverage-assortment-guide">
      <span>Размер → {metricLabels[focus].toLowerCase()} · {other.map(m=>metricLabels[m].toLowerCase()).join(' · ')}</span>
      <span className="coverage-guide-status"><i className="coverage-dot-empty"/>Нет свободных с выдачами</span>
      <span className="coverage-guide-status"><i className="coverage-dot-low"/>Риск дефицита</span>
      <span className="coverage-guide-status"><i className="coverage-dot-check"/>Сверка учёта</span>
      <span>— нет данных для расчёта</span>
    </div>
    {groups.map(g=>{
      const m=totalsFor(g.rows)
      return <section key={g.key} className="coverage-assortment-group">
        <header className="coverage-assortment-heading">
          <div><h4>{g.title}</h4><small>{g.rows.length} вариантов{m.risk?' · '+m.risk+' с риском':''}{m.checks?' · '+m.checks+' на сверку':''}</small></div>
          <div className="coverage-group-metrics"><Metric label={m.partial?'Свободно учтено':'Свободно'} value={m.free===null?'—':fmt(m.free)+' шт.'}/><Metric label="Выдано" value={m.issued+' шт.'}/><Metric label="Мин. запас" value={m.coverage===null?'—':fmt(m.coverage,1)+' дн.'}/></div>
        </header>
        {groupColors(g.rows).map(c=>{
          const t=totalsFor(c.rows)
          const chosen=c.rows.find(r=>r.variantId===selected)
          return <div key={c.key} className="coverage-color-row">
            <div className="coverage-color-info"><strong>{c.name}</strong><small>{t.partial?'Учтено свободных':'Свободно'}: {fmt(t.free)} · Выдано: {t.issued}</small>{t.risk>0&&<small className="coverage-color-alert">{t.risk} с риском</small>}</div>
            <div className="coverage-size-area">
              <div className="coverage-size-list">{c.rows.map((r,i)=>{
                const duplicate=c.rows.filter(v=>sizeTitle(v)===sizeTitle(r)).length>1
                return <button key={r.variantId} type="button" className={'coverage-variant coverage-size-tile tile-'+tone(r)+(selected===r.variantId?' is-selected':'')} aria-pressed={selected===r.variantId} aria-label={c.name+' · Размер '+sizeTitle(r)+' · '+g.title+' · '+variantState(r)+(duplicate?' · запись '+(i+1):'')} onClick={()=>setSelected(selected===r.variantId?null:r.variantId)}>
                  <span className="coverage-size-title"><strong>{sizeTitle(r)}</strong><i aria-hidden="true"/></span>
                  {duplicate&&<small className="coverage-size-duplicate">{r.active?'Активный':'Архивный'} · {i+1}</small>}
                  <span className="coverage-size-main"><small>{metricLabels[focus]}</small><b>{metricText(r,focus)}<small>{r[focus]===null?'':focus==='daysLeft'?' дн.':' шт.'}</small></b></span>
                  <span className="coverage-size-secondary">{other.map(m=><span key={m}><small title={metricLabels[m]}>{metricShort[m]}</small><b>{metricText(r,m)}</b></span>)}</span>
                  {full&&<span className="coverage-size-extra"><span>Остаток <b>{fmt(r.physical)}</b></span><span>Резерв <b>{fmt(r.reserved)}</b></span><span>Шт./день <b>{fmt(r.rate,2)}</b></span></span>}
                  {(r.risk==='not-stocked'||r.risk==='check'||r.risk==='archived'||tone(r)==='negative')&&<small className="coverage-size-status">{variantState(r)}</small>}
                </button>
              })}</div>
              {chosen&&<div className="coverage-size-detail" aria-live="polite">
                <div className="coverage-size-detail-head"><div><strong>{c.name} · {sizeTitle(chosen)}</strong><small>{variantState(chosen)}</small></div><button type="button" className="secondary" onClick={()=>setSelected(null)}>Закрыть</button></div>
                <div className="coverage-size-detail-metrics"><Metric label="Остаток" value={fmt(chosen.physical)}/><Metric label="Резерв" value={fmt(chosen.reserved)}/><Metric label="Свободно" value={fmt(chosen.free)}/><Metric label="Выдано" value={fmt(chosen.issued)}/><Metric label="Шт./день" value={fmt(chosen.rate,2)}/><Metric label="Дней запаса" value={fmt(chosen.daysLeft,1)}/></div>
                {chosen.risk==='check'&&<small>Резерв по журналу: {chosen.activeReserved} шт. Остаток или резерв требуют сверки.</small>}
                {chosen.risk==='not-stocked'&&<small>На выбранной точке нет записи остатка. Это не подтверждённый ноль.</small>}
              </div>}
            </div>
          </div>
        })}
      </section>
    })}
  </div>
}
export function InventoryStockCoverage({active}:{active:boolean}) {
  const [source,setSource]=useState('warehouse'),[days,setDays]=useState(30),[query,setQuery]=useState('')
  const [filter,setFilter]=useState<Filter>('all'),[refresh,setRefresh]=useState(0),[limit,setLimit]=useState(20)
  const [expanded,setExpanded]=useState<string|null>(null)
  const [data,setData]=useState<Coverage|null>(null),[loading,setLoading]=useState(false),[error,setError]=useState('')
  useEffect(()=>{
    if(!active)return
    const ctrl=new AbortController();setData(null);setLoading(true);setError('');setLimit(20);setExpanded(null)
    const params=new URLSearchParams({mode:'coverage',source,days:String(days)})
    void fetch('/api/reports/warehouse-demand?'+params,{credentials:'same-origin',cache:'no-store',signal:ctrl.signal})
      .then(async r=>{const j=await r.json() as Coverage;if(!r.ok||!j.ok)throw Error(j.message||'Не удалось загрузить запасы.');return j})
      .then(j=>{if(!ctrl.signal.aborted)setData(j)})
      .catch(e=>{if(!ctrl.signal.aborted)setError(e instanceof Error?e.message:'Ошибка загрузки.')})
      .finally(()=>{if(!ctrl.signal.aborted)setLoading(false)})
    return ()=>ctrl.abort()
  },[active,source,days,refresh])
  const rows=useMemo(()=>data?.rows||[],[data])
  const allModels=useMemo(()=>groupModels(rows),[rows])
  const modelTotals=useMemo(()=>new Map(allModels.map(g=>[g.key,g.rows.length])),[allModels])
  const totals=useMemo(()=>({attention:rows.filter(isRisk).length,zero:rows.filter(isZero).length,check:rows.filter(r=>r.risk==='check').length}),[rows])
  const shown=useMemo(()=>{
    const tokens=query.trim().toLocaleLowerCase('ru').split(/\s+/).filter(Boolean)
    return groupModels(rows.filter(r=>{
      const hay=[r.product,r.color,r.size,r.gender,r.material,r.length].join(' ').toLocaleLowerCase('ru')
      return matchesFilter(r,filter)&&tokens.every(t=>hay.includes(t))
    }))
  },[rows,query,filter])
  const gaps=data?.gaps
  const hasGaps=!!gaps&&(gaps.unjournaledLines>0||gaps.unidentifiedDispatches>0||gaps.unidentifiedStock>0)
  const filters:{key:Filter;title:string}[]=[
    {key:'all',title:'Все товары'}, {key:'attention',title:'Риск дефицита'}, {key:'zero',title:'Без свободного остатка'},
    {key:'check',title:'Нужно сверить'}, {key:'ok',title:'Есть запас'}, {key:'unknown',title:'Нет данных о спросе'}, {key:'archived',title:'Архив'},
  ]
  function chooseFilter(next:Filter){setFilter(next);setLimit(20);setExpanded(null)}
  return <section className="demand-page stock-coverage" aria-label="Запасы и дефицит">
    <header className="demand-top"><div><h2>Запасы и дефицит</h2><p>Остатки, выдачи и запас по каждой модели.</p></div><button type="button" className="demand-refresh" disabled={loading} onClick={()=>setRefresh(x=>x+1)}>Обновить</button></header>
    <div className="coverage-toolbar">
      <div className="coverage-switch" aria-label="Точка">{[['warehouse','Склад'],['boutique','Бутик']].map(([key,label])=><button type="button" key={key} aria-pressed={source===key} className={source===key?'is-active':''} onClick={()=>setSource(key)}>{label}</button>)}</div>
      <div className="coverage-period-control">
        <span className="coverage-period-label" id="coverage-period-label">История для прогноза</span>
        <div className="coverage-switch" role="group" aria-labelledby="coverage-period-label">{[30,60,90].map(n=><button type="button" key={n} aria-pressed={days===n} className={days===n?'is-active':''} onClick={()=>setDays(n)} title={'Последние '+n+' завершённых дней'}>{n===30?'1 месяц':n===60?'2 месяца':'3 месяца'}</button>)}</div>
      </div>
      <span className="coverage-date">Последние {days} дней{data?' · '+data.start.split('-').reverse().join('.')+' — '+data.end.split('-').reverse().join('.'):''}</span>
    </div>
    {loading&&<p className="demand-notice" role="status">Загрузка запасов…</p>}
    {error&&<p className="demand-notice" role="alert">{error}</p>}
    {data&&<>
      <div className="coverage-overview">
        <button type="button" className="coverage-overview-total" onClick={()=>chooseFilter('all')}><strong>{allModels.length}</strong><span>моделей · {rows.length} вариантов</span></button>
        <button type="button" className="coverage-overview-risk" onClick={()=>chooseFilter('attention')}><strong>{totals.attention}</strong><span>вариантов с риском</span></button>
        <button type="button" onClick={()=>chooseFilter('zero')}><strong>{totals.zero}</strong><span>без свободного остатка</span></button>
        {totals.check>0&&<button type="button" onClick={()=>chooseFilter('check')}><strong>{totals.check}</strong><span>нужно сверить</span></button>}
      </div>
      {!data.reserveModel&&<p className="demand-notice" role="alert">Учёт резервов не подтверждён. Дни запаса не рассчитываются.</p>}
      <div className="coverage-method">
        <span>{hasGaps?'История выдач неполная. Прогноз ориентировочный.':'Прогноз ориентировочный, по зарегистрированным выдачам.'}</span>
        <details><summary>Как считается</summary><div><p>Остатки на текущий момент. Период включает только завершённые дни. Выдачи берутся из журнала отправок за вычетом отменённых выдач; это не чистые продажи.</p><p>Свободно = остаток − резерв. Дни запаса = свободно / (выдачи / дни). Порог риска: не более 3 свободных единиц или 7 дней запаса при наличии зарегистрированных выдач. В списке моделей показывается минимальный рассчитанный запас среди активных вариантов, а не общий прогноз модели.</p><p>Ноль выдач означает отсутствие записей в журнале за период, а не доказанное отсутствие спроса. Если вариант не числится на точке, остаток неизвестен; он не подменяется нулём. При расхождениях учёта прогноз не выводится.</p>{gaps&&<p>Не включены: старые позиции без журнала — {gaps.unjournaledLines}, выдачи без идентификатора товара — {gaps.unidentifiedDispatches}, остатки без идентификатора — {gaps.unidentifiedStock}.</p>}</div></details>
      </div>
      <div className="coverage-list-head">
        <label className="coverage-search"><span>Поиск товара</span><input value={query} onChange={e=>{setQuery(e.target.value);setLimit(20);setExpanded(null)}} placeholder="Название, цвет или размер"/></label>
        <label className="coverage-filter"><span>Показать</span><select value={filter} onChange={e=>chooseFilter(e.target.value as Filter)}>{filters.map(f=><option key={f.key} value={f.key}>{f.title}</option>)}</select></label>
      </div>
      <div className="coverage-list-caption"><strong>{filters.find(f=>f.key===filter)?.title}</strong><span>{shown.length} моделей · {shown.reduce((n,g)=>n+g.rows.length,0)} вариантов{filter==='all'?' · дефицитные вверху':''}</span></div>
      <div className="coverage-models">
        {shown.slice(0,limit).map(g=>{
          const open=expanded===g.key
          const m=totalsFor(g.rows)
          return <article className={'coverage-model'+(open?' is-open':'')} key={g.key}>
            <button type="button" className="coverage-model-head" aria-expanded={open} onClick={()=>setExpanded(open?null:g.key)}>
              <span className="coverage-model-name"><strong>{g.name}</strong><small>{g.rows.length===modelTotals.get(g.key)?g.rows.length+' вариантов':g.rows.length+' из '+modelTotals.get(g.key)+' вариантов'}{m.risk?' · '+m.risk+' с риском':''}{m.checks?' · '+m.checks+' на сверку':''}</small>{m.risk>0&&<span className="coverage-model-alert">{g.rows.filter(r=>r.risk==='empty').length>0?'Есть закончившиеся варианты':'Риск дефицита'}</span>}</span>
              <Metric label={m.partial?'Свободно учтено':'Свободно'} value={m.free===null?'—':fmt(m.free)+' шт.'}/>
              <Metric label={'Выдано за '+days+' дн.'} value={m.issued+' шт.'}/>
              <Metric label="Мин. запас варианта" value={m.coverage===null?'—':fmt(m.coverage,1)+' дн.'} muted={m.coverage===null}/>
              <span className="coverage-open-label">{open?'Свернуть ↑':'Варианты ↓'}</span>
            </button>
            {open&&<CompactVariants rows={g.rows} days={days}/>}
          </article>
        })}
        {!shown.length&&<div className="coverage-empty-message"><strong>{query?'Ничего не найдено':'Нет подходящих товаров'}</strong><p>{query?'Попробуйте изменить запрос.':'Можно посмотреть другие группы или все товары.'}</p>{filter!=='all'&&<button type="button" className="secondary" onClick={()=>chooseFilter('all')}>Все товары</button>}</div>}
      </div>
      {limit<shown.length&&<button type="button" className="demand-show-more" onClick={()=>setLimit(n=>n+20)}>Показать ещё модели ({shown.length-limit}) ↓</button>}
    </>}
  </section>
}
