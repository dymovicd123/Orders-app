// @ts-nocheck -- view extracted from the legacy monolith; typed view-models are the next refactor stage.
import {usePhone} from '../../components/mobile/MobileWorkspace'
import {readDraft} from '../../components/mobile/orderDraft'
import {useState} from 'react'
type SectionContext = Record<string, any>

export function OrdersHeaderSection({ ctx }: { ctx: SectionContext }) {
  const {
    kaspiMode = false,
    orderPanel,
    orderPanelOptions,
    sectorStyle,
    setEditorOpen,
    setOrderPanel,
    workspaceSector = 'orders',
  } = ctx

  const [mobileMore,setMobileMore]=useState(false)
  const phone=usePhone()
  if(phone&&!kaspiMode){
    const wholesale=orderPanelOptions.some(p=>p.kind==='wholesale-list')
    const list=wholesale?'wholesale-list':'list',create=wholesale?'wholesale-create':'create'
    const active=orderPanel===list
    const saved=active&&readDraft(ctx.draftUserId,wholesale)
    const options=orderPanelOptions.filter(p=>p.kind!==list&&p.kind!==create)
    function open(kind){setMobileMore(false);setOrderPanel(kind);if(kind!=='edit')setEditorOpen(false)}
    return <section id="orders-tabs" className="phone-section phone-orders-header" style={sectorStyle(workspaceSector)}>
      <div className={ctx.designB?'b-order-actions':'phone-buttons'}>
        {active?<button type="button" className={ctx.designB?'b-primary':'primary'} onClick={()=>open(create)}>{saved?'Продолжить заказ · '+saved.step+'/4':wholesale?'+ Оптовый заказ':'+ Создать заказ'}</button>:
          <button type="button" className="secondary" onClick={()=>open(list)}>← К заказам</button>}
        {options.length>0&&<button type="button" className="secondary" aria-expanded={mobileMore} onClick={()=>setMobileMore(v=>!v)}>{mobileMore?'Закрыть':'Операции ▾'}</button>}
      </div>
      {mobileMore&&<div className="phone-menu">{options.map(p=><button type="button" key={p.kind} className="secondary" aria-pressed={p.kind===orderPanel} onClick={()=>open(p.kind)}>{p.label}</button>)}</div>}
    </section>
  }
  return (
    <article className={ctx.designB?'b-order-head':`card wide sector-${workspaceSector} orders-workspace-header`} id={kaspiMode ? 'kaspi-orders-tabs' : 'orders-tabs'} style={sectorStyle(workspaceSector)}>
      {kaspiMode ? (
        <div className="order-panel-tabs" role="tablist" aria-label="Раздел Kaspi">
          <span className="soft-badge">Заказы Kaspi магазина · создаются через общий раздел «Заказы»</span>
        </div>
      ) : (
        <div className={ctx.designB?'b-tabs b-order-tabs':'order-panel-tabs'+(mobileMore?' mobile-order-nav-expanded':'')} role="tablist" aria-label="Разделы заказов">
          {orderPanelOptions.map((panel) => (
            <button
              key={panel.kind}
              data-order-panel={panel.kind}
              aria-pressed={orderPanel===panel.kind}
              className={ctx.designB&&['create','wholesale-create'].includes(panel.kind)?'b-primary':`secondary compact ${orderPanel === panel.kind ? 'is-active' : ''}`}
              type="button"
              onClick={() => {
                setMobileMore(false)
                setOrderPanel(panel.kind)
                if (panel.kind !== 'list') setEditorOpen(false)
              }}
              title={panel.help}
            >
              {panel.label}
            </button>
          ))}
          <button type="button" className="secondary compact mobile-order-nav-more" aria-expanded={mobileMore} onClick={()=>setMobileMore(v=>!v)}>{mobileMore?'Свернуть':'Ещё'}</button>
        </div>
      )}
    </article>
  )
}
