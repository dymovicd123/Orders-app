import {currentDetail,setHistoryDetail} from '../../components/mobile/orderHistory'
import {useDesign} from '../../design/Workspace'
import {useDesktopColumns} from '../../design/Columns'
import {useOrderColumns} from '../../components/mobile/OrderColumns'
import {usePhone} from '../../components/mobile/MobileWorkspace'
import {OrderCreativeCorrectionModal} from '../target/CreativePicker'
import { useEffect, useRef, useState } from 'react'
import type { OrderRecord } from '../../app/types'
import type { RetiredExchangePriceOption } from '../orders/orderCorrectionsActions'
import type { ReturnCancelChoice } from '../orders/orderDependentCancellationActions'
import type { OrderExchangeCancelPlan } from '../../app/orderExchangeCancellationPlan'
import type { OrderDeleteExchangeLine, OrderDeletePreview, OrderTableSectionContext } from '../orders/orderTableSectionContext'
import { LinkedTableScroll } from '../../components/tables/LinkedTableScroll'
import { projectOrderOperationalState } from '../../app/orderOperationalProjection'
import { isOrderShipmentCompleteForActions, projectOrderShipmentDisplay } from '../../app/orderShipmentProjection'
import { createOrderTableDispatchActions, type OrderTableDispatchDraft } from '../orders/orderTableDispatchActions'
import { OrderTableDispatchModal } from '../orders/OrderTableDispatchModal'
import { DeliveryExpenseModal } from '../orders/DeliveryExpenseFields'
import './OrderShipmentStatus.css'
type SectionContext = OrderTableSectionContext

