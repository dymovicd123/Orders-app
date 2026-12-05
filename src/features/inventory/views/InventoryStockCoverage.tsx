import { useEffect, useMemo, useState } from 'react'
import './inventory-stock-coverage.css'

import { groupModels, totalsFor, fmt, isRisk, isZero, variantGroups, groupColors, sizeTitle, variantState, tone, metricLabels, metricOrder, metricText, coverageFilters, selectCoverageRows, forecastHint } from './stockCoverageReportData'
import type { Row, Coverage, Filter, FocusMetric } from './stockCoverageReportData'

function Metric({label,value,muted=false}:{label:string;value:string;muted?:boolean}){
  return <span className={'coverage-metric'+(muted?' is-muted':'')}><small>{label}</small><b>{value}</b></span>
}
function Availability({rows}:{rows:Row[]}){
  const active=rows.filter(r=>r.active)
  const available=active.filter(r=>r.free!==null&&r.free>0).length
  const known=active.filter(r=>r.free!==null).length
  return <span className="coverage-availability" title={'Из '+active.length+' активных вариантов известен остаток '+known}>
    <span><b>{available}</b> / {active.length} доступны</span>
    <span className="coverage-availability-track" aria-hidden="true"><i style={{width:(active.length?available/active.length*100:0)+'%'}}/></span>
    {known<active.length&&<small>{active.length-known} без данных об остатке</small>}
  </span>
}
function CompactVariants({name,rows,matched,days,filtered,allowCost}:{name:string;rows:Row[];matched:ReadonlySet<number>;days:number;filtered:boolean;allowCost:boolean}){
  const groups=useMemo(()=>variantGroups(rows),[rows])
  const first=groups.find(g=>g.rows.some(r=>matched.has(r.variantId)))?.key||groups[0]?.key||''
  const [execution,setExecution]=useState(first)
  const [focus,setFocus]=useState<FocusMetric>('free')
  const [selected,setSelected]=useState<number|null>(null)
  const [onlyMatches,setOnlyMatches]=useState(false)
  const [highlight,setHighlight]=useState(false)
  const [showAll,setShowAll]=useState(false)
  const chosen=rows.find(r=>r.variantId===selected)
  const displayed=showAll?groups:groups.filter(g=>g.key===execution)
  const focusLabel=focus==='daysLeft'?'Оценка запаса, дни':focus==='free'?'Свободно, шт.':focus==='retailIssued'?'Розница, шт.':focus==='wholesaleIssued'?'Опт, шт.':'Выдано за '+days+' дн., шт.'
  const selectExecution=(key:string)=>{setExecution(key);setShowAll(false);setSelected(null)}
  return <div className="coverage-assortment">
    <div className="coverage-context">
      <div className="coverage-context-name"><strong>{name}</strong><small>{rows.length} вариантов{filtered?' · найдено '+matched.size:''}</small></div>
      <div className="coverage-assortment-actions">
        <div className="coverage-switch" aria-label="Показатель размеров">{([...metricOrder,'retailIssued','wholesaleIssued'] as FocusMetric[]).map(m=><button key={m} type="button" className={focus===m?'is-active':''} aria-pressed={focus===m} onClick={()=>setFocus(m)}>{m==='daysLeft'?'Дни запаса':metricLabels[m]}</button>)}</div>
        <button type="button" className="coverage-extra-toggle" aria-pressed={highlight} onClick={()=>setHighlight(v=>!v)}>Выделить риск</button>
        {filtered&&<button type="button" className="coverage-extra-toggle" aria-pressed={onlyMatches} onClick={()=>{setOnlyMatches(v=>!v);setSelected(null)}}>Только найденные</button>}
      </div>
    </div>
    <div className="coverage-execution-nav">
      <div className="coverage-execution-nav-head"><strong>Исполнения <small>{groups.length}</small></strong><button type="button" className="coverage-extra-toggle" aria-pressed={showAll} onClick={()=>{setShowAll(v=>!v);setSelected(null)}}>{showAll?'Одно исполнение':'Все исполнения'}</button></div>
      <div className="coverage-execution-tabs" role="group" aria-label="Исполнения модели">
        {groups.map(g=>{const m=totalsFor(g.rows),matchCount=g.rows.filter(r=>matched.has(r.variantId)).length;const r=g.rows[0];return <button type="button" key={g.key} className={'coverage-execution-tab'+(!showAll&&execution===g.key?' is-active':'')} aria-pressed={!showAll&&execution===g.key} onClick={()=>selectExecution(g.key)}>
          <strong>{r.material||'Материал не указан'} · {r.length||'Длина не указана'}</strong>
          <small>{r.category==='adult'?'Взрослые':r.category==='child'?'Детские':r.category||'Без категории'} · {r.gender||'Без пола'} · {g.rows.length} вар.</small>
          <span className="coverage-execution-signals">{m.risk>0&&<span className="coverage-signal-risk">{m.risk} с риском</span>}{m.checks>0&&<span className="coverage-signal-check">{m.checks} на сверку</span>}{filtered&&<span>{matchCount} найдено</span>}{!m.risk&&!m.checks&&!filtered&&<span>Без сигналов</span>}</span>
        </button>})}
      </div>
    </div>
    <div className="coverage-assortment-guide">
      <strong>Размер / {focusLabel.toLowerCase()}</strong>
      <span className="coverage-guide-status"><i className="coverage-dot-empty"/>Закончились с выдачами</span>
      <span className="coverage-guide-status"><i className="coverage-dot-low"/>Риск</span>
      <span className="coverage-guide-status"><i className="coverage-dot-check"/>Сверка</span>
      <span>— неизвестно</span>
    </div>
    {displayed.map(g=>{
      const m=totalsFor(g.rows)
      const colors=groupColors(g.rows).filter(c=>!onlyMatches||c.rows.some(r=>matched.has(r.variantId)))
      return <section key={g.key} className="coverage-assortment-group">
        <header className="coverage-assortment-heading">
          <div><h4>{g.title}</h4><small>{g.rows.length} вариантов · {colors.length} цветов</small></div>
          <div className="coverage-group-metrics"><Availability rows={g.rows}/><Metric label={m.partial?'Свободно учтено':'Свободно'} value={m.free===null?'—':fmt(m.free)+' шт.'}/><Metric label="Выдано" value={m.issued+' шт.'}/><Metric label="Розница / опт" value={m.retail+' / '+m.wholesale}/>{m.shortage>0&&<Metric label="Нехватка резерва" value={m.shortage+' шт.'}/>}</div>
        </header>
        {!colors.length&&<p className="coverage-no-matches">В этом исполнении нет вариантов по выбранному фильтру.</p>}
        {colors.map(c=>{
          const t=totalsFor(c.rows)
          const colorRows=onlyMatches?c.rows.filter(r=>matched.has(r.variantId)):c.rows
          const current=chosen&&c.rows.some(r=>r.variantId===chosen.variantId)?chosen:null
          return <div key={c.key} className="coverage-color-row">
            <div className="coverage-color-info"><strong>{c.name}</strong><small>{t.partial?'Учтено свободных':'Свободно'}: {fmt(t.free)} · Выдано: {t.issued}</small>{(t.risk>0||t.checks>0)&&<span className="coverage-execution-signals">{t.risk>0&&<span className="coverage-signal-risk">{t.risk} с риском</span>}{t.checks>0&&<span className="coverage-signal-check">{t.checks} на сверку</span>}</span>}</div>
            <div className="coverage-size-area">
              <div className="coverage-size-list">{colorRows.map((r,i)=>{
                const duplicate=c.rows.filter(v=>sizeTitle(v)===sizeTitle(r)).length>1
                const value=focus==='free'&&r.free!==null?fmt(Math.max(0,r.free)):metricText(r,focus)
                const state=r.risk==='check'?'check':tone(r)
                const dimmed=(filtered&&!matched.has(r.variantId))||(highlight&&!isRisk(r)&&r.risk!=='check')
                return <button key={r.variantId} type="button" className={'coverage-variant coverage-size-tile tile-'+state+(selected===r.variantId?' is-selected':'')+(dimmed?' is-dimmed':'')} aria-pressed={selected===r.variantId} aria-label={c.name+' · Размер '+sizeTitle(r)+' · '+g.title+' · '+focusLabel+': '+value+' · '+variantState(r)+(duplicate?' · запись '+(i+1):'')} title={variantState(r)} onClick={()=>setSelected(selected===r.variantId?null:r.variantId)}>
                  <span className="coverage-size-title"><strong>{sizeTitle(r)}</strong><i aria-hidden="true"/></span>
                  <span className="coverage-size-main"><b>{value}</b>{r.risk==='check'&&<span className="coverage-size-flag" aria-hidden="true">!</span>}</span>
                  {duplicate&&<small className="coverage-size-duplicate">{r.active?'Актив.':'Архив'} · {i+1}</small>}
                </button>
              })}</div>
              {current&&<div className="coverage-size-detail" aria-live="polite">
                <div className="coverage-size-detail-head"><div><strong>{c.name} · Размер {sizeTitle(current)}</strong><small>{variantState(current)}</small></div><button type="button" className="secondary" onClick={()=>setSelected(null)}>Закрыть</button></div>
                <div className="coverage-size-detail-metrics"><Metric label="Остаток" value={fmt(current.physical)}/><Metric label="Резерв" value={fmt(current.reserved)}/><Metric label="Свободно" value={fmt(current.free===null?null:Math.max(0,current.free))}/><Metric label="Выдано" value={fmt(current.issued)}/><Metric label="Розница/день" value={fmt(current.rate,2)}/><Metric label="Дней запаса" value={fmt(current.daysLeft,1)}/></div>
                {current.agingState&&current.agingState!=='not-applicable'&&<div className="coverage-size-detail-metrics"><Metric label="Движение остатка" value={current.agingState==='idle'?'Без движения':current.agingState==='recent'?'Было движение':'История не подтверждена'}/><Metric label="Последнее движение" value={current.lastMovement||'—'}/><Metric label="Последнее увеличение" value={current.lastAddition||'—'}/>{allowCost&&<Metric label="Текущая себестоимость" value={current.currentUnitCost==null?'—':fmt(current.currentUnitCost)+' ₸'}/>}{allowCost&&current.agingState==='idle'&&<Metric label="Стоимость свободного остатка" value={current.idleCost==null?'—':fmt(current.idleCost)+' ₸'}/>}</div>}
                {current.free!==null&&current.free<0&&<small className="coverage-signal-check">Нехватка для резерва: {-current.free} шт.</small>}
                <div className="coverage-size-detail-metrics"><Metric label="Розница" value={fmt(current.retailIssued??null)}/><Metric label="Опт" value={fmt(current.wholesaleIssued??null)}/><Metric label="Из них замены" value={fmt(current.replacementIssued??null)}/>{!!current.unknownChannelIssued&&<Metric label="Канал неизвестен" value={fmt(current.unknownChannelIssued)}/>}<Metric label="Обычная розница" value={fmt(current.regularRetailIssued??null)}/><Metric label="Последняя выдача" value={current.lastIssueDate?.split('-').reverse().join('.')||'—'}/></div>
                {(current.forecastState==='insufficient'||current.forecastState==='history-gap')&&<small>{forecastHint(current)}</small>}
                {current.risk==='check'&&<small>Резерв по журналу: {current.activeReserved} шт. Требуется сверка.</small>}
                {current.risk==='not-stocked'&&<small>На выбранной точке нет записи остатка. Это не подтверждённый ноль.</small>}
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
  const [exporting,setExporting]=useState<'word'|'excel'|null>(null),[exportError,setExportError]=useState('')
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
  const modelsByKey=useMemo(()=>new Map(allModels.map(g=>[g.key,g])),[allModels])
  const totals=useMemo(()=>({attention:rows.filter(isRisk).length,zero:rows.filter(isZero).length,check:rows.filter(r=>r.risk==='check').length}),[rows])
  const shown=useMemo(()=>{const models=groupModels(selectCoverageRows(rows,filter,query));if(filter==='idle')models.sort((a,b)=>totalsFor(b.rows).idleCost-totalsFor(a.rows).idleCost||totalsFor(b.rows).idleQuantity-totalsFor(a.rows).idleQuantity);return models},[rows,query,filter])
  const channels=useMemo(()=>totalsFor(rows),[rows])
  const gaps=data?.gaps
  const hasGaps=data?.historyIncomplete??(!!gaps&&(gaps.unjournaledLines>0||gaps.unidentifiedDispatches>0||!!gaps.partiallyJournaledLines||!!gaps.unknownChannelDispatches))
  const filters=coverageFilters.filter(f=>days>=60||!['idle','aging-unknown'].includes(f.key))
  async function exportCoverage(format:'word'|'excel'){
    if(!data?.ok||loading||exporting)return
    setExporting(format);setExportError('')
    try{
      const args={coverage:data,filter,query}
      let file:Blob
      if(format==='word'){
        const {buildStockCoverageDocx}=await import('./warehouseReportDocument')
        file=await buildStockCoverageDocx(args)
      }else{
        const {buildStockCoverageXlsx}=await import('./warehouseReportExcel')
        file=new Blob([new Uint8Array(buildStockCoverageXlsx(args))],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'})
      }
      const url=URL.createObjectURL(file)
      const link=document.createElement('a')
      link.href=url;link.download='Запасы-и-дефицит-'+(data.source==='warehouse'?'Склад':'Бутик')+'-'+data.start+'-'+data.end+(format==='word'?'.docx':'.xlsx')
      document.body.appendChild(link);link.click();link.remove()
      window.setTimeout(()=>URL.revokeObjectURL(url),1000)
    }catch(e){setExportError(e instanceof Error?e.message:'Не удалось сформировать отчёт.')}
    finally{setExporting(null)}
  }
  function chooseFilter(next:Filter){setFilter(next);setLimit(20);setExpanded(null)}
  return <section className="demand-page stock-coverage" aria-label="Запасы и дефицит">
    <header className="demand-top"><div><h2>Запасы и дефицит</h2><p>Остатки и сигналы пополнения по моделям и размерам.</p></div><div className="demand-top-actions">
      <button className="demand-download" type="button" disabled={loading||!data?.ok||!!exporting} onClick={()=>void exportCoverage('word')}>{exporting==='word'?'Готовим документ…':'Отчёт Word'}</button>
      <button className="demand-refresh" type="button" disabled={loading||!data?.ok||!!exporting} onClick={()=>void exportCoverage('excel')}>{exporting==='excel'?'Формируется…':'Отчёт Excel'}</button>
      <button type="button" className="demand-refresh" disabled={loading} onClick={()=>setRefresh(x=>x+1)}>Обновить</button>
    </div></header>
    <div className="coverage-toolbar">
      <div className="coverage-switch" aria-label="Точка">{[['warehouse','Склад'],['boutique','Бутик']].map(([key,label])=><button type="button" key={key} aria-pressed={source===key} className={source===key?'is-active':''} onClick={()=>setSource(key)}>{label}</button>)}</div>
      <div className="coverage-period-control">
        <span className="coverage-period-label" id="coverage-period-label">Период выдач</span>
        <div className="coverage-switch" role="group" aria-labelledby="coverage-period-label">{[30,60,90].map(n=><button type="button" key={n} aria-pressed={days===n} className={days===n?'is-active':''} onClick={()=>{setDays(n);if(n===30&&(filter==='idle'||filter==='aging-unknown'))chooseFilter('all')}} title={'Последние '+n+' завершённых дней'}>{n===30?'1 месяц':n===60?'2 месяца':'3 месяца'}</button>)}</div>
      </div>
      <span className="coverage-date">Последние {days} дней{data?' · '+data.start.split('-').reverse().join('.')+' — '+data.end.split('-').reverse().join('.'):''}</span>
    </div>
    {loading&&<p className="demand-notice" role="status">Загрузка запасов…</p>}
    {error&&<p className="demand-notice" role="alert">{error}</p>}
    {exportError&&<p className="demand-notice" role="alert">{exportError}</p>}
    {data&&<>
      <div className="coverage-overview">
        <button type="button" className="coverage-overview-total" onClick={()=>chooseFilter('all')}><strong>{allModels.length}</strong><span>моделей · {rows.length} вариантов</span></button>
        <button type="button" className="coverage-overview-risk" onClick={()=>chooseFilter('attention')}><strong>{totals.attention}</strong><span>вариантов с сигналом риска</span></button>
        <button type="button" onClick={()=>chooseFilter('zero')}><strong>{totals.zero}</strong><span>без свободного остатка</span></button>
        {totals.check>0&&<button type="button" onClick={()=>chooseFilter('check')}><strong>{totals.check}</strong><span>нужно сверить</span></button>}
      </div>
      <div className="coverage-channel-summary" aria-label="Выдачи по каналам"><Metric label="Выдано всего" value={channels.issued+' шт.'}/><Metric label="Розница" value={channels.retail+' шт.'}/><Metric label="Опт" value={channels.wholesale+' шт.'}/><Metric label="Из них замены" value={channels.replacements+' шт.'}/>{channels.unknownChannel>0&&<Metric label="Канал неизвестен" value={channels.unknownChannel+' шт.'}/>}</div>
      {days>=60&&<div className="coverage-aging-summary">
        <div className="coverage-aging-title"><strong>Запасы без движения · {days} дней</strong><small>По подтверждённой истории остатка</small></div>
        <button type="button" className="coverage-aging-choice" aria-pressed={filter==='idle'} onClick={()=>chooseFilter('idle')}><Metric label="Без движения" value={channels.idleCount+' вар. · '+channels.idleQuantity+' шт.'}/></button>
        {data.agingCostsVisible&&<Metric label="По текущей себестоимости" value={channels.idleQuantity>channels.idleUnknownCost?fmt(channels.idleCost)+' ₸':'—'}/>}
        {data.agingCostsVisible&&channels.idleUnknownCost>0&&<Metric label="Без себестоимости" value={channels.idleUnknownCost+' шт.'}/>}
        <button type="button" className="coverage-aging-choice" aria-pressed={filter==='aging-unknown'} onClick={()=>chooseFilter('aging-unknown')}><Metric label="История не подтверждена" value={channels.agingUnknown+' вар.'}/></button>
        <small className="coverage-aging-note">Нет зарегистрированного движения с начала периода; это не точный возраст каждой единицы. {data.agingQuality&&(data.agingQuality.unlinkedMovements+data.agingQuality.unlinkedDispatch+data.agingQuality.unlinkedOrders>0)?'Есть операции без привязки к товару.':''}</small>
      </div>}
      {days===30&&<button type="button" className="coverage-extra-toggle coverage-aging-open" onClick={()=>{setDays(60);chooseFilter('idle')}}>Запасы без движения за 60 / 90 дней</button>}
      {!data.reserveModel&&<p className="demand-notice" role="alert">Учёт резервов не подтверждён. Дни запаса не рассчитываются.</p>}
      <div className="coverage-method">
        <span>{hasGaps?'История выдач неполная. Прогноз положительного остатка недоступен.':'Оценка запаса по обычной рознице. Полнота истории не гарантирована.'}</span>
        <details><summary>Как считается</summary><div><p>Остаток общий для розницы и опта. Выдачи — журнал отправок за вычетом отмен. Замены входят в общий отток и не прибавляются повторно.</p><p>Оценка дней запаса учитывает только обычные розничные выдачи: не менее 5 единиц, 3 дней и 3 заказов. При выявленных пробелах за период положительная оценка скрыта. Дни фактического наличия пока не учтены.</p><p>Сигнал: нет свободных при зарегистрированных выдачах либо оценка не более 7 дней. Небольшой остаток без устойчивых наблюдений сам по себе не означает дефицит. Прочерк — неизвестное значение.</p>{gaps&&<p>Без журнала: {gaps.unjournaledLines} · частично отражены: {gaps.partiallyJournaledLines??0} · без канала: {gaps.unknownChannelDispatches??0} · выдачи без привязки: {gaps.unidentifiedDispatches} · остатки без привязки: {gaps.unidentifiedStock}.</p>}</div></details>
      </div>
      <div className="coverage-list-head">
        <label className="coverage-search"><span>Поиск товара</span><input value={query} onChange={e=>{setQuery(e.target.value);setLimit(20);setExpanded(null)}} placeholder="Название, цвет или размер"/></label>
        <label className="coverage-filter"><span>Показать</span><select value={filter} onChange={e=>chooseFilter(e.target.value as Filter)}>{filters.map(f=><option key={f.key} value={f.key}>{f.title}</option>)}</select></label>
      </div>
      <div className="coverage-list-caption"><strong>{filters.find(f=>f.key===filter)?.title}</strong><span>{shown.length} моделей · {shown.reduce((n,g)=>n+g.rows.length,0)} вариантов{filter==='all'?' · дефицитные вверху':''}</span></div>
      <small className="coverage-report-scope">Отчёты включают варианты текущего фильтра и поиска. В раскрытой модели доступен весь ассортимент.</small>
      <div className="coverage-models">
        {shown.slice(0,limit).map(g=>{
          const open=expanded===g.key
          const full=modelsByKey.get(g.key)||g
          const matched=new Set(g.rows.map(r=>r.variantId))
          const m=totalsFor(full.rows)
          return <article className={'coverage-model'+(open?' is-open':'')} key={g.key}>
            <button type="button" className="coverage-model-head" aria-expanded={open} onClick={()=>setExpanded(open?null:g.key)}>
              <span className="coverage-model-name"><strong>{g.name}</strong><small>{g.rows.length===full.rows.length?full.rows.length+' вариантов':g.rows.length+' из '+full.rows.length+' найдено'}{m.risk?' · '+m.risk+' с риском':''}{m.checks?' · '+m.checks+' на сверку':''}{days>=60&&m.idleCount?' · '+m.idleCount+' без движения':''}</small>{m.risk>0&&<span className="coverage-model-alert">{full.rows.filter(r=>r.risk==='empty').length>0?'Есть закончившиеся варианты':'Риск дефицита'}</span>}</span>
              <Metric label={m.partial?'Свободно учтено':'Свободно'} value={m.free===null?'—':fmt(m.free)+' шт.'}/>
              <span className="coverage-metric"><small>Выдано за {days} дн.</small><b>{m.issued} шт.</b><small>Розница {m.retail} · опт {m.wholesale}</small></span>
              {filter==='idle'?<Metric label="Без движения в выборке" value={totalsFor(g.rows).idleQuantity+' шт.'}/>:<Availability rows={full.rows}/>}
              <span className="coverage-open-label">{open?'Свернуть ↑':'Варианты ↓'}</span>
            </button>
            {open&&<CompactVariants allowCost={!!data.agingCostsVisible} name={g.name} rows={full.rows} matched={matched} days={days} filtered={filter!=='all'||!!query.trim()}/>}
          </article>
        })}
        {!shown.length&&<div className="coverage-empty-message"><strong>{query?'Ничего не найдено':'Нет подходящих товаров'}</strong><p>{query?'Попробуйте изменить запрос.':'Можно посмотреть другие группы или все товары.'}</p>{filter!=='all'&&<button type="button" className="secondary" onClick={()=>chooseFilter('all')}>Все товары</button>}</div>}
      </div>
      {limit<shown.length&&<button type="button" className="demand-show-more" onClick={()=>setLimit(n=>n+20)}>Показать ещё модели ({shown.length-limit}) ↓</button>}
    </>}
  </section>
}
