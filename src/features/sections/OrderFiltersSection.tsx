// @ts-nocheck -- view extracted from the legacy monolith; typed view-models are the next refactor stage.
import {usePhone} from '../../components/mobile/MobileWorkspace'
import {useState} from 'react'
type SectionContext = Record<string, any>

export function OrderFiltersSection({ ctx }: { ctx: SectionContext }) {
  const {
    applyOrderPeriodPreset,
    busy,
    ChoicePills,
    filters,
    kaspiMode = false,
    ManagerPicker,
    orderPanel,
    orderPanelStyle,
    orderPeriodPreset,
    references,
    resetOrderFilters,
    sectorStyle,
    setFilters,
    workspaceSector = 'orders',
  } = ctx

  const [mobileFilters,setMobileFilters]=useState(false)
  const periodOptions = [
    ...(kaspiMode ? [{ value: 'all', label: 'Весь период' }] : []),
    { value: 'yesterday', label: 'Вчера' },
    { value: 'today', label: 'Сегодня' },
    { value: 'month', label: 'Этот месяц' },
    { value: 'year', label: 'Год' },
    { value: 'custom', label: 'Свой период' },
  ]

  const phone=usePhone()
  if(phone&&!kaspiMode){
    const count=[filters.managerId,filters.shippingStatus!=='all',filters.deliveryType&&filters.deliveryType!=='all'].filter(Boolean).length
    return <section className="phone-section phone-filter" id="filters" style={{...sectorStyle(workspaceSector),...orderPanelStyle("list")}}>
      <div className="phone-search">
        <input aria-label="Найти заказ" type="search" value={filters.q} onChange={e=>setFilters(f=>({...f,q:e.target.value}))} placeholder="Заказ, покупатель, телефон"/>
        <button aria-expanded={mobileFilters} type="button" className="secondary" onClick={()=>setMobileFilters(!mobileFilters)}>{mobileFilters?'Готово':<><span className="short-date">{periodOptions.find(o=>o.value===orderPeriodPreset)?.label?.replace('Этот месяц','Месяц').replace('Свой период','Даты')||'Даты'} · </span>Фильтры<span className="short-date"> и итог</span></>}{count?' · '+count:''}</button>
      </div>
      <div className={ctx.designB?'b-tabs b-period-phone':'phone-period'}>{periodOptions.map(o=><button className="secondary" type="button" key={o.value} aria-pressed={orderPeriodPreset===o.value} onClick={()=>applyOrderPeriodPreset(o.value)}>{o.value==='month'?'Месяц':o.value==='custom'?'Даты':o.label}</button>)}</div>
      {orderPeriodPreset==='custom'&&<div className="phone-pair">{['dateFrom','dateTo'].map((key,i)=><label key={key}>{i?'По':'С'}<input type="date" value={filters[key]} onChange={e=>setFilters(f=>({...f,[key]:e.target.value}))}/></label>)}</div>}
      {mobileFilters&&<div className="phone-menu">
        <label>Менеджер<ManagerPicker valueId={filters.managerId} valueName={filters.manager} options={references?.managerOptions||[]} placeholder="Все менеджеры" onChange={m=>setFilters(f=>({...f,managerId:m?.id||0,manager:m?.name||''}))}/></label>
        <label>Отправка<select value={filters.shippingStatus} onChange={e=>setFilters(f=>({...f,shippingStatus:e.target.value}))}>
          <option value="all">Все</option><option value="not_sent">Не отправлено</option><option value="sent">Отправлено</option>
        </select></label><button type="button" className="secondary" onClick={resetOrderFilters}>Сбросить фильтры</button>
      </div>}
    </section>
  }
  return (
    <article className={ctx.designB?'b-order-filter':`card wide sector-${workspaceSector} order-filter-card`} id={kaspiMode ? 'kaspi-filters' : 'filters'} style={{ ...sectorStyle(workspaceSector), ...(kaspiMode ? (orderPanel === 'list' ? {} : { display: 'none' }) : orderPanelStyle('list')) }}>
      <div className={ctx.designB?'b-order-controls':'orders-filter-panel'+(mobileFilters?' mobile-filters-open':'')}>
        {!ctx.designB&&<button type="button" className="secondary compact mobile-filter-toggle" aria-expanded={mobileFilters} onClick={()=>setMobileFilters(v=>!v)}>{mobileFilters?'Скрыть фильтры':'Фильтры'}{filters.managerId||filters.shippingStatus!=='all'||filters.deliveryType&&filters.deliveryType!=='all'?' •':''}</button>}
        <div className={ctx.designB?'b-period':'orders-period-row'}>
          <span className="orders-filter-title">Период:</span>
          <ChoicePills value={orderPeriodPreset} onChange={(value) => applyOrderPeriodPreset(value)} options={periodOptions} />
          {orderPeriodPreset === 'custom' ? (
            <div className="orders-date-range">
              <label><span>Начало периода</span><input type="date" value={filters.dateFrom} onChange={(event) => setFilters((current) => ({ ...current, dateFrom: event.target.value }))} /></label>
              <label><span>Конец периода</span><input type="date" value={filters.dateTo} onChange={(event) => setFilters((current) => ({ ...current, dateTo: event.target.value }))} /></label>
            </div>
          ) : null}
        </div>
        <div className={ctx.designB?'b-criteria':'orders-filter-grid orders-filter-grid-simple'}>
          <label className="order-filter-manager">
            <span>Менеджер</span>
            <ManagerPicker valueId={filters.managerId} valueName={filters.manager} options={references?.managerOptions || []} placeholder="Все менеджеры" onChange={(manager) => setFilters((current) => ({ ...current, managerId: manager?.id || 0, manager: manager?.name || '' }))} />
          </label>
          <label className="order-filter-shipping">
            <span>Отправка</span>
            <select value={filters.shippingStatus} onChange={(event) => setFilters((current) => ({ ...current, shippingStatus: event.target.value }))}>
              <option value="all">Все</option><option value="not_sent">Не отправлено</option><option value="sent">Отправлено</option>
            </select>
          </label>
          <label className={ctx.designB?'b-order-find':'wide-field order-search-main'}>
            <span>Поиск</span>
            <input value={filters.q} onChange={(event) => setFilters((current) => ({ ...current, q: event.target.value }))} placeholder="Заказ, клиент, менеджер, город, товар или комментарий" />
          </label>
        </div>
        <div className={ctx.designB?'b-apply':'actions orders-filter-actions'}>
          {kaspiMode ? (
            <button className={`secondary ${filters.deliveryType === 'zammler' ? 'is-active' : ''}`} type="button" aria-pressed={filters.deliveryType === 'zammler'} onClick={() => setFilters((current) => ({ ...current, deliveryType: current.deliveryType === 'zammler' ? 'all' : 'zammler' }))} disabled={busy}>Доставка: ЗАММЛЕР</button>
          ) : null}
          <button className="secondary" type="button" onClick={resetOrderFilters} disabled={busy}>Сбросить фильтр</button>
        </div>
      </div>
    </article>
  )
}