export function OrdersTableSection({ ctx }: { ctx: SectionContext }) {
  const phone=usePhone()
  const {orders: designB}=useDesign()
  const desktop=useDesktopColumns(ctx.draftUserId,ctx.wholesaleMode,ctx.hideWholesaleMargin)
  const [detailTab,setDetailTab]=useState<'items'|'payments'|'info'|'history'>('items')
  const {mode:mobileMode, columns, picker}=useOrderColumns(ctx.wholesaleMode?'wholesale':ctx.kaspiMode?'kaspi':'retail',ctx.draftUserId,ctx.hideWholesaleMargin)
  const [mobileOrderId,setMobileOrderId]=useState<number|null>(()=>currentDetail(ctx.draftUserId))
  const [partial,setPartial]=useState(false)
  const [sort,setSort]=useState('original')
  useEffect(()=>{
    if(!phone)return
    const onBack=()=>{setMobileOrderId(currentDetail(ctx.draftUserId));setExtraActionsOrderId(null)}
    window.addEventListener('popstate',onBack)
    return ()=>window.removeEventListener('popstate',onBack)
  },[phone,ctx.draftUserId])
  const mobileListRef=useRef<HTMLDivElement>(null)
  const [creativeOrder,setCreativeOrder]=useState<OrderRecord|null>(null)
  const [deliveryExpenseOrder,setDeliveryExpenseOrder]=useState<OrderRecord|null>(null)
  const [expandedOrderPaymentCounts, setExpandedOrderPaymentCounts] = useState<Record<number, number>>({})
  const [extraActionsOrderId, setExtraActionsOrderId] = useState<number | null>(null)
  const [metadataDraft,setMetadataDraft]=useState<{
    order:OrderRecord;next:Record<string,string>;error:string;
  }|null>(null)
  // Historical old V2 pricing keeps its backend/audit for rare reconciliation,
  // but no longer clutters the everyday order menu.
  const showRetiredExchangePriceActions=false
  const [priceDraft, setPriceDraft] = useState<{order: OrderRecord; prices: Record<number,string>; error: string} | null>(null)
  const [oldExchangePriceDraft,setOldExchangePriceDraft] = useState<{
    order:OrderRecord; items:RetiredExchangePriceOption[]; itemId:number; price:string; error:string; loading:boolean;
  } | null>(null)
  const [exchangeChainDraft,setExchangeChainDraft] = useState<{
    order:OrderRecord;mode:'last'|'all';plan:OrderExchangeCancelPlan|null;error:string;loading:boolean;submitting:boolean;progress:string;
  } | null>(null)
  const [linkedAdminEditOrder,setLinkedAdminEditOrder] = useState<OrderRecord|null>(null)
  const [linkedPaymentDraft,setLinkedPaymentDraft]=useState<{
    order:OrderRecord;paymentId:number;method:string;reason:string;error:string;
  }|null>(null)
  const [returnCancelDraft,setReturnCancelDraft]=useState<{
    order:OrderRecord;choices:ReturnCancelChoice[];selectedId:number;loading:boolean;submitting:boolean;error:string;
  }|null>(null)
  const [dispatchDraft,setDispatchDraft] = useState<OrderTableDispatchDraft | null>(null)
  const [adminDeleteDraft,setAdminDeleteDraft] = useState<{
    order:OrderRecord;preview:OrderDeletePreview|null;error:string;loading:boolean;submitting:boolean;progress?:string;
    physicalAnswer?:'undecided'|'not_issued'|'issued';
  } | null>(null)
  const {
    correctMistakenOrderShipping,
    correctOrderMetadata,
    correctRecordedOrderItemPrice,
    correctRecordedOrderItemPrices,
    correctRecordedPaymentMethod,
    loadRetiredExchangePriceOptions,
    correctRetiredExchangePrice,
    loadOrderExchangeCancellationPlan,
    cancelOrderExchangeChain,
    loadOrderReturnCancellationChoices,
    cancelOrderReturnChoice,
    loadAdminOrderDeletePreview,
    deleteOrderAsAdmin,
    executeAdminDeleteChain,
    confirmAdminDeletePhysicalBeforeChain,
    expandedOrderItemCounts,
    expandOrderItems,
    filters,
    formatDateShort,
    formatMoney,
    handleEditOrder,
    handleOpenDebt,
    handleOpenExchange,
    handleOpenReturn,
    isAdmin,
    canManageOrderEdit,
    canCorrectPaymentMethod,
    kaspiMode = false,
    wholesaleMode = false,
    hideWholesaleMargin=false,
    onWholesaleMargin,
    ManagerBadge,
    apiFetch,
    askActionConfirmation,
    askStockResolution,
    onShipmentChange,
    onDeliveryExpenseChange,
    setMessage,
    setOrderCatalogResolutionOrder,
    openOrderStockHandover,
    normalizeSuggestion,
    ordinaryOrdersSeparated = false,
    orderFinanceBusy,
    orderFinanceReport,
    orderPanel,
    orderPanelStyle,
    orders,
    restoreArchivedOrder,
    savingOrder,
    sectorStyle,
    selectedOrderId,
    setExpandedOrderItemCounts,
    suggestionValues,
    summarizeOrderItemLines,
    summarizeOrderPaymentLines,
    summary,
    waitingDaysLabel,
    busy,
    changeOrderPage,
    orderPageInfo,
    workspaceSector = 'orders',
  } = ctx

  const {
    openDispatchDraft,
    openBlockedItemsInResolver,
    submitSelectedDispatch,
    confirmIssuedOnlyDispatch,
    cancelDispatchedLine,
  } = createOrderTableDispatchActions({
    dispatchDraft,
    setDispatchDraft,
    apiFetch,
    askStockResolution,
    askActionConfirmation,
    setMessage,
    onShipmentChange,
    onOpenCatalogResolution: (lookup) => {
      const current=orders.find(row => row.id===lookup.id)
      if(current) setOrderCatalogResolutionOrder(current)
      else setMessage('Заказ обновился. Перезагрузите список и откройте уточнение ещё раз.')
    },
  })

  const priceItems = priceDraft ? (priceDraft.order.items || []).filter(
    (item)=>Number(item.id)>0 && Number(item.quantity)>0,
  ) : []
  const priceChanges = priceItems.flatMap((item)=>{
    const nextText = priceDraft?.prices[Number(item.id)] ?? ''
    const next = Number(nextText)
    return nextText.trim() !== '' && Number.isSafeInteger(next) && next >= 0
      && next !== Number(item.unitPrice || 0) ? [{item,unitPrice:next}] : []
  })
  const priceDifference = priceChanges.reduce((sum:number,change)=>
    sum + Number(change.item.quantity || 0) *
      (change.unitPrice - Number(change.item.unitPrice || 0)),0)
  const priceHasInvalid = priceItems.some((item)=>{
    const value = priceDraft?.prices[Number(item.id)] ?? ''
    return value.trim()==='' || !Number.isSafeInteger(Number(value)) || Number(value)<0
  })
  // Ask only when the SERVER found recorded handover, not for every unshipped order.
  const physicalQuestionRequired=Boolean(adminDeleteDraft?.preview
    &&!adminDeleteDraft.preview.activeSaga
    &&(adminDeleteDraft.preview.requiresPhysicalFact
      ||((adminDeleteDraft.preview.appliedStockReview?.appliedCount ?? 0)>0
        &&adminDeleteDraft.preview.appliedStockReview?.allowed)))
  const deleteReasons = adminDeleteDraft?.preview
    ? [...new Set<string>(adminDeleteDraft.preview.reasons || [])].filter(reason=>
      !(adminDeleteDraft.preview?.canPreparePhysicalCorrection
        && reason.startsWith('Для цепочки с зафиксированной выдачей товара'))) : []


  const openLinkedPaymentCorrection=(order:OrderRecord)=>{
    const payment=Array.isArray(order.payments)?order.payments.find((p)=>Number(p.id)>0):null
    if(!payment)return
    setLinkedPaymentDraft({order,paymentId:Number(payment.id),method:String(payment.method||''),reason:'',error:''})
  }
  const openMetadataCorrection=(order:OrderRecord)=>setMetadataDraft({order,error:'',next:{
    orderDate:String(order.order_date||'').trim(),
    customerPhone:String(order.customer_phone||'').trim(),
    customerName:String(order.customer_name||'').trim(),
    city:String(order.city||'').trim(),
    deliveryType:String(order.delivery_type||'').trim(),
    comment:String(order.comment||'').trim(),
  }})
  const openPriceCorrection=(order:OrderRecord)=>setPriceDraft({order,error:'',
    prices:Object.fromEntries((order.items||[])
      .filter((item)=>Number(item.id)>0&&Number(item.quantity)>0)
      .map((item)=>[Number(item.id),String(item.unitPrice??0)])),
  })
  const openExchangeCancellation=(order:OrderRecord,mode:'last'|'all')=>{
    setExchangeChainDraft({order,mode,plan:null,error:'',loading:true,submitting:false,progress:''})
    void (async()=>{
      try{
        const plan=await loadOrderExchangeCancellationPlan(order,mode)
        setExchangeChainDraft(d=>d&&d.order.id===order.id&&d.mode===mode?{...d,plan,loading:false,error:''}:d)
      }catch(error){
        setExchangeChainDraft(d=>d&&d.order.id===order.id&&d.mode===mode
          ?{...d,plan:null,loading:false,error:error instanceof Error?error.message:'Проверка не удалась.'}:d)
      }
    })()
  }

  const openReturnCancel=(order:OrderRecord)=>{
    setReturnCancelDraft({order,choices:[],selectedId:0,loading:true,submitting:false,error:''})
    void(async()=>{
      try{
        const choices=await loadOrderReturnCancellationChoices(order)
        setReturnCancelDraft(d=>d&&d.order.id===order.id
          ?{...d,choices,selectedId:choices.find((choice)=>!choice.parentExchangeId)?.id||choices[0]?.id||0,
            loading:false,error:''}:d)
      }catch(error){
        setReturnCancelDraft(d=>d&&d.order.id===order.id
          ?{...d,choices:[],loading:false,error:error instanceof Error?error.message:'Не удалось загрузить возвраты.'}:d)
      }
    })()
  }

  useEffect(()=>{
    if (!phone || orderPanel!==(wholesaleMode?'wholesale-list':'list')) setMobileOrderId(null)
  },[orderPanel,phone,wholesaleMode])
  const mobileOrder=phone?orders.find(order=>order.id===mobileOrderId)||null:null
  function openMobileOrder(id:number|null){
    const previous=mobileOrderId
    setHistoryDetail(id)
    setMobileOrderId(id)
    setDetailTab('items')
    setExtraActionsOrderId(null)
    requestAnimationFrame(()=>{
      const region=mobileListRef.current
      const target=region?.querySelector<HTMLElement>(id===null?
        `tr[data-order-id="${previous}"] .mobile-order-open`:'.mobile-order-tools button')
      target?.focus({preventScroll:true})
      ;(id===null?target:region)?.scrollIntoView({block:id===null?'center':'start',behavior:'instant'})
    })
  }
  const visibleRows=phone?orders.filter(o=>!partial || projectOrderShipmentDisplay(o).state==='partial'):orders
  if(phone&&sort!=='original')visibleRows.sort((a,b)=>sort==='debt'?b.debt_amount-a.debt_amount:a.order_date.localeCompare(b.order_date))
  function renderOrder(order:OrderRecord,detail=false){
                      const projection = projectOrderOperationalState(order, { isAdmin })
                      const editProjection = canManageOrderEdit ? projectOrderOperationalState(order, { isAdmin: true }) : projection
                      const shipmentDisplay = projectOrderShipmentDisplay(order)
                      const shipmentLinesByItemIndex = new Map(shipmentDisplay.lines.map(line => [line.sourceIndex, line]))
                      const fullyShipped = isOrderShipmentCompleteForActions(order)
                      const visibleItemCount = Math.max(3, expandedOrderItemCounts[order.id] || 3)
                      const returnedHistoryItems = order.returnHistoryItems || []
                      const fullItemCount = Math.max(order.items.length, Number(order.item_count || 0)) + returnedHistoryItems.length
                      const itemSummary = summarizeOrderItemLines(
                        order.items,
                        visibleItemCount,
                        projection.workshopPending ? 'in_workshop' : 'ready',
                      )
                      const visibleReturnedHistory = returnedHistoryItems.slice(0,Math.max(0,visibleItemCount-itemSummary.lines.length))
                      const visiblePaymentCount = Math.max(2, expandedOrderPaymentCounts[order.id] || 2)
                      const paymentSummary = summarizeOrderPaymentLines(order.payments, visiblePaymentCount)
                      const retainedOnly = projection.retainedOnly
                      const archived = projection.archived
    const itemsContent=<>
                          {retainedOnly ? (
                            <div className="order-cell-stack">
                              <span className="soft-badge">Краткая история</span>
                              <small>{order.retained_summary_text || 'Детальные строки заказа очищены после сохранения сводки.'}</small>
                            </div>
                          ) : (
                            <div className={designB&&!kaspiMode?'b-products':'order-items-inline'}>
                              {itemSummary.lines.map((line, index) => (
                                <div className={designB&&!kaspiMode?'b-product':'order-item-chip order-item-card'} key={`${order.id}-summary-item-${index}`}>
                                  <div className={designB&&!kaspiMode?'b-product-title':'order-item-card-head'}>
                                    <strong>{line.productName}</strong>
                                    <span className={designB&&!kaspiMode?'b-quantity':'order-item-quantity-badge'}>× {line.quantity}</span>
                                  </div>
                                  {line.details ? <span className={designB&&!kaspiMode?'b-attributes':'order-item-card-details'}>{line.details}</span> : null}
                                  <small className={`order-item-shipment-status is-${shipmentLinesByItemIndex.get(index)?.state || 'unknown'}`}>{shipmentLinesByItemIndex.get(index)?.label || 'Не участвует в отправке'}</small>
                                  <div className={designB&&!kaspiMode?'b-product-meta':'order-item-chip-meta'}>
                                    <span className={`order-item-source-badge source-${normalizeSuggestion(line.source) === 'ЦЕХ' ? 'workshop' : normalizeSuggestion(line.source) === 'БУТИК' ? 'boutique' : 'warehouse'}`}>{line.source}</span>
                                    {line.isWorkshop ? (
                                      <span className={`workshop-readiness-pill ${line.workshopReady ? 'is-ready' : 'is-pending'}`}>
                                        {line.workshopReady ? 'Готово' : 'Не готово'}
                                      </span>
                                    ) : null}
                                  </div>
                                </div>
                              ))}
                              {visibleReturnedHistory.map((item,index)=>{
                                const details=[item.gender,item.color,item.material,item.length,item.size].filter(Boolean).join(' · ')
                                const isReceived=item.physicallyReturned&&Boolean(item.physicalReceivedAt)
                                const status=item.physicallyReturned
                                  ? isReceived
                                    ? item.restocked
                                      ? `Возвращён · принят ${item.receiptDestination==='boutique'?'в бутик':'на склад'}`
                                      : 'Возвращён · получен без добавления в остатки'
                                    : 'Возврат оформлен · ожидает физической приёмки'
                                  : item.action==='cancel_workshop_obligation'
                                    ? 'Отказ клиента · работа цеха сохранена'
                                    : 'Отменён до отправки · без физического прихода'
                                return <div className="order-item-chip order-item-card is-return-history"
                                  key={`${order.id}-returned-${item.orderItemId}-${index}`}>
                                  <div className={designB&&!kaspiMode?'b-product-title':'order-item-card-head'}>
                                    <strong>{item.productName}</strong>
                                    <span className={designB&&!kaspiMode?'b-quantity':'order-item-quantity-badge'}>× {item.quantity}</span>
                                  </div>
                                  {details?<span className={designB&&!kaspiMode?'b-attributes':'order-item-card-details'}>{details}</span>:null}
                                  <small className={`order-item-history-status ${item.physicallyReturned?'is-returned':'is-cancelled'}`}>
                                    {status}
                                  </small>
                                </div>
                              })}
                              {Math.max(0, fullItemCount - visibleItemCount) > 0 ? (
                                <button
                                  className="order-item-chip order-item-chip-more is-clickable"
                                  type="button"
                                  onClick={() => void expandOrderItems(order, visibleItemCount)}
                                >
                                  + ещё {Math.max(0, fullItemCount - visibleItemCount)}
                                </button>
                              ) : null}
                              {visibleItemCount > 3 && fullItemCount > 3 ? (
                                <button
                                  className="order-item-chip order-item-chip-collapse is-clickable"
                                  type="button"
                                  onClick={() => setExpandedOrderItemCounts((current) => { const next = { ...current }; delete next[order.id]; return next })}
                                >
                                  Скрыть
                                </button>
                              ) : null}
                            </div>
                          )}
                        </>
    const paymentsContent=<>
                          {retainedOnly ? (
                            <div className="order-cell-stack">
                              <small>Детали очищены</small>
                              <span>Оплат: {order.retained_payment_count || 0}</span>
                            </div>
                          ) : (
                            <div className="order-payments-inline">
                              {paymentSummary.lines.map((line, index) => (
                                <div className="order-payment-chip" key={`${order.id}-payment-summary-${index}`}>
                                  <strong>{line.title}</strong>
                                  <span>{line.meta}</span>
                                </div>
                              ))}
                              {paymentSummary.rest > 0 ? (
                                <button
                                  className="order-payment-chip order-payment-chip-more is-clickable"
                                  type="button"
                                  onClick={(event) => {
                                    event.stopPropagation()
                                    setExpandedOrderPaymentCounts((current) => ({ ...current, [order.id]: Math.min(order.payments.length, visiblePaymentCount + 5) }))
                                  }}
                                >
                                  + ещё {paymentSummary.rest}
                                </button>
                              ) : null}
                              {visiblePaymentCount > 2 && order.payments.length > 2 ? (
                                <button
                                  className="order-payment-chip order-payment-chip-more is-clickable"
                                  type="button"
                                  onClick={(event) => {
                                    event.stopPropagation()
                                    setExpandedOrderPaymentCounts((current) => { const next = { ...current }; delete next[order.id]; return next })
                                  }}
                                >
                                  Скрыть оплаты
                                </button>
                              ) : null}
                            </div>
                          )}
                        </>
    const actionsContent=<>
                          <div className="order-table-actions">
                            {retainedOnly ? <span className="soft-badge">Только история</span> : null}
                            {projection.canOpenStockHandover && order.stock_handover_review_needed ? (
                              <button
                                className="secondary compact order-stock-handover-trigger"
                                type="button"
                                disabled={savingOrder}
                                onClick={(event) => {
                                  event.stopPropagation()
                                  void openOrderStockHandover(order)
                                }}
                              >
                                {order.stock_handover_review_needed ? 'Проверить выдачу после ревизии' : 'Выдать готовые товары'}
                              </button>
                            ) : null}
                            {!detail && !retainedOnly && !archived && !projection.deleted && !fullyShipped ? (
                              <button className="secondary compact mobile-dispatch" type="button"
                                disabled={savingOrder} onClick={event=>{event.stopPropagation();openDispatchDraft(order)}}>
                                Отправить товары
                              </button>
                            ) : null}
                            {projection.canCorrectShipping && !(order.items||[]).some((item)=>item.shipmentSentQuantity!=null) ? (
                              <button
                                className="secondary compact"
                                type="button"
                                disabled={savingOrder}
                                onClick={(event) => {
                                  event.stopPropagation()
                                  void correctMistakenOrderShipping(order)
                                }}
                              >
                                Снять «Отправлен»
                              </button>
                            ) : null}
                            {!detail && !kaspiMode && projection.canOpenDebt ? (
                              <button className="secondary compact debt-action-button" type="button"
                                onClick={(event) => { event.stopPropagation(); handleOpenDebt(order) }}>Закрыть долг</button>
                            ) : null}
                            {projection.canOpenReturn ? (
                              <button
                                className="secondary compact"
                                type="button"
                                onClick={(event) => {
                                  event.stopPropagation()
                                  handleOpenReturn(order)
                                }}
                              >
                                Возврат
                              </button>
                            ) : null}
                            {projection.canOpenExchange ? (
                              <button
                                className="secondary compact"
                                type="button"
                                onClick={(event) => {
                                  event.stopPropagation()
                                  handleOpenExchange(order)
                                }}
                              >
                                Обмен
                              </button>
                            ) : null}
                            {projection.hasCommittedDownstreamOperation ? (
                              <span className="soft-badge">
                                {projection.hasCommittedReturn && projection.hasCommittedExchange
                                  ? 'Есть проведённые возврат и обмен'
                                  : projection.hasCommittedExchange
                                    ? 'Есть проведённый обмен'
                                    : projection.hasCommittedItemReturn
                                      ? 'Есть проведённый возврат'
                                      : 'Есть возврат денег'}
                              </span>
                            ) : null}
                            {(projection.canEdit || (isAdmin && projection.hasCommittedDownstreamOperation && !projection.deleted && !projection.archived) || (canManageOrderEdit && editProjection.canEdit) || (canManageOrderEdit && projection.hasCommittedDownstreamOperation && !projection.deleted && !projection.archived)) ? (
                              <button
                                className="primary compact"
                                type="button"
                                onClick={(event) => {
                                  event.stopPropagation()
                                  if(projection.canEdit)handleEditOrder(order, 'orders')
                                  else if(editProjection.canEdit)handleEditOrder(order, 'orders')
                                  else setLinkedAdminEditOrder(order)
                                }}
                              >
                                {editProjection.canEdit?'Редактировать':'Исправить заказ'}
                              </button>
                            ) : null}
                            {!retainedOnly && !archived && !projection.deleted ? (
                              <div className="order-extra-actions">
                                <button className="secondary compact" type="button" aria-expanded={extraActionsOrderId === order.id}
                                  onClick={(event) => { event.stopPropagation(); setExtraActionsOrderId((current) => current === order.id ? null : order.id) }}>
                                  Доп. действия
                                </button>
                                {extraActionsOrderId === order.id && canCorrectPaymentMethod(order) && order.payments?.some(p=>Number(p.id)>0) ? <button className="secondary compact" type="button" onClick={event=>{event.stopPropagation();openLinkedPaymentCorrection(order)}}>Изменить способ оплаты</button> : null}
                                {extraActionsOrderId === order.id ? <button className="secondary compact" type="button" onClick={event=>{event.stopPropagation();setDeliveryExpenseOrder(order)}}>Расход на доставку</button> : null}
                                {order.sales_channel!=='wholesale'&&extraActionsOrderId===order.id&&<button className="secondary compact" type="button" onClick={event=>{event.stopPropagation();setCreativeOrder(order)}}>Изменить крео</button>}
                                {extraActionsOrderId === order.id && fullyShipped ? (
                                  <button className="secondary compact" type="button" onClick={(event)=>{
                                    event.stopPropagation()
                                    openDispatchDraft(order)
                                  }}>История отправок / исправить ошибку</button>
                                ) : null}
                                {extraActionsOrderId === order.id ? (
                                  <button className="secondary compact" type="button"
                                    onClick={(event)=>{
                                      event.stopPropagation()
                                      openMetadataCorrection(order)
                                    }}>
                                    Исправить реквизиты
                                  </button>
                            ) : null}
                                {extraActionsOrderId === order.id && order.pricing_mode === 'itemized_v1' && Array.isArray(order.items) && order.items.some((item) => Number(item.id)>0 && Number(item.quantity)>0) ? (
                                  <button className="secondary compact" type="button" onClick={(event) => {
                                    event.stopPropagation()
                                    openPriceCorrection(order)
                                  }}>
                                    Исправить записанную цену
                                  </button>
                                ) : null}
                                {showRetiredExchangePriceActions && extraActionsOrderId === order.id && Number(order.committed_exchange_count||0)>0 ? (
                                  <button className="secondary compact" type="button" onClick={(event) => {
                                    event.stopPropagation()
                                    setOldExchangePriceDraft({order,items:[],itemId:0,price:'',error:'',loading:true})
                                    void (async()=>{
                                      try {
                                        const items=await loadRetiredExchangePriceOptions(order)
                                        if(!items.length) {
                                          setOldExchangePriceDraft({order,items:[],itemId:0,price:'',loading:false,
                                            error:'В этом заказе нет полностью выведенных старых позиций обмена, которые можно исправить без проверки цепочки.'})
                                          return
                                        }
                                        setOldExchangePriceDraft({order,items,itemId:items[0].orderItemId,
                                          price:String(items[0].currentRecordedUnitPrice),error:'',loading:false})
                                      } catch(error) {
                                        setOldExchangePriceDraft({order,items:[],itemId:0,price:'',loading:false,
                                          error:error instanceof Error?error.message:'Не удалось загрузить историю обмена.'})
                                      }
                                    })()
                                  }}>
                                    Исправить цену товара до обмена
                                  </button>
                                ) : null}
                                {extraActionsOrderId === order.id && Number(order.committed_exchange_count||0)>0 ? (
                                  <button className="secondary compact" type="button" onClick={(event)=>{
                                    event.stopPropagation()
                                    openExchangeCancellation(order,'last')
                                  }}>Отменить обмены</button>
                                ) : null}
                                {extraActionsOrderId === order.id && Number(order.committed_return_count||0)>0 ? (
                                  <button className="secondary compact" type="button" onClick={(event)=>{
                                    event.stopPropagation()
                                    openReturnCancel(order)
                                  }}>Отменить возврат</button>
                                ) : null}
                              </div>
                            ) : null}
                            {isAdmin && !retainedOnly && !archived ? (
                              <button
                                className="ghost danger compact"
                                type="button"
                                onClick={(event) => {
                                  event.stopPropagation()
                                  setAdminDeleteDraft({order,preview:null,error:'',loading:true,submitting:false,physicalAnswer:'undecided'})
                                  void (async()=>{
                                    try {
                                      const preview=await loadAdminOrderDeletePreview(order)
                                      setAdminDeleteDraft({order,preview,error:'',loading:false,submitting:false,physicalAnswer:'undecided'})
                                    } catch(error) {
                                      setAdminDeleteDraft({order,preview:null,loading:false,submitting:false,physicalAnswer:'undecided',
                                        error:error instanceof Error?error.message:'Не удалось проверить заказ.'})
                                    }
                                  })()
                                }}
                              >
                                Удалить
                              </button>
                            ) : null}
                            {isAdmin && archived && !retainedOnly ? (
                              <button
                                className="secondary compact"
                                type="button"
                                onClick={(event) => {
                                  event.stopPropagation()
                                  void restoreArchivedOrder(order)
                                }}
                              >
                                Вернуть
                              </button>
                            ) : null}
                          </div>
                        </>
    const marginContent=<><div className="order-cell-stack" style={{minWidth:145}}>
                          <small>Себестоимость</small><strong>{order.wholesaleMargin?.cost==null?'—':formatMoney(order.wholesaleMargin.cost)}</strong>
                          <small>Валовая прибыль</small><strong>{order.wholesaleMargin?.grossProfit==null?'—':formatMoney(order.wholesaleMargin.grossProfit)}</strong>
                          <span>{order.wholesaleMargin?.marginPercent==null?'Маржа —':`Маржа ${order.wholesaleMargin.marginPercent.toFixed(2)}%`}</span>
                          <button className="secondary compact" type="button" onClick={()=>onWholesaleMargin?.(order.id)}>По товарам</button>
                        </div></>

    if(detail)return <section className="mobile-order-screen" aria-label="Подробности заказа">
      <div className="mobile-order-summary"><div className="mobile-order-person"><div><h2>{order.customer_name||'Заказ без имени клиента'}</h2><small>{formatDateShort(order.order_date)}{!wholesaleMode&&order.manager_name?' · '+order.manager_name:''}</small></div><span className="mobile-order-stage">{retainedOnly?'История':archived||projection.deleted?projection.lifecycleLabel:fullyShipped?'Отправлен':shipmentDisplay.label}</span></div>
      {order.customer_phone&&<a className="mobile-order-phone" href={'tel:'+order.customer_phone}>{order.customer_phone}</a>}
      <div className={designB&&!kaspiMode?'b-money':'mobile-order-money'}><div><small>Сумма</small><strong>{formatMoney(order.total_amount)}</strong></div><div><small>Получено</small><strong>{formatMoney(projection.receivedAmount)}</strong></div><div><small>Долг</small><strong>{formatMoney(projection.debtAmount)}</strong></div></div>
      <div className="mobile-order-state-note">{projection.paymentLabel}{projection.workshopLabel?' · '+projection.workshopLabel:''}{projection.refundAmount>0?' · Возврат '+formatMoney(projection.refundAmount):''}</div></div>
      <section className="mobile-order-command" aria-label="Действия с заказом">
        {order.delivery_type&&<p>{[order.delivery_type,order.city].filter(Boolean).join(' · ')}</p>}
        {shipmentDisplay.state==='partial'&&<p>Отправлена часть. Проверьте оставшиеся позиции.</p>}
        {!retainedOnly&&!archived&&!projection.deleted&&<div className="phone-buttons">
          {!fullyShipped&&<button type="button" className={projection.workshopPending&&projection.canOpenDebt?'secondary':'primary'} disabled={savingOrder} onClick={()=>openDispatchDraft(order)}>{shipmentDisplay.state==='partial'?'Доотправить':projection.workshopPending?'Проверить готовность':'Отправить'}</button>}
          {!kaspiMode&&projection.canOpenDebt&&<button className={!fullyShipped&&!projection.workshopPending?'secondary':'primary'} type="button" onClick={()=>void handleOpenDebt(order)}>Принять оплату</button>}
        </div>}
        <details className="phone-secondary"><summary>Изменить, вернуть и другие действия</summary>{actionsContent}</details>
      </section>
      <div className={designB&&!kaspiMode?'b-tabs b-details-nav':'mobile-detail-tabs'} role="group" aria-label="Подробности заказа">{([['items','Товары'],['payments','Оплаты'],['info','Детали'],['history','История']] as const).map(([id,label])=><button type="button" key={id} aria-pressed={detailTab===id} onClick={()=>setDetailTab(id)}>{label}{id==='items'?' · '+fullItemCount:''}</button>)}</div>
      <div className="mobile-detail-content">{detailTab==='history'?<div className="mobile-order-info">
        <div><small>Создан</small><strong>{order.order_date}</strong></div>
        {order.shipping_date&&<div><small>Отправка</small><strong>{order.shipping_date}</strong></div>}
        <div><small>Возвраты</small><strong>{order.committed_return_count??'—'} · {formatMoney(projection.refundAmount)}</strong></div>
        <div><small>Обмены</small><strong>{order.committed_exchange_count??'—'}</strong></div>
        {order.returnHistoryItems?.map((r,i)=><div key={i}><small>{r.productName} · {r.quantity} шт.</small><strong>{r.physicallyReturned?'Принято'+(r.physicalReceivedAt?' · '+new Date(r.physicalReceivedAt).toLocaleString('ru-RU',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'}):''):'Нет отметки о приёмке'}</strong></div>)}
        {order.archived_at&&<div><small>Архив</small><strong>{order.archived_at}</strong></div>}
      </div>:detailTab==='items'?<>{itemsContent}</>:detailTab==='payments'?<>{paymentsContent}{projection.refundAmount>0&&<p>Возвращено: {formatMoney(projection.refundAmount)} · осталось {formatMoney(projection.netRetainedAmount)}</p>}{!order.payments.length&&!retainedOnly&&<p>Оплаты отсутствуют</p>}</>:<div className="mobile-order-info"><div><small>Номер</small><strong>{order.external_id}</strong></div><div><small>Дата</small><strong>{order.order_date}</strong></div>{!wholesaleMode&&<div><small>Менеджер</small><strong>{order.manager_name||'—'}</strong></div>}<div><small>Город</small><strong>{order.city||'—'}</strong></div><div><small>Доставка</small><strong>{order.delivery_type||'—'}</strong></div><div><small>Комментарий</small><strong>{order.comment||'—'}</strong></div><div><small>Статус</small><strong>{projection.lifecycleLabel} · {shipmentDisplay.label}</strong></div>{!fullyShipped&&<div><small>Ожидание</small><strong>{waitingDaysLabel(order)||'—'}</strong></div>}{wholesaleMode&&!hideWholesaleMargin&&marginContent}</div>}</div>
    </section>
    return (                      <tr
                        key={order.id}
                        data-order-id={order.id}
                        onClick={event=>{if(window.matchMedia('(max-width:820px)').matches&&!mobileOrder&&event.target instanceof Element&&!event.target.closest('button,input,select,textarea,a,label,summary,[role=button]'))openMobileOrder(order.id)}}
                        className={`${mobileOrder?.id===order.id?'mobile-order-selected':''} ${selectedOrderId === order.id ? 'row-active' : ''} ${archived ? 'row-archived' : ''} ${projection.hasCommittedDownstreamOperation ? 'row-returned' : ''}`}
                      >
                        <td data-col="order" data-label="Дата / заказ">
                          <button className="mobile-order-open" type="button" aria-label={`Открыть заказ ${order.external_id}`} onClick={()=>openMobileOrder(order.id)}><strong title={order.external_id}>{String(order.external_id).replace(/^ORD-\d{14}-([0-9a-f]{8})$/i,'№$1')}</strong><span>{order.customer_name||order.customer_phone||'—'}</span><small>{formatDateShort(order.order_date)}</small></button><div className="order-cell-stack order-desktop-copy">
                            <strong>{order.order_date}</strong>
                            <span>{order.external_id}</span>
                            {retainedOnly
                              ? <small>Краткая история{order.archived_at ? ` · ${formatDateShort(order.archived_at)}` : ''}</small>
                              : archived ? <small>Архив{order.archived_at ? ` · ${formatDateShort(order.archived_at)}` : ''}</small> : null}
                          </div>
                        </td>
                        {!wholesaleMode && <td data-col="manager" data-label="Менеджер"><ManagerBadge name={order.manager_name} colorKey={order.manager_color} compact /></td>}
                        <td data-col="client" data-label="Клиент">
                          <div className="order-cell-stack">
                            <strong>{order.customer_name || order.customer_phone || '—'}</strong>
                            <span>{order.customer_phone || '—'}</span>
                          </div>
                        </td>
                        <td data-col="city" data-label="Город">{order.city || '—'}</td>
                        <td data-col="items" data-label="Товары">{itemsContent}</td>
                        <td data-col="delivery" data-label="Доставка / комментарий">
                          <div className="order-cell-stack">
                            <strong>{order.delivery_type || '—'}</strong>
                            <small>{fullyShipped ? `Отправлено${order.shipping_date ? ` · ${order.shipping_date}` : ''}` : shipmentDisplay.label}</small>
                            <small>{order.comment || '—'}</small>
                          </div>
                        </td>
                        <td data-col="payments" data-label="Оплаты">{paymentsContent}</td>
                        <td data-col="total" data-label="Сумма">{formatMoney(order.total_amount)}</td>
                        <td data-col="received" data-label="Получено">
                          <div className="order-cell-stack">
                            <strong>{formatMoney(projection.receivedAmount)}</strong>
                            {projection.refundAmount > 0 ? (
                              <small>Возвращено {formatMoney(projection.refundAmount)} · осталось {formatMoney(projection.netRetainedAmount)}</small>
                            ) : null}
                          </div>
                        </td>
                        <td data-col="debt" data-label="Долг" data-due={projection.debtAmount>0||undefined}>{formatMoney(projection.debtAmount)}</td>
                        {wholesaleMode && !hideWholesaleMargin && <td data-col="margin" data-label="Себестоимость / прибыль">{marginContent}</td>}
                        <td data-col="status" data-label="Статус">
                          <div className="order-mobile-status"><span className={retainedOnly||archived||projection.deleted?'mobile-status-neutral':fullyShipped?'mobile-status-sent':'mobile-status-neutral'}>{retainedOnly?'История':archived||projection.deleted?projection.lifecycleLabel:fullyShipped?'Отправлен':shipmentDisplay.state==='partial'?(mobileMode==='delivery'||(mobileMode==='custom'&&columns.length===3)?'Выдана часть':shipmentDisplay.label):projection.workshopPending?'В цехе':shipmentDisplay.label==='Не отправлен' && (mobileMode==='delivery'||(mobileMode==='custom'&&columns.length===3))?'Ждёт отправки':shipmentDisplay.label}</span>{!retainedOnly&&!archived&&!projection.deleted&&<small className={projection.debtAmount>0?'mobile-status-debt':''}>{projection.paymentLabel}</small>}{!retainedOnly&&projection.hasCommittedDownstreamOperation&&<small>{projection.hasCommittedExchange?'Обмен':'Возврат'}</small>}</div><div className="order-desktop-copy">{retainedOnly ? (
                            <div className="order-status-stack">
                              <span className="status-pill status-neutral">Краткая история</span>
                              <small>Без детальных операций</small>
                            </div>
                          ) : (
                            <div className="order-status-stack">
                              <span className={`status-pill ${projection.paymentClass}`}>{projection.paymentLabel}</span>
                              <span className={`status-pill ${fullyShipped || shipmentDisplay.state === 'sent' ? 'status-online' : shipmentDisplay.state === 'partial' ? 'status-warning' : 'status-neutral'}`}>{fullyShipped ? 'Отправлен' : shipmentDisplay.label}</span>
                              {projection.workshopLabel ? <small>{projection.workshopLabel}</small> : null}
                              {!fullyShipped ? <small>{waitingDaysLabel(order)}</small> : null}
                              {!(fullyShipped && projection.lifecycleLabel === 'Активен') ? <small>{projection.lifecycleLabel}</small> : null}
                            </div>
                          )}</div>
                        </td>
                        <td data-col="actions" data-label="Действия">{actionsContent}</td>
                      </tr>)
  }
  const kaspiAverageCheck = summary.count > 0 ? Math.round(summary.total / summary.count) : 0

  return (
    <article className={designB&&!kaspiMode?'b-orders':`card wide sector-${workspaceSector}`} id={wholesaleMode?'wholesale-orders-table':kaspiMode ? 'kaspi-orders' : 'orders'} style={{ ...sectorStyle(workspaceSector), ...(wholesaleMode ? orderPanelStyle('wholesale-list') : kaspiMode ? (orderPanel === 'list' ? {} : { display: 'none' }) : orderPanelStyle('list')) }}>
              {(!designB||kaspiMode)&&<div className="card-label">{wholesaleMode?'Оптовые заказы':kaspiMode ? 'Kaspi-заказы' : 'Таблица заказов'}</div>}
              {wholesaleMode||designB&&!kaspiMode?null:<div className="card-meta">{kaspiMode ? 'Заказы Kaspi по выбранным фильтрам.' : 'Заказы по выбранному периоду и фильтрам.'}</div>}
              {wholesaleMode ? null : kaspiMode ? (
                <div className="orders-finance-summary-shell">
                  <div className="orders-finance-summary-head">
                    <div><strong>Kaspi · сводка</strong><span>{filters.dateFrom || filters.dateTo ? `${filters.dateFrom ? formatDateShort(filters.dateFrom) : 'начало'} — ${filters.dateTo ? formatDateShort(filters.dateTo) : 'сегодня'}` : 'Весь период'}</span></div>
                    <span className="soft-badge success-soft">Только КАСПИ МАГАЗИН</span>
                  </div>
                  <div className="orders-finance-summary-grid">
                    <article className="orders-finance-summary-card is-sales">
                      <div className="orders-finance-summary-card-head"><span>Продажи</span><small>по текущим фильтрам</small></div><div className="orders-finance-summary-main">{formatMoney(summary.total)}</div>
                      <div className="orders-finance-summary-lines"><div><span>Заказов</span><strong>{summary.count}</strong></div><div><span>Средний чек</span><strong>{formatMoney(kaspiAverageCheck)}</strong></div></div>
                    </article>
                    <article className="orders-finance-summary-card is-money">
                      <div className="orders-finance-summary-card-head"><span>Получено</span><small>подтверждённые оплаты</small></div><div className="orders-finance-summary-main">{formatMoney(summary.received)}</div>
                      <div className="orders-finance-summary-lines"><div><span>Возвращено</span><strong>{formatMoney(summary.returns)}</strong></div><div><span>Оплата</span><strong>КАСПИ МАГАЗИН</strong></div></div>
                    </article>
                    <article className="orders-finance-summary-card is-current">
                      <div className="orders-finance-summary-card-head"><span>Ожидаем оплату</span><small>текущий долг</small></div><div className="orders-finance-summary-main">{formatMoney(summary.debt)}</div>
                      <div className="orders-finance-summary-lines"><div><span>Заказов с долгом</span><strong>{summary.debtOrders}</strong></div><div><span>Доставка</span><strong>считается отдельно</strong></div></div>
                    </article>
                  </div>
                </div>
              ) : ordinaryOrdersSeparated ? (
                mobileOrder?null:phone?<details className="phone-list-summary order-list-totals" data-custom={partial||sort!=='original'}><summary>Заказов · {summary.count}　{partial?'Частичные · '+visibleRows.length:'Итоги и отбор'}</summary>
                  <p>Продажи {formatMoney(summary.total)} · долг {formatMoney(summary.debt)}</p>
                  <label><input type="checkbox" checked={partial} onChange={e=>setPartial(e.target.checked)}/> Только частичные на этой странице</label>
                  <select aria-label="Порядок на странице" value={sort} onChange={e=>setSort(e.target.value)}><option value="original">Исходный порядок</option><option value="oldest">На странице · старые сначала</option><option value="debt">На странице · долг по убыванию</option></select>
                  {partial&&!visibleRows.length&&<p>На этой странице нет частичных отправок.</p>}
                </details>:<div className="orders-current-filter-note">
                  Найдено <strong>{summary.count}</strong> · сумма <strong>{formatMoney(summary.total)}</strong> · долг <strong>{formatMoney(summary.debt)}</strong>
                </div>
              ) : orderFinanceReport && orderFinanceReport.startDate === filters.dateFrom && orderFinanceReport.endDate === filters.dateTo ? (() => {
                const grossReceived = Number(orderFinanceReport.overview.grossReceived ?? orderFinanceReport.overview.totalReceived ?? 0)
                const totalReturned = Number(orderFinanceReport.overview.totalReturned ?? orderFinanceReport.overview.totalReturns ?? 0)
                const netReceived = grossReceived - totalReturned
                return (
                  <div className="orders-finance-summary-shell">
                    <div className="orders-finance-summary-head">
                      <div>
                        <strong>Понятная сводка</strong>
                        <span>{formatDateShort(orderFinanceReport.startDate)} — {formatDateShort(orderFinanceReport.endDate)}</span>
                      </div>
                      {orderFinanceBusy ? <span className="soft-badge">Обновляю...</span> : <span className="soft-badge success-soft">Актуальные данные</span>}
                    </div>
                    <div className="orders-finance-summary-grid">
                      <article className="orders-finance-summary-card is-sales">
                        <div className="orders-finance-summary-card-head"><span>Продажи за период</span><small>по дате заказа</small></div>
                        <div className="orders-finance-summary-main">{formatMoney(orderFinanceReport.overview.totalSales)}</div>
                        <div className="orders-finance-summary-lines">
                          <div><span>Заказов</span><strong>{orderFinanceReport.overview.orderCount}</strong></div>
                          <div><span>Средний чек</span><strong>{formatMoney(orderFinanceReport.overview.avgCheck)}</strong></div>
                        </div>
                      </article>
                      <article className="orders-finance-summary-card is-money">
                        <div className="orders-finance-summary-card-head"><span>Деньги за период</span><small>по фактической дате операции</small></div>
                        <div className="orders-finance-summary-main">{formatMoney(netReceived)}</div>
                        <div className="orders-finance-summary-lines">
                          <div><span>Поступило</span><strong>{formatMoney(grossReceived)}</strong></div>
                          <div><span>Возвращено</span><strong>{formatMoney(totalReturned)}</strong></div>
                        </div>
                      </article>
                      <article className="orders-finance-summary-card is-current">
                        <div className="orders-finance-summary-card-head"><span>Состояние сейчас</span><small>не зависит от периода</small></div>
                        <div className="orders-finance-summary-main">{formatMoney(orderFinanceReport.overview.currentDebt)}</div>
                        <div className="orders-finance-summary-lines">
                          <div><span>Заказов с долгом</span><strong>{orderFinanceReport.overview.currentDebtOrders}</strong></div>
                          <div><span>Позиций в цехе по таблице</span><strong>{summary.workshop}</strong></div>
                        </div>
                      </article>
                    </div>
                    <div className="orders-current-filter-note">
                      По текущим фильтрам в таблице: <strong>{summary.count}</strong> заказов · <strong>{formatMoney(summary.total)}</strong>.
                    </div>
                  </div>
                )
              })() : (
                <div className="orders-finance-summary-loading">
                  <strong>{orderFinanceBusy ? 'Обновляю финансовую сводку...' : 'Финансовая сводка пока не загрузилась'}</strong>
                  <span>Таблица заказов остаётся доступной; сводка появится автоматически.</span>
                </div>
              )}
              {designB&&!phone&&!kaspiMode&&desktop.picker}
              <div data-desktop-off={designB&&!kaspiMode&&!phone?desktop.hidden:undefined} ref={mobileListRef} className={'mobile-order-workspace'+(mobileOrder?' mobile-order-detail-open':'')} data-mobile-mode={mobileMode} data-columns={columns.join(" ")} data-count={columns.length}>
              <div className="mobile-order-tools">{mobileOrder?<><button type="button" className="secondary compact" onClick={()=>openMobileOrder(null)}>← К заказам</button><strong className="mobile-detail-id">{mobileOrder.external_id}</strong></>:picker}</div>
              {!mobileOrder&&mobileMode==='all'&&<p className="mobile-order-scroll-note">Листайте таблицу в стороны · номер заказа закреплён</p>}
              {mobileOrder?renderOrder(mobileOrder,true):<LinkedTableScroll className="orders-table-shell" ariaLabel="Горизонтальная прокрутка таблицы заказов">
                <table className="data-table order-list-table">
                  <thead>
                    <tr>
                      <th data-col="order"><span className="order-desktop-copy">Дата / заказ</span><span className="order-mobile-copy">Заказ / клиент</span></th>
                      {!wholesaleMode && <th data-col="manager">Менеджер</th>}
                      <th data-col="client">Клиент</th>
                      <th data-col="city">Город</th>
                      <th data-col="items">Товары</th>
                      <th data-col="delivery"><span className="order-desktop-copy">Доставка / комментарий</span><span className="order-mobile-copy">Доставка</span></th>
                      <th data-col="payments">Оплаты</th>
                      <th data-col="total">Сумма</th>
                      <th data-col="received">Получено</th>
                      <th data-col="debt">Долг</th>
                      {wholesaleMode && !hideWholesaleMargin && <th data-col="margin">Себестоимость / прибыль</th>}
                      <th data-col="status">Статус</th>
                      <th data-col="actions">Действия</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleRows.length ? visibleRows.map(order=>renderOrder(order)) : (                      <tr>
                        <td colSpan={12} className="empty-state">
                          Заказы не найдены. Попробуйте очистить фильтры.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </LinkedTableScroll>}</div>
              {<div className="clients-stream-footer orders-pagination-footer">
                <span>
                  {orderPageInfo?.totalCount
                    ? `Показано ${orderPageInfo.offset + 1}–${Math.min(orderPageInfo.offset + orders.length, orderPageInfo.totalCount)} из ${orderPageInfo.totalCount}`
                    : 'Подходящих заказов нет'}
                </span>
                <div className="toolbar-actions">
                  <button className="secondary compact" type="button" disabled={busy || !orderPageInfo?.hasPrevious} onClick={() => void changeOrderPage('previous')}>Назад</button>
                  <button className="secondary compact" type="button" disabled={busy || !orderPageInfo?.hasMore} onClick={() => void changeOrderPage('next')}>Дальше</button>
                </div>
              </div>}
              {adminDeleteDraft ? (
                <div className="modal-backdrop" role="presentation" onMouseDown={(event)=>{
                  if(event.target===event.currentTarget&&!adminDeleteDraft.submitting)setAdminDeleteDraft(null)
                }}>
                  <div className="modal-card" role="dialog" aria-modal="true"
                    aria-label="Проверка последствий удаления заказа"
                    style={{maxWidth:760,maxHeight:'min(90vh,820px)',overflowY:'auto'}}>
                    <div className="modal-head">
                      <div>
                        <div className="card-label">Только администратор · аннулирование ошибочной записи</div>
                        <h3>Удалить заказ {adminDeleteDraft.order.external_id}</h3>
                      </div>
                      <button className="ghost compact" type="button" disabled={adminDeleteDraft.submitting}
                        onClick={()=>setAdminDeleteDraft(null)}>Закрыть</button>
                    </div>
                    <p className="muted">Проверьте, какие операции будут отменены. Изменения запишутся в историю с защитой от повторного выполнения.</p>
                    {adminDeleteDraft.loading ? <p>Собираю полные последствия…</p> : null}
                    {adminDeleteDraft.error ? <p role="alert" className="error">{adminDeleteDraft.error}</p> : null}
                    {adminDeleteDraft.preview ? (
                      <>
                        <div style={{border:'1px solid var(--border,#dce1e8)',padding:12,borderRadius:10,margin:'12px 0'}}>
                          <strong>{adminDeleteDraft.preview.activeSaga
                            ? 'Есть незавершённое удаление — его можно безопасно продолжить'
                            : adminDeleteDraft.preview.canAttemptDelete
                              ? 'Готово к удалению'
                              : adminDeleteDraft.preview.canStartChain
                                ? 'Связанные операции будут отменены последовательно'
                                : 'Нужно уточнение перед удалением'}</strong>
                          {adminDeleteDraft.progress ? <p role="status">Выполнено: {adminDeleteDraft.progress}</p> : null}
                        </div>
                        {physicalQuestionRequired ? (
                          <section style={{borderTop:'1px solid var(--border,#dce1e8)',paddingTop:14,marginTop:16}}>
                            <h4>Товар действительно передавался клиенту?</h4>
                            <p className="muted">
                              {adminDeleteDraft.preview?.requiresPhysicalFact
                                ||(adminDeleteDraft.preview?.appliedStockReview?.appliedCount ?? 0)>0
                                ?'В учёте есть движения товара или отметки выдачи.'
                                :'В учёте нет подтверждённой выдачи.'}
                              {' '}Перед удалением подтвердите, что произошло на самом деле.
                            </p>
                            <div style={{display:'grid',gap:10}}>
                              <label style={{display:'flex',alignItems:'start',gap:9,cursor:'pointer'}}>
                                <input type="radio" name="admin-delete-physical-answer"
                                  checked={adminDeleteDraft.physicalAnswer==='not_issued'}
                                  disabled={adminDeleteDraft.submitting}
                                  onChange={()=>setAdminDeleteDraft(d=>d?{...d,physicalAnswer:'not_issued',error:''}:d)}/>
                                <span><strong>Нет, товар не передавался</strong>
                                  <span className="muted" style={{display:'block'}}>
                                    Проверить и аннулировать ошибочные складские движения, не дублируя уже выполненные корректировки.
                                  </span></span>
                              </label>
                              <label style={{display:'flex',alignItems:'start',gap:9,cursor:'pointer'}}>
                                <input type="radio" name="admin-delete-physical-answer"
                                  checked={adminDeleteDraft.physicalAnswer==='issued'}
                                  disabled={adminDeleteDraft.submitting}
                                  onChange={()=>setAdminDeleteDraft(d=>d?{...d,physicalAnswer:'issued',error:''}:d)}/>
                                <span><strong>Да, товар был передан клиенту</strong></span>
                              </label>
                            </div>
                            {adminDeleteDraft.physicalAnswer==='issued'?(
                              <div role="status" style={{marginTop:12}}>
                                Если клиент действительно получил товар, обычно удалять заказ не нужно.
                                Исправьте ошибочные реквизиты или цену через редактирование заказа.
                                При фактическом возврате товара используйте операцию возврата.
                                <div style={{marginTop:10}}>
                                  <button type="button" className="secondary compact"
                                    onClick={()=>{const order=adminDeleteDraft.order;setAdminDeleteDraft(null);handleEditOrder(order)}}>
                                    Перейти к редактированию заказа
                                  </button>
                                </div>
                              </div>
                            ):null}
                          </section>
                        ):null}
                        <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,225px),1fr))',gap:14}}>
                          <section>
                            <h4>Финансы</h4>
                            <p>Стоимость ошибочного заказа: <strong>{formatMoney(adminDeleteDraft.preview.impact?.saleAmount||0)} ₸</strong></p>
                            <p>Долг по заказу будет аннулирован: <strong>{formatMoney(adminDeleteDraft.preview.impact?.debtAmount||0)} ₸</strong></p>
                            <p>Аннулируются оплаты: <strong>{formatMoney(adminDeleteDraft.preview.impact?.paymentReversal||0)} ₸</strong></p>
                            <p>Аннулируются возвраты: <strong>{formatMoney(adminDeleteDraft.preview.impact?.refundReversal||0)} ₸</strong></p>
                            <p>Итог корректировки поступлений: <strong>
                              {(adminDeleteDraft.preview.impact?.netMoneyReversal||0)>0?'+':''}
                              {formatMoney(adminDeleteDraft.preview.impact?.netMoneyReversal||0)} ₸
                            </strong></p>
                          </section>
                          <section>
                            <h4>Склад</h4>
                            <p>Снимутся активные резервы: <strong>
                              {(adminDeleteDraft.preview.impact?.reservations||[])
                                .filter((x)=>x.action==='release_reserve')
                                .reduce((sum:number,x)=>sum+x.quantity,0)} шт.</strong></p>
                            <p>Учётных отметок выдачи: <strong>{adminDeleteDraft.preview.issuedQuantity} шт.</strong></p>
                            {(adminDeleteDraft.preview.appliedStockReview?.reversals||[]).length ? (
                              <div style={{borderTop:'1px solid var(--border,#dce1e8)',paddingTop:10,marginTop:10}}>
                                <strong>Отмена складских событий обмена</strong>
                                <p className="muted">При нулевом списании отмена снимет ошибочную учётную выдачу, не прибавляя товар к остатку.
                                  Реальные списания и резервы обрабатываются отдельно.</p>
                                <ul style={{paddingLeft:18}}>
                                  {adminDeleteDraft.preview.appliedStockReview?.reversals.map((effect)=>(
                                    <li key={effect.eventId}>
                                      <strong>{effect.name}</strong> ·
                                      {' '}{effect.source==='warehouse'?'Склад':
                                        effect.source==='boutique'?'Бутик':effect.source} ·
                                      {effect.bookkeepingFulfillmentOnly
                                        ?<> · <strong>Учётная выдача без списания (0 шт.).</strong> Физический остаток не изменится.</>
                                        :effect.alreadyCompensated
                                        ?<> · списание уже компенсировано корректировкой выдачи
                                            #{effect.correctionMovementId}. <strong>Физический остаток не изменится.</strong></>
                                        :<> · отмена списания: <strong>+{effect.physicalRestore} шт.</strong> к остатку</>}
                                      {effect.reserveRelease>0?<span> · освободится резерв: <strong>{effect.reserveRelease} шт.</strong></span>:null}
                                      <div className="muted">Обмен #{effect.exchangeId} · складская операция #{effect.eventId}</div>
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            ) : null}
                            <p className="muted">Снятие резерва само по себе не прибавляет товар к физическому остатку.
                              Если по обмену было отдельное физическое списание, его безопасное сторно показано выше.
                              Более поздняя ревизия не будет перезаписана.</p>
                          </section>
                        </div>
                        <section style={{marginTop:14}}>
                          <h4>Оплаты, которые будут аннулированы</h4>
                          {(adminDeleteDraft.preview.impact?.payments||[]).length ? (
                            <ul>{adminDeleteDraft.preview.impact.payments.map((payment)=>(
                              <li key={payment.id}>#{payment.id} · {payment.date||'Без даты'} ·
                                {' '}{payment.method}: <strong>{formatMoney(payment.amount)} ₸</strong></li>
                            ))}</ul>
                          ) : <p className="muted">Оплат нет.</p>}
                          <h4>Возвраты денег</h4>
                          {(adminDeleteDraft.preview.impact?.refunds||[]).length ? (
                            <ul>{adminDeleteDraft.preview.impact.refunds.map((refund)=>(
                              <li key={refund.id}>Возврат #{refund.id} · {refund.date||'Без даты'} ·
                                {' '}{refund.method}: <strong>{formatMoney(refund.amount)} ₸</strong></li>
                            ))}</ul>
                          ) : <p className="muted">Действующих возвратов денег нет.</p>}
                        </section>
                        <section>
                          <h4>Обмены и возвраты товаров</h4>
                          {adminDeleteDraft.preview.chainPlan?.steps?.length ? (
                            <ol style={{display:'grid',gap:12,paddingLeft:22}}>
                              {adminDeleteDraft.preview.chainPlan.steps.map((step)=>{
                                const exchange=step.type==='exchange'
                                  ?(adminDeleteDraft.preview?.impact?.exchanges||[]).find((item)=>item.id===step.id)
                                  :null
                                const exchangeSource=(source:string)=>source==='not_issued'?'не выдавался'
                                  :source==='warehouse'?'склад':source==='boutique'?'бутик'
                                    :source==='workshop'?'цех':source==='pending'?'ожидает подтверждения'
                                      :source||''
                                const renderExchangeItems=(items:OrderDeleteExchangeLine[],label:string)=>(
                                  <div style={{flex:'1 1 230px',minWidth:0}}>
                                    <div style={{fontWeight:600,marginBottom:6}}>{label}</div>
                                    {items.length ? (
                                      <ul style={{margin:'0 0 0 18px',padding:0,display:'grid',gap:7}}>
                                        {items.map((item,i:number)=>{
                                          const attributes=[item.color,item.size,item.material,item.length]
                                            .map((v:unknown)=>String(v||'').trim()).filter(Boolean)
                                          return <li key={item.id||i}>
                                            <strong>{item.quantity} шт. · {item.name}</strong>
                                            {attributes.length?<div className="muted">{attributes.join(' · ')}</div>:null}
                                            {item.source?<div className="muted">Учёт: {exchangeSource(item.source)}</div>:null}
                                          </li>
                                        })}
                                      </ul>
                                    ):<p className="muted" style={{margin:0}}>
                                      В истории нет сохранённых позиций. Проверьте состав обмена.
                                    </p>}
                                  </div>
                                )
                                return <li key={step.type+':'+step.id}>
                                  {step.type==='exchange' ? (
                                    <div style={{border:'1px solid var(--border,#dce1e8)',borderRadius:10,padding:12}}>
                                      <strong>Отменить обмен #{step.id}</strong>
                                      {exchange?.date?<span className="muted"> · {exchange.date}</span>:null}
                                      {step.requiresManualReview?<p className="muted">Требуется проверка истории</p>:null}
                                      {exchange?<>
                                        <div style={{display:'flex',flexWrap:'wrap',gap:16,marginTop:12}}>
                                          {renderExchangeItems(exchange.oldItems||[],'Заменяемые товары')}
                                          {renderExchangeItems(exchange.newItems||[],'Товары взамен')}
                                        </div>
                                        <div style={{marginTop:12}}>
                                          {exchange.financialAction==='extra_payment'&&exchange.financialAmount>0
                                            ?<>Будет аннулирована доплата: <strong>{formatMoney(exchange.financialAmount)} ₸</strong></>
                                            :exchange.financialAction==='refund'&&exchange.financialAmount>0
                                              ?<>Будет аннулирован возврат разницы: <strong>{formatMoney(exchange.financialAmount)} ₸</strong></>
                                              :<span className="muted">Без доплаты или возврата разницы</span>}
                                          {exchange.paymentMethod&&exchange.financialAmount>0
                                            ?<span className="muted"> · {exchange.paymentMethod}</span>:null}
                                        </div>
                                        {exchange.comment?<p className="muted" style={{margin:'8px 0 0'}}>
                                          Комментарий: {exchange.comment}</p>:null}
                                      </>:<p className="muted">Подробности обмена не найдены в истории.</p>}
                                    </div>
                                  ):<>
                                    Отменить возврат #{step.id}
                                    {step.requiresManualReview?' — требуется проверка истории':''}
                                  </>}
                                </li>
                              })}
                            </ol>
                          ) : <p className="muted">Связанных операций для отмены нет.</p>}
                          {(adminDeleteDraft.preview.chainPlan?.generatedExchangeRefundIds||[]).length ? (
                            <p className="muted">Возвраты денег, созданные обменами:
                              {' '}{adminDeleteDraft.preview.chainPlan.generatedExchangeRefundIds.map((id:number)=>'#'+id).join(', ')}.
                              Они отменяются вместе с обменом, без повторного сторно.</p>
                          ) : null}
                        </section>
                        <section>
                          <h4>Резервы и складские движения по позициям</h4>
                          {(adminDeleteDraft.preview.impact?.reservations||[]).length ? (
                            <ul>{adminDeleteDraft.preview.impact.reservations.map((stock,i:number)=>(
                              <li key={stock.orderItemId+':'+i}>{stock.name} ·
                                {' '}{stock.source==='boutique'?'Бутик':stock.source==='warehouse'?'Склад':stock.source} ·
                                {' '}{stock.quantity} шт. —
                                {stock.action==='release_reserve'
                                  ? ' снять резерв, физический остаток без изменений'
                                  :stock.action==='requires_physical_review'
                                    ? ' выдача: нужна проверка фактического товара'
                                    : ' уже освобождено/без нового складского движения'}
                              </li>
                            ))}</ul>
                          ) : <p className="muted">Действующих резервов и записанных выдач нет.</p>}
                        </section>
                        {deleteReasons.length ? (
                          <section role="alert" style={{margin:'12px 0'}}>
                            <h4>Что необходимо проверить</h4>
                            <ul>{deleteReasons.map((reason:string,i:number)=><li key={i}>{reason}</li>)}</ul>
                          </section>
                        ) : null}
                        <p className="muted" style={{fontSize:13}}>
                          Это аннулирование учётной записи и связанных проводок. Оно не означает
                          автоматическую физическую передачу денег или товара клиенту.
                          При изменении данных после предпросмотра операция остановится.
                        </p>
                      </>
                    ) : null}
                    <div className="toolbar-actions">
                      <button className="secondary" type="button" disabled={adminDeleteDraft.submitting}
                        onClick={()=>setAdminDeleteDraft(null)}>Закрыть</button>
                      {(adminDeleteDraft.preview?.canAttemptDelete||
                        adminDeleteDraft.preview?.canStartChain||
                        adminDeleteDraft.preview?.canPreparePhysicalCorrection||
                        adminDeleteDraft.preview?.activeSaga)&&
                        adminDeleteDraft.preview?.chainPlan?.snapshotFingerprint
                        &&(!physicalQuestionRequired||adminDeleteDraft.physicalAnswer!=='issued') ? (
                        <button className="ghost danger" type="button"
                          disabled={adminDeleteDraft.loading||adminDeleteDraft.submitting||savingOrder
                            ||(physicalQuestionRequired&&adminDeleteDraft.physicalAnswer!=='not_issued')}
                          onClick={()=>{void(async()=>{
                            const draft=adminDeleteDraft
                            if (!draft.preview) return
                            const answer=physicalQuestionRequired ?'not_issued':undefined
                            setAdminDeleteDraft(d=>d?{...d,submitting:true,error:''}:d)
                            try{
                              let preview=draft.preview
                              if(preview.requiresPhysicalFact
                                &&preview.chainPlan?.steps?.length>0
                                &&!preview.activeSaga){
                                // Repair the recorded false handover in this same dialog,
                                // then obtain a new financial and inventory snapshot.
                                preview=await confirmAdminDeletePhysicalBeforeChain(
                                  draft.order,preview.chainPlan.snapshotFingerprint)
                                setAdminDeleteDraft(d=>d?{...d,preview}:d)
                                if(!preview.canStartChain)
                                  throw new Error('Выдача исправлена, но появились другие препятствия удалению. Проверьте обновлённые последствия.')
                              }
                              const useChain=Boolean(preview.activeSaga||preview.canStartChain)
                              const ok=useChain
                                ? await executeAdminDeleteChain(draft.order,preview.chainPlan.snapshotFingerprint,
                                    (done:number,total:number)=>setAdminDeleteDraft(d=>d?{...d,progress:String(done)+' / '+String(total)}:d),
                                    answer)
                                : await deleteOrderAsAdmin(draft.order,true,preview.chainPlan.snapshotFingerprint,answer)
                              if(ok)setAdminDeleteDraft(null)
                              else setAdminDeleteDraft(d=>d?{...d,submitting:false,
                                error:'Удаление не завершено. Повторите действие; уже подтверждённые шаги не выполняются повторно.'}:d)
                            }catch(err){
                              const message=err instanceof Error?err.message:'Не удалось безопасно завершить удаление.'
                              // A timeout may follow a committed physical correction:
                              // refresh the preview rather than replay an old snapshot.
                              try{
                                const preview=await loadAdminOrderDeletePreview(draft.order)
                                setAdminDeleteDraft(d=>d?{...d,submitting:false,preview,error:message}:d)
                              }catch{
                                setAdminDeleteDraft(d=>d?{...d,submitting:false,error:message}:d)
                              }
                            }
                          })()}}>
                          {adminDeleteDraft.submitting?'Проверяю и отменяю…'
                            :adminDeleteDraft.preview?.activeSaga?'Продолжить удаление'
                              :'Подтвердить аннулирование'}
                        </button>
                      ) : null}
                    </div>
                  </div>
                </div>
              ) : null}
              {linkedAdminEditOrder ? (
                <div className="modal-backdrop" role="presentation"
                  onMouseDown={event=>{if(event.target===event.currentTarget)setLinkedAdminEditOrder(null)}}>
                  <div className="modal-card" role="dialog" aria-modal="true" aria-label="Редактирование после обмена" style={{maxWidth:600}}>
                    <div className="modal-head">
                      <div><div className="card-label">Администратор · заказ с зависимыми операциями</div>
                        <h3>Исправить заказ {linkedAdminEditOrder.external_id}</h3></div>
                      <button className="ghost compact" type="button" onClick={()=>setLinkedAdminEditOrder(null)}>Закрыть</button>
                    </div>
                    <p>После обмена или возврата можно исправить реквизиты, допустимые цены
                      и способ проведённой оплаты. Состав товаров, выдачи и суммы проведённых
                      обменов здесь не переписываются.</p>
                    <div className="toolbar-actions" style={{flexWrap:'wrap'}}>
                      <button className="secondary" type="button" onClick={()=>{
                        openMetadataCorrection(linkedAdminEditOrder);setLinkedAdminEditOrder(null)
                      }}>Исправить реквизиты</button>
                      {linkedAdminEditOrder.pricing_mode==='itemized_v1'
                        &&Array.isArray(linkedAdminEditOrder.items)
                        &&linkedAdminEditOrder.items.some((item)=>Number(item.id)>0&&Number(item.quantity)>0)?(
                        <button className="secondary" type="button" onClick={()=>{
                          openPriceCorrection(linkedAdminEditOrder);setLinkedAdminEditOrder(null)
                        }}>Исправить цены</button>
                      ):null}
                      {canCorrectPaymentMethod(linkedAdminEditOrder)&&Array.isArray(linkedAdminEditOrder.payments)
                        &&linkedAdminEditOrder.payments.some((payment)=>Number(payment.id)>0)?(
                        <button className="secondary" type="button" onClick={()=>{
                          openLinkedPaymentCorrection(linkedAdminEditOrder);setLinkedAdminEditOrder(null)
                        }}>Исправить способ оплаты</button>
                      ):null}
                      {Number(linkedAdminEditOrder.committed_exchange_count||0)>0?(
                        <button className="secondary" type="button" onClick={()=>{
                          openExchangeCancellation(linkedAdminEditOrder,'last');setLinkedAdminEditOrder(null)
                        }}>Отменить обмены</button>
                      ):null}
                    </div>
                    <p className="muted">Изменение состава, количества и суммы оплаты
                      требует отдельной проверки зависимых операций или их штатной отмены.
                      Исправление способа оплаты сохраняет её сумму и ID, но оставляет
                      проверяемый след в финансовой истории.</p>
                  </div>
                </div>
              ) : null}
              {creativeOrder&&<OrderCreativeCorrectionModal key={creativeOrder.id} apiFetch={apiFetch} orderId={creativeOrder.id} orderRef={creativeOrder.external_id} onClose={()=>setCreativeOrder(null)} onSaved={()=>{setCreativeOrder(null);setMessage('Крео сохранено.')}}/>}
              {deliveryExpenseOrder && <DeliveryExpenseModal key={deliveryExpenseOrder.id}
                order={deliveryExpenseOrder} methods={suggestionValues.paymentMethods} apiFetch={apiFetch}
                onClose={()=>setDeliveryExpenseOrder(null)} onSaved={()=>{setDeliveryExpenseOrder(null);setMessage('Расход на доставку сохранён.');onDeliveryExpenseChange?.()}}/>}
              {linkedPaymentDraft ? (
                <div className="modal-backdrop" role="presentation"
                  onMouseDown={event=>{if(event.target===event.currentTarget&&!savingOrder)setLinkedPaymentDraft(null)}}>
                  <form className="modal-card" role="dialog" aria-modal="true"
                    aria-label="Исправить способ проведённой оплаты"
                    style={{maxWidth:590,maxHeight:'min(88vh,740px)',overflowY:'auto',boxSizing:'border-box'}}
                    onSubmit={event=>{event.preventDefault();void(async()=>{
                      const draft=linkedPaymentDraft
                      if(!draft||savingOrder)return
                      const payment=draft.order.payments.find((p)=>Number(p.id)===draft.paymentId)
                      if(!payment){setLinkedPaymentDraft(d=>d?{...d,error:'Оплата не найдена. Обновите заказ.'}:d);return}
                      const result=await correctRecordedPaymentMethod(draft.order,payment,draft.method,draft.reason)
                      if(result.ok)setLinkedPaymentDraft(null)
                      else setLinkedPaymentDraft(d=>d?{...d,error:result.message}:d)
                    })()}}>
                    <div className="modal-head">
                      <div><div className="card-label">Контролируемое исправление оплаты</div>
                        <h3>Способ оплаты — {linkedPaymentDraft.order.external_id}</h3></div>
                      <button className="ghost compact" type="button" disabled={savingOrder}
                        onClick={()=>setLinkedPaymentDraft(null)}>Закрыть</button>
                    </div>
                    <p>Исправляется только способ уже проведённой оплаты. Сумма, дата,
                      товары, обмены и резервы остаются прежними.</p>
                    <div style={{display:'grid',gap:12}}>
                      <label className="form-field" style={{minWidth:0}}>
                        <span>Проведённая оплата</span>
                        <select value={linkedPaymentDraft.paymentId} disabled={savingOrder}
                          style={{width:'100%',boxSizing:'border-box'}}
                          onChange={event=>{
                            const payment=linkedPaymentDraft.order.payments.find((p)=>Number(p.id)===Number(event.target.value))
                            if(payment)setLinkedPaymentDraft(d=>d?{...d,paymentId:Number(payment.id),
                              method:String(payment.method||''),reason:'',error:''}:d)
                          }}>
                          {linkedPaymentDraft.order.payments.filter((p)=>Number(p.id)>0).map((p)=>(
                            <option key={p.id} value={p.id}>
                              {'#'+p.id+' · '+(p.paymentKind==='debt_close'?'Закрытие долга':p.paymentKind==='extra'?'Доплата':'Первичная оплата')+' · '+(p.paymentDate||'Без даты')+' · '+formatMoney(p.amount)+' ₸ · '+(p.method||'Не указан')}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="form-field" style={{minWidth:0}}>
                        <span>Правильный способ оплаты</span>
                        <select value={linkedPaymentDraft.method} disabled={savingOrder}
                          style={{width:'100%',boxSizing:'border-box'}}
                          onChange={event=>setLinkedPaymentDraft(d=>d?{...d,method:event.target.value,error:''}:d)}>
                          <option value="">Выберите способ</option>
                          {[...new Set([
                            ...(Array.isArray(suggestionValues?.paymentMethods)?suggestionValues.paymentMethods:[])
                              .map((value)=>String(value||'').trim()).filter(Boolean),
                            ...linkedPaymentDraft.order.payments.map((p)=>String(p.method||'').trim()).filter(Boolean),
                          ])].map((value:string)=><option key={value} value={value}>{value}</option>)}
                        </select>
                      </label>
                    </div>
                    <label className="form-field"><span>Причина изменения</span>
                      <textarea required maxLength={500} rows={2} disabled={savingOrder} value={linkedPaymentDraft.reason}
                        onChange={event=>setLinkedPaymentDraft(d=>d?{...d,reason:event.target.value,error:''}:d)}/>
                    </label>
                    {linkedPaymentDraft.error?<p role="alert" className="error">{linkedPaymentDraft.error}</p>:null}
                    <p className="muted">При изменении другой операцией сохранение будет остановлено.
                      Денежная история и касса при необходимости исправляются существующим серверным механизмом.</p>
                    <div className="toolbar-actions">
                      <button type="button" className="secondary" disabled={savingOrder}
                        onClick={()=>setLinkedPaymentDraft(null)}>Отмена</button>
                      <button type="submit" className="primary"
                        disabled={savingOrder||!linkedPaymentDraft.reason.trim()||!linkedPaymentDraft.method.trim()
                          ||linkedPaymentDraft.method.trim().toUpperCase()===String(
                            linkedPaymentDraft.order.payments.find((p)=>Number(p.id)===linkedPaymentDraft.paymentId)?.method||''
                          ).trim().toUpperCase()}>
                        {savingOrder?'Сохраняю…':'Сохранить способ оплаты'}
                      </button>
                    </div>
                  </form>
                </div>
              ) : null}
              {exchangeChainDraft ? (
                <div className="modal-backdrop" role="presentation" onMouseDown={event=>{
                  if(event.target===event.currentTarget&&!exchangeChainDraft.submitting)setExchangeChainDraft(null)
                }}>
                  <div className="modal-card" role="dialog" aria-modal="true" aria-label="Отмена обменов заказа"
                    style={{maxWidth:680,maxHeight:'min(90vh,820px)',overflowY:'auto'}}>
                    <div className="modal-head">
                      <div><div className="card-label">Отмена с сохранением истории</div>
                        <h3>Обмены — {exchangeChainDraft.order.external_id}</h3></div>
                      <button className="ghost compact" type="button" disabled={exchangeChainDraft.submitting}
                        onClick={()=>setExchangeChainDraft(null)}>Закрыть</button>
                    </div>
                    <p>Что необходимо отменить? Сам заказ останется. Система проверит деньги, резервы
                      и склад до каждой операции.</p>
                    <div className="toolbar-actions" style={{flexWrap:'wrap'}}>
                      {(['last','all'] as const).map(mode=>(
                        <button type="button" key={mode}
                          className={exchangeChainDraft.mode===mode?'primary':'secondary'}
                          disabled={exchangeChainDraft.submitting||exchangeChainDraft.loading}
                          onClick={()=>openExchangeCancellation(exchangeChainDraft.order,mode)}>
                          {mode==='last'?'Последний обмен':'Все обмены'}
                        </button>
                      ))}
                    </div>
                    {exchangeChainDraft.loading?<p>Проверяю зависимости…</p>:null}
                    {exchangeChainDraft.error?<p role="alert" className="error">{exchangeChainDraft.error}</p>:null}
                    {exchangeChainDraft.progress?<p role="status">{exchangeChainDraft.progress}</p>:null}
                    {exchangeChainDraft.plan?(
                      <>
                        <p><strong>Обменов: {exchangeChainDraft.plan.selectedExchangeIds.length}.
                          {' '}Шагов отмены: {exchangeChainDraft.plan.steps.length}.</strong></p>
                        <p className="muted">{exchangeChainDraft.plan.notice}</p>
                        <ol style={{paddingLeft:24,display:'grid',gap:8}}>
                          {exchangeChainDraft.plan.steps.map((step)=>(
                            <li key={step.type+':'+step.id}>
                              {step.type==='return'?'Возврат':'Обмен'} #{step.id}
                              {' — '}{step.reason}
                              {step.requiresManualReview?' (нужна ручная проверка)':''}
                            </li>
                          ))}
                        </ol>
                        <p className="muted">Самостоятельные возвраты, не зависящие от обменов,
                          не отменяются. Если отдельный шаг нельзя безопасно выполнить,
                          цепочка остановится. Повторное открытие покажет оставшиеся операции.</p>
                      </>
                    ):!exchangeChainDraft.loading&&!exchangeChainDraft.error?<p>Нет активных обменов.</p>:null}
                    <div className="toolbar-actions">
                      <button className="secondary" type="button" disabled={exchangeChainDraft.submitting}
                        onClick={()=>setExchangeChainDraft(null)}>Закрыть</button>
                      {exchangeChainDraft.plan?.canExecute&&exchangeChainDraft.plan.steps.length>0?(
                        <button className="ghost danger" type="button"
                          disabled={exchangeChainDraft.loading||exchangeChainDraft.submitting||savingOrder}
                          onClick={()=>{void(async()=>{
                            const draft=exchangeChainDraft
                            if(!draft?.plan)return
                            const returns=draft.plan.steps.filter((s)=>s.type==='return').length
                            if(!(await askActionConfirmation('Отменить '+draft.plan.selectedExchangeIds.length
                              +' обмен(ов) по заказу '+draft.order.external_id+'?\n'
                              +'Шагов: '+draft.plan.steps.length+'. Зависимых возвратов: '+returns
                              +'. Каждая операция отдельно проверит деньги и склад.')))return
                            setExchangeChainDraft(d=>d?{...d,submitting:true,error:'',progress:'Начинаю отмену…'}:d)
                            try{
                              await cancelOrderExchangeChain(draft.order,draft.plan,
                                (done:number,total:number)=>setExchangeChainDraft(d=>d
                                  ?{...d,progress:'Выполнено '+done+' из '+total}:d))
                              setExchangeChainDraft(null)
                            }catch(error){
                              const message=error instanceof Error?error.message:'Отмена остановлена.'
                              try{
                                const plan=await loadOrderExchangeCancellationPlan(draft.order,draft.mode)
                                setExchangeChainDraft(d=>d?{...d,plan,error:message,submitting:false,loading:false}:d)
                              }catch{
                                setExchangeChainDraft(d=>d?{...d,plan:null,error:message,submitting:false,loading:false}:d)
                              }
                            }
                          })()}}>
                          {exchangeChainDraft.submitting?'Отменяю…'
                            :exchangeChainDraft.mode==='last'?'Отменить последний обмен':'Отменить все обмены'}
                        </button>
                      ):null}
                    </div>
                  </div>
                </div>
              ) : null}
              {returnCancelDraft ? (
                <div className="modal-backdrop" role="presentation"
                  onMouseDown={event=>{if(event.target===event.currentTarget&&!returnCancelDraft.submitting)setReturnCancelDraft(null)}}>
                  <div className="modal-card" role="dialog" aria-modal="true" aria-label="Отмена возврата заказа"
                    style={{maxWidth:620,maxHeight:'min(90vh,800px)',overflowY:'auto'}}>
                    <div className="modal-head">
                      <div><div className="card-label">Отмена ошибочного возврата</div>
                        <h3>Возвраты — {returnCancelDraft.order.external_id}</h3></div>
                      <button className="ghost compact" type="button" disabled={returnCancelDraft.submitting}
                        onClick={()=>setReturnCancelDraft(null)}>Закрыть</button>
                    </div>
                    <p>Выберите конкретный возврат для отмены. Сам заказ останется.
                      Сервер проверит деньги и склад перед выполнением. История сохраняется.</p>
                    {returnCancelDraft.loading?<p>Загружаю возвраты…</p>:null}
                    {returnCancelDraft.error?<p role="alert" className="error">{returnCancelDraft.error}</p>:null}
                    {returnCancelDraft.choices.length>0?(
                      <>
                        <label className="form-field">
                          <span>Какой возврат отменить</span>
                          <select value={returnCancelDraft.selectedId}
                            disabled={returnCancelDraft.submitting||returnCancelDraft.loading}
                            onChange={event=>setReturnCancelDraft(d=>d?{...d,selectedId:Number(event.target.value),error:''}:d)}>
                            {returnCancelDraft.choices.map((entry)=>(
                              <option key={entry.id} value={entry.id}>
                                {'#'+entry.id+' · '+(entry.date||'Без даты')+' · '+formatMoney(entry.amount)+' ₸'
                                +(entry.parentExchangeId?' · обмен #'+entry.parentExchangeId:'')}
                              </option>
                            ))}
                          </select>
                        </label>
                        {(()=>{const selected=returnCancelDraft.choices.find((x)=>x.id===returnCancelDraft.selectedId)
                          if(!selected)return null
                          return <div style={{border:'1px solid var(--border,#dce1e8)',padding:12,borderRadius:10,margin:'12px 0'}}>
                            <p>Возврат денег: <strong>{formatMoney(selected.amount)} ₸</strong>
                              {selected.method?' · '+selected.method:''}</p>
                            <p>Учтено возвращённых товаров: <strong>{selected.itemQuantity} шт.</strong></p>
                            {selected.parentExchangeId?(
                              <p role="status">Этот возврат создан обменом #{selected.parentExchangeId}.
                                Отмените сам обмен через «Отменить обмены»: деньги и товары
                                должны откатываться вместе.</p>
                            ):<p className="muted">Отмена самостоятельно проведённого возврата.
                              Сервер проверит зависимости, финансы, склад и более поздние ревизии.
                              Это учётное сторно, а не фактическая передача денег клиенту.</p>}
                          </div>
                        })()}
                      </>
                    ):!returnCancelDraft.loading&&!returnCancelDraft.error?<p>Активных возвратов нет.</p>:null}
                    <div className="toolbar-actions">
                      <button className="secondary" type="button" disabled={returnCancelDraft.submitting}
                        onClick={()=>setReturnCancelDraft(null)}>Закрыть</button>
                      {(()=>{const selected=returnCancelDraft.choices.find((x)=>x.id===returnCancelDraft.selectedId)
                        return selected&&!selected.parentExchangeId?(
                          <button className="ghost danger" type="button"
                            disabled={returnCancelDraft.submitting||returnCancelDraft.loading||savingOrder}
                            onClick={()=>{void(async()=>{
                              const draft=returnCancelDraft
                              const chosen=draft?.choices.find((x)=>x.id===draft.selectedId)
                              if(!chosen||chosen.parentExchangeId)return
                              if(!(await askActionConfirmation('Отменить возврат #'+chosen.id+' по заказу '+draft.order.external_id+
                                '? Сумма: '+formatMoney(chosen.amount)+' ₸. Склад и деньги будут проверены перед выполнением.')))return
                              setReturnCancelDraft(d=>d?{...d,submitting:true,error:''}:d)
                              try{
                                await cancelOrderReturnChoice(draft.order,chosen)
                                setReturnCancelDraft(null)
                              }catch(error){
                                const message=error instanceof Error?error.message:'Не удалось отменить возврат.'
                                try{
                                  const choices=await loadOrderReturnCancellationChoices(draft.order)
                                  setReturnCancelDraft(d=>d?{...d,choices,
                                    selectedId:choices.find((x)=>x.id===chosen.id)?.id||choices[0]?.id||0,
                                    submitting:false,error:message}:d)
                                }catch{
                                  setReturnCancelDraft(d=>d?{...d,submitting:false,error:message}:d)
                                }
                              }
                            })()}}>
                            {returnCancelDraft.submitting?'Отменяю…':'Отменить выбранный возврат'}
                          </button>
                        ):null
                      })()}
                    </div>
                  </div>
                </div>
              ) : null}
              {oldExchangePriceDraft ? (
                <div className="modal-backdrop" role="presentation"
                  onMouseDown={(event)=>{if(event.target===event.currentTarget&&!savingOrder)setOldExchangePriceDraft(null)}}>
                  <form className="modal-card" role="dialog" aria-modal="true"
                    aria-label="Исправление цены до обмена" style={{maxWidth:560}}
                    onSubmit={(event)=>{event.preventDefault();void (async()=>{
                      if(!oldExchangePriceDraft||oldExchangePriceDraft.loading)return
                      const item=oldExchangePriceDraft.items.find((x)=>x.orderItemId===oldExchangePriceDraft.itemId)
                      const next=Number(oldExchangePriceDraft.price)
                      if(!item||!Number.isSafeInteger(next)||next<0){
                        setOldExchangePriceDraft((d)=>d?{...d,error:'Укажите целую корректную цену.'}:d);return
                      }
                      const ok=await correctRetiredExchangePrice(oldExchangePriceDraft.order,item,next)
                      if(ok){setOldExchangePriceDraft(null);setExtraActionsOrderId(null)}
                    })()}}>
                    <div className="modal-head">
                      <div>
                        <div className="card-label">Исправление исторической записи</div>
                        <h3>{oldExchangePriceDraft.order.external_id}</h3>
                      </div>
                      <button type="button" className="ghost compact" disabled={savingOrder}
                        onClick={()=>setOldExchangePriceDraft(null)}>Закрыть</button>
                    </div>
                    {oldExchangePriceDraft.loading?<p>Загружаю связанные позиции обмена…</p>:null}
                    {oldExchangePriceDraft.error?<p role="alert" className="error">{oldExchangePriceDraft.error}</p>:null}
                    {oldExchangePriceDraft.items.length>0?(
                      <>
                        <label className="form-field">
                          <span>Старая позиция обмена</span>
                          <select value={oldExchangePriceDraft.itemId} disabled={savingOrder}
                            onChange={(event)=>{
                              const itemId=Number(event.target.value)
                              const item=oldExchangePriceDraft.items.find((x)=>x.orderItemId===itemId)
                              setOldExchangePriceDraft((d)=>d?{...d,itemId,
                                price:String(item?.currentRecordedUnitPrice??0),error:''}:d)
                            }}>
                            {oldExchangePriceDraft.items.map((item)=>
                              <option key={item.exchangeId+':'+item.orderItemId} value={item.orderItemId}>
                                {item.productName} · {item.size||'—'} · {item.color||'—'} (обмен #{item.exchangeId})
                              </option>
                            )}
                          </select>
                        </label>
                        <p className="muted">Исправленная цена относится к старой позиции обмена, которая сейчас отсутствует в заказе. Деньги, склад и сам обмен не меняются.</p>
                        <label className="form-field">
                          <span>Правильная цена за 1 шт. (₸)</span>
                          <input type="number" min="0" step="1" required
                            disabled={savingOrder} value={oldExchangePriceDraft.price}
                            onChange={(event)=>setOldExchangePriceDraft((d)=>d?{...d,price:event.target.value,error:''}:d)}/>
                        </label>
                        <p className="muted">При последующей отмене обмена система проверит, допустимо ли восстановить товар по этой цене без несоответствия оплат и возвратов.</p>
                      </>
                    ):null}
                    <div className="toolbar-actions">
                      <button type="button" className="secondary" disabled={savingOrder}
                        onClick={()=>setOldExchangePriceDraft(null)}>Отмена</button>
                      <button className="primary" type="submit" disabled={savingOrder||oldExchangePriceDraft.loading||!oldExchangePriceDraft.items.length}>
                        {savingOrder?'Сохраняю…':'Сохранить исправление'}
                      </button>
                    </div>
                  </form>
                </div>
              ) : null}
              {priceDraft ? (
                <div className="modal-backdrop" role="presentation"
                  onMouseDown={(event)=>{if(event.target===event.currentTarget&&!savingOrder)setPriceDraft(null)}}>
                  <form className="modal-card" role="dialog" aria-modal="true"
                    aria-label="Исправить цены в заказе"
                    style={{maxWidth:680,maxHeight:'min(88vh,760px)',overflowY:'auto'}}
                    onSubmit={(event)=>{event.preventDefault();void(async()=>{
                      if(priceHasInvalid||!priceChanges.length){
                        setPriceDraft((current)=>current?{...current,error:priceHasInvalid
                          ?'Для каждой позиции укажите целую цену от 0 ₸.':'Измените цену хотя бы одной позиции.'}:current)
                        return
                      }
                      // A linked V2 line is intentionally NOT bundled with any
                      // other correction. The server checks this independently.
                      const done=priceChanges.length===1
                        ?await correctRecordedOrderItemPrice(priceDraft.order,priceChanges[0].item,priceChanges[0].unitPrice)
                        :await correctRecordedOrderItemPrices(priceDraft.order,priceChanges)
                      if(done){setPriceDraft(null);setExtraActionsOrderId(null)}
                      else setPriceDraft((current)=>current?{...current,
                        error:'Не удалось сохранить. Проверьте сообщение об ошибке и обновите заказ.'}:current)
                    })()}}>
                    <div className="modal-head">
                      <div>
                        <div className="card-label">Исправление записанных цен</div>
                        <h3>{priceDraft.order.external_id}</h3>
                      </div>
                      <button className="ghost compact" type="button" disabled={savingOrder}
                        onClick={()=>setPriceDraft(null)}>Закрыть</button>
                    </div>
                    <p>Измените нужные цены. Неизменённые позиции останутся как были.</p>
                    <div style={{display:'grid',gap:12,margin:'14px 0'}}>
                      {priceItems.map((item)=>{
                        const id=Number(item.id)
                        const current=Number(item.unitPrice||0)
                        const changed=priceDraft.prices[id]?.trim()!=='' &&
                          Number(priceDraft.prices[id])!==current
                        return (
                          <div key={id} style={{
                            display:'flex',flexWrap:'wrap',gap:12,alignItems:'center',
                            padding:'12px 14px',border:'1px solid var(--border, #dce1e8)',
                            borderRadius:12,background:changed?'var(--surface-soft, #f2f6ff)':undefined,
                          }}>
                            <div style={{flex:'1 1 240px',minWidth:0}}>
                              <strong style={{overflowWrap:'anywhere'}}>{item.productName||'Товар'}</strong>
                              <div className="muted" style={{fontSize:13}}>
                                {[item.size,item.color].filter(Boolean).join(' · ')||'Без характеристик'} · {Number(item.quantity)} шт.
                              </div>
                              <div className="muted" style={{fontSize:13}}>Было: {formatMoney(current)} ₸ / шт.</div>
                            </div>
                            <label className="form-field" style={{flex:'1 1 170px',minWidth:0,maxWidth:'100%',margin:0,boxSizing:'border-box'}}>
                              <span>Новая цена, ₸ / шт.</span>
                              <input aria-label={`Новая цена: ${item.productName||'Товар'}`}
                                type="number" min="0" step="1" inputMode="numeric" required
                                style={{display:'block',width:'100%',maxWidth:'100%',minWidth:0,boxSizing:'border-box'}}
                                value={priceDraft.prices[id]??''} disabled={savingOrder}
                                onChange={(event)=>setPriceDraft((draft)=>draft?{
                                  ...draft,prices:{...draft.prices,[id]:event.target.value},error:'',
                                }:draft)} />
                            </label>
                          </div>
                        )
                      })}
                    </div>
                    <p className="muted" style={{margin:'4px 0'}}>
                      Изменено позиций: <strong>{priceChanges.length}</strong>
                      {priceChanges.length ? ` · Разница по заказу: ${priceDifference>0?'+':''}${formatMoney(priceDifference)} ₸` : ''}
                    </p>
                    {Number(priceDraft.order.committed_exchange_count||0)>0 ? (
                      <p className="muted">Если цена позиции связана с обменом, исправьте её отдельно.
                        Проверка истории выполняется при сохранении.</p>
                    ) : null}
                    {priceDraft.error ? <p role="alert" className="error">{priceDraft.error}</p> : null}
                    <div className="toolbar-actions">
                      <button className="secondary" type="button" disabled={savingOrder}
                        onClick={()=>setPriceDraft(null)}>Отмена</button>
                      <button className="primary" type="submit"
                        disabled={savingOrder||priceHasInvalid||priceChanges.length===0}>
                        {savingOrder?'Сохраняю…':`Сохранить изменений: ${priceChanges.length}`}
                      </button>
                    </div>
                    <p className="muted" style={{fontSize:12}}>
                      Склад, оплаты и история обменов не меняются. Цены сохраняются только после проверки заказа сервером.</p>
                  </form>
                </div>
              ) : null}
              {dispatchDraft ? (
                <OrderTableDispatchModal
                  draft={dispatchDraft}
                  setDraft={setDispatchDraft}
                  submitSelectedDispatch={submitSelectedDispatch}
                  openBlockedItemsInResolver={openBlockedItemsInResolver}
                  confirmIssuedOnlyDispatch={confirmIssuedOnlyDispatch}
                  cancelDispatchedLine={cancelDispatchedLine}
                />
              ) : null}
              {metadataDraft ? (
                <div className="modal-backdrop" role="presentation"
                  onMouseDown={(event)=>{if(event.target===event.currentTarget&&!savingOrder)setMetadataDraft(null)}}>
                  <form className="modal-card" role="dialog" aria-modal="true"
                    aria-label="Исправить реквизиты заказа"
                    style={{maxWidth:680,maxHeight:'min(88vh,760px)',overflowY:'auto',boxSizing:'border-box'}}
                    onSubmit={(event)=>{event.preventDefault();void(async()=>{
                      const next=metadataDraft.next as {
                        orderDate:string;customerPhone:string;customerName:string;
                        city:string;deliveryType:string;comment:string;
                      }
                      if(next.orderDate.trim() && !/^\d{4}-\d{2}-\d{2}$/.test(next.orderDate)){
                        setMetadataDraft((d)=>d?{...d,error:'Укажите дату в формате ГГГГ-ММ-ДД.'}:d)
                        return
                      }
                      const ok=await correctOrderMetadata(metadataDraft.order,next)
                      if(ok)setMetadataDraft(null)
                      else setMetadataDraft((d)=>d?{...d,error:'Не удалось сохранить. Проверьте сообщение об ошибке и обновите заказ.'}:d)
                    })()}}>
                    <div className="modal-head">
                      <div>
                        <div className="card-label">Реквизиты заказа</div>
                        <h3>{metadataDraft.order.external_id}</h3>
                      </div>
                      <button className="ghost compact" type="button" disabled={savingOrder}
                        onClick={()=>setMetadataDraft(null)}>Закрыть</button>
                    </div>
                    <p>Можно исправить сведения о заказе без изменения состава, цен, оплат и склада.</p>
                    <p className="muted" style={{fontSize:13,marginTop:0}}>Все поля необязательны. Если оставить дату пустой, прежняя дата заказа сохранится.</p>
                    <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,240px),1fr))',
                      gap:12,margin:'12px 0'}}>
                      {([
                        ['orderDate','Дата заказа'],
                        ['customerName','Имя клиента'],
                        ['customerPhone','Телефон клиента'],
                        ['city','Город'],
                        ['deliveryType','Способ доставки'],
                      ] as const).map(([key,name])=>(
                        <label key={key} className="form-field" style={{minWidth:0,margin:0}}>
                          <span>{name}</span>
                          {key==='city'||key==='deliveryType' ? (
                            <select
                              aria-label={name}
                              disabled={savingOrder}
                              value={metadataDraft.next[key]||''}
                              style={{width:'100%',maxWidth:'100%',minWidth:0,boxSizing:'border-box'}}
                              onChange={(event)=>setMetadataDraft((d)=>d?{
                                ...d,next:{...d.next,[key]:event.target.value},error:'',
                              }:d)}>
                              <option value="">Не указано</option>
                              {[...new Set([
                                ...(Array.isArray(key==='city'?suggestionValues?.cities:suggestionValues?.deliveryTypes)
                                  ? (key==='city'?suggestionValues.cities:suggestionValues.deliveryTypes) : [])
                                  .map((value)=>String(value||'').trim()).filter(Boolean),
                                String(metadataDraft.next[key]||'').trim(),
                              ].filter(Boolean))].map((value:string)=>(
                                <option key={value} value={value}>{value}</option>
                              ))}
                            </select>
                          ) : (
                            <input type={key==='orderDate'?'date':'text'}
                              disabled={savingOrder||(key==='orderDate'&&!isAdmin)}
                              value={metadataDraft.next[key]||''}
                              style={{width:'100%',maxWidth:'100%',minWidth:0,boxSizing:'border-box'}}
                              onChange={(event)=>setMetadataDraft((d)=>d?{
                                ...d,next:{...d.next,[key]:event.target.value},error:'',
                              }:d)}/>
                          )}
                        </label>
                      ))}
                    </div>
                    <label className="form-field" style={{minWidth:0}}>
                      <span>Комментарий к заказу</span>
                      <textarea rows={3} disabled={savingOrder}
                        style={{width:'100%',maxWidth:'100%',minWidth:0,boxSizing:'border-box'}}
                        value={metadataDraft.next.comment||''}
                        onChange={(event)=>setMetadataDraft((d)=>d?{
                          ...d,next:{...d.next,comment:event.target.value},error:'',
                        }:d)}/>
                    </label>
                    {!isAdmin?<p className="muted">Дата заказа доступна для исправления администратору.</p>:null}
                    {metadataDraft.error?<p className="error" role="alert">{metadataDraft.error}</p>:null}
                    <div className="toolbar-actions">
                      <button className="secondary" type="button" disabled={savingOrder}
                        onClick={()=>setMetadataDraft(null)}>Отмена</button>
                      <button className="primary" type="submit" disabled={savingOrder}>
                        {savingOrder?'Сохраняю…':'Сохранить реквизиты'}
                      </button>
                    </div>
                    <p className="muted" style={{fontSize:12}}>
                      При изменении заказа другим сотрудником сохранение будет остановлено — обновите данные и повторите.</p>
                  </form>
                </div>
              ) : null}
            </article>
  )
}
