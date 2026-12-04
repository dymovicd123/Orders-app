import { readTableColumnSet } from '../core/sql.ts'
import { cleanText, normalizeSourceType, toInt } from '../core/text.ts'
import { getOrder } from './orders-write.ts'
import { buildOrderShipmentPlan } from './order-shipment-plan.ts'
import { priorIssueEvidenceSql, readPriorIssuedItemIds } from './order-prior-issued-origin.ts'
import { recordedExchangeShipmentSql } from './order-exchange-shipment-origin.ts'
import { CriticalOperationConflictError } from './critical.ts'
import { boundedDispatchStock, DispatchStockConfirmationRequired, normalizeDispatchStockConfirmations, type DispatchStockConfirmation } from './order-dispatch-confirmation.ts'
import { activeStocktakeSessionForHandover, getOrderStockHandoverState } from './order-reservations.ts'
import { assertLegacyMutationAllowedAfterReturnV2, readReturnV2LegacyMutationGate, legacyV1WriteExclusionSql } from './return-v2-legacy-mutation-guard.ts'

type Selection = { orderItemId: number; quantity: number }
type StockKey = { source: 'warehouse' | 'boutique'; variantId: number; quantity: number; activeQuantity: number; unresolvedQuantity: number; needsConfirmation: boolean; stockId: number; before: number; reservedBefore: number; productId: number; productName: string; gender: string | null; color: string | null; material: string | null; length: string | null; size: string | null }

const fail = (message: string): never => { throw new CriticalOperationConflictError(message) }

/**
 * Ships selected lines or a subset of a known-SKU STOCK line. When Q > shipped,
 * splits its business row and its unique reservation atomically: the original
 * row becomes the fully shipped Q_sent row, and a new row/reservation preserves
 * Q_remaining, including the unresolved reason if no active reserve exists. Existing Return/Exchange consumers therefore still see complete
 * per-row physical truth instead of an ambiguous partially-fulfilled flag.
 * Workshop rows remain whole-quantity until workshop task splitting is safe.
 */
export async function dispatchSelectedCompleteOrderLines(
  db: D1Database,
  orderId: number,
  input: { requestId: string; items: Selection[]; actor: string; dispatchDate: string; stockConfirmations?: DispatchStockConfirmation[];
    // INTERNAL domain option only: the HTTP adapter never accepts this.
    // A dedicated Return V2 prototype validates provenance before invoking
    // the existing physical dispatch engine.
    versionedCancelledReturn?: {postingId:number;expectedOrderVersion:string} },
) {
  const requestId = cleanText(input.requestId)
  if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{15,119}$/.test(requestId)) fail('Повторите отправку после обновления заказа.')
  if (!Array.isArray(input.items) || input.items.length < 1 || input.items.length > 40) fail('Выберите товары для отправки.')
  if (input.items.some(row=>!Number.isSafeInteger(row.orderItemId)||row.orderItemId<=0||!Number.isSafeInteger(row.quantity)||row.quantity<=0)) fail('Укажите корректное количество.')
  const confirmations=normalizeDispatchStockConfirmations(input.stockConfirmations)
  const uniqueIds = new Set(input.items.map(x=>x.orderItemId))
  if (uniqueIds.size !== input.items.length) fail('Одна позиция выбрана несколько раз.')
  const replay = await db.prepare('SELECT id,order_id FROM order_dispatches WHERE request_id=? LIMIT 1').bind(requestId).first<{id:number;order_id:number}>()
  const identicalReplay = async (dispatchId: number) => {
    const rows = await db.prepare(
      'SELECT order_item_id,quantity FROM order_dispatch_items WHERE dispatch_id=? ORDER BY order_item_id'
    ).bind(dispatchId).all<{order_item_id:number;quantity:number}>()
    const prior = (rows.results||[]).map(x=>`${x.order_item_id}:${x.quantity}`).sort()
    const requested = input.items.map(x=>`${x.orderItemId}:${x.quantity}`).sort()
    if (prior.length !== requested.length || prior.some((x,i)=>x!==requested[i])) {
      fail('Эта отправка уже сохранена с другим набором товаров. Обновите заказ.')
    }
  }
  if (replay?.id) {
    if (replay.order_id !== orderId) fail('Повторный запрос относится к другому заказу.')
    await identicalReplay(replay.id)
    return {ok:true,alreadyCommitted:true,dispatchId:replay.id}
  }
  const v2Context=input.versionedCancelledReturn
  const v2Gate=await readReturnV2LegacyMutationGate(db,orderId)
  if(v2Context){
    if(v2Gate.v2History!=='unified'||!v2Gate.v2SchemaReady
      ||!Number.isSafeInteger(v2Context.postingId)||v2Context.postingId<1
      ||!cleanText(v2Context.expectedOrderVersion))
      fail('Подтверждённая отмена Return V2 не найдена для новой отправки.')
  }else if(!v2Gate.legacyWritesAllowed){
    await assertLegacyMutationAllowedAfterReturnV2(db,orderId,'shipping')
  }
  const order = await getOrder(db,orderId)
  if (!order) throw new CriticalOperationConflictError('Заказ не найден.')
  if (['archived','deleted'].includes(cleanText(order.order_status)) || order.archived_at) fail('Заказ закрыт. Обновите список.')
  const reserved = await db.prepare(
    'SELECT id,order_item_id,quantity,status,inventory_source,variant_id FROM inventory_reservations WHERE order_id=? ORDER BY id'
  ).bind(orderId).all<Record<string,unknown>>()
  const plan = buildOrderShipmentPlan(order as any,(reserved.results||[]) as any,
    await readPriorIssuedItemIds(db,orderId))
  const byId = new Map(plan.lines.map(row=>[row.orderItemId,row]))
  const selected = input.items.map(row=>{
    const found=byId.get(row.orderItemId)
    if (!found || !found.selectable) throw new CriticalOperationConflictError('Товар изменился или ещё не готов. Обновите заказ.')
    if (row.quantity > found.readyQuantity || row.quantity > found.quantity ||
        (found.sourceType === 'workshop' && row.quantity !== found.quantity)) {
      fail('Укажите количество не больше доступного. Товар из цеха пока отправляется всей готовой позицией.')
    }
    if (found.dispatchPriorIssued && row.quantity !== found.quantity) {
      fail('Ранее выданную вещь можно подтвердить только целиком.')
    }
    return { ...found, originalQuantity: found.quantity, quantity: row.quantity }
  })
  const selectedStock=selected.filter(x=>x.sourceType!=='workshop')
  const selectedWorkshop=selected.filter(x=>x.sourceType==='workshop')
  const selectedPhysicalStock=selectedStock.filter(x=>!x.dispatchPriorIssued)
  if(v2Context && (selected.length!==1 || selectedPhysicalStock.length!==1
    || selectedWorkshop.length!==0 || selected[0].reservationStatus!=='active'
    || selected[0].quantity!==selected[0].originalQuantity
    || selected[0].dispatchPriorIssued || toInt(selected[0].exchangeEventId,0)>0)){
    fail('После отменённого Return V2 можно отправить только целую восстановленную складскую позицию.')
  }
  const selectedReplacements = selectedStock.filter(x=>toInt(x.exchangeEventId,0)>0)
  // A legacy 'sent' order can acquire a NEW unshipped exchange line.
  // Never reissue an original product merely because this button is open.
  if (cleanText(order.shipping_status)==='sent'
      && selected.some(x=>toInt(x.exchangeEventId,0)<=0 && toInt(x.exchangeWorkshopId,0)<=0)) {
    fail('Ранее отправленные товары нельзя выдать снова. Выберите только новые замены.')
  }
  const replacementByItem = new Map<number,{eventId:number;exchangeId:number}>()
  // Workshop replacements do not have outbound warehouse lifecycle events.
  // The exchange's new order item is the canonical identity; workshop readiness
  // and the absence of a previously committed dispatch are the physical gates.
  for(const item of selectedWorkshop.filter(x=>toInt(x.exchangeWorkshopId,0)>0)) {
    const exchange=await db.prepare(
      `SELECT e.id,e.order_id,e.new_order_item_id,e.status,oi.is_workshop,oi.quantity
       FROM exchanges e
       JOIN order_items oi ON oi.order_id=e.order_id
       WHERE e.id=? AND e.order_id=? AND oi.id=?
         AND (e.new_order_item_id=oi.id OR EXISTS(
           SELECT 1 FROM exchange_items ei WHERE ei.exchange_id=e.id
             AND ei.role='new' AND ei.order_item_id=oi.id AND ei.quantity=oi.quantity))`
    ).bind(toInt(item.exchangeWorkshopId,0),orderId,item.orderItemId).first<Record<string,unknown>>()
    if(!exchange || cleanText(exchange.status)==='cancelled' ||
       toInt(exchange.is_workshop,0)!==1 || toInt(exchange.quantity,0)!==item.quantity) {
      fail('Замена из цеха изменилась. Обновите заказ.')
    }
  }
  for (const item of selectedReplacements) {
    if (item.quantity!==item.originalQuantity) {
      fail('Новую замену пока можно отправить только всей позицией.')
    }
    const eventId=toInt(item.exchangeEventId,0)
    const event=await db.prepare(
      `SELECT le.id,le.order_id,le.order_item_id,le.operation_id,le.quantity,
              le.variant_id,le.product_id,le.inventory_source,le.status,le.pending_reason,
              e.status AS exchange_status,oi.stock_writeoff_status,oi.quantity AS item_quantity
       FROM inventory_lifecycle_events le
       JOIN exchanges e ON e.id=le.operation_id AND e.order_id=le.order_id
         AND (e.new_order_item_id=le.order_item_id OR EXISTS(
           SELECT 1 FROM exchange_items ei WHERE ei.exchange_id=e.id
             AND ei.id=le.operation_item_id AND ei.role='new'
             AND ei.order_item_id=le.order_item_id))
       JOIN order_items oi ON oi.id=le.order_item_id AND oi.order_id=le.order_id
       WHERE le.id=? AND le.order_id=?
         AND le.operation_type='exchange' AND le.event_type='exchange_new_out'`
    ).bind(eventId,orderId).first<Record<string,unknown>>()
    if (!event) throw new CriticalOperationConflictError('Позиция обмена больше не существует. Обновите заказ.')
    if (cleanText(event.status)!=='pending'
      || cleanText(event.pending_reason)!=='awaiting_dispatch'
      || cleanText(event.exchange_status)==='cancelled'
      || toInt(event.order_item_id,0)!==item.orderItemId
      || toInt(event.quantity,0)!==item.quantity
      || toInt(event.item_quantity,0)!==item.quantity
      || toInt(event.product_id,0)<=0 || toInt(event.variant_id,0)!==item.variantId
      || normalizeSourceType(event.inventory_source)!==item.sourceType
      || cleanText(event.stock_writeoff_status)!=='reserved') {
      fail('Позиция обмена изменилась. Обновите заказ и проверьте замену.')
    }
    replacementByItem.set(item.orderItemId,{eventId,exchangeId:toInt(event.operation_id,0)})
  }
  const reservations = (reserved.results||[]).filter(row=>selectedStock.some(x=>x.orderItemId===toInt(row.order_item_id,0)))
  if (reservations.length!==selectedStock.length || reservations.some(x=>{
    const item=selectedStock.find(row=>row.orderItemId===toInt(x.order_item_id,0))
    const expected=item?.dispatchPriorIssued?'fulfilled':item?.reservationStatus==='unresolved'?'unresolved':'active'
    return !item || cleanText(x.status)!==expected
  })) fail('Связь заказа с товаром изменилась. Обновите заказ.')
  const perItemReservation = new Map(reservations.map(r=>[toInt(r.order_item_id,0),r]))
  for (const item of selectedStock) {
    const r=perItemReservation.get(item.orderItemId)
    if (!r || toInt(r.quantity,0)!==item.originalQuantity || toInt(r.variant_id,0)!==item.variantId || normalizeSourceType(r.inventory_source)!==item.sourceType) {
      fail('Связь со складом или характеристики вещи изменились. Обновите заказ.')
    }
  }

  // Physical Returns always belong to specific old lines. Other returned
  // items cannot block this dispatch. A Return for the SAME selected item
  // would contradict its still-active reservation and must not issue stock.
  if (selectedStock.length) {
    const existingReturns = await db.prepare(
      `SELECT DISTINCT ri.order_item_id FROM return_items ri
       JOIN returns r ON r.id=ri.return_id
       WHERE r.order_id=? AND COALESCE(r.status,'completed')<>'cancelled'
         AND ri.quantity>0
         AND NOT EXISTS(SELECT 1 FROM exchanges e WHERE e.refund_return_id=r.id AND COALESCE(e.status,'completed')<>'cancelled')`
    ).bind(orderId).all<{order_item_id:number}>()
    const alreadyReturned=new Set((existingReturns.results||[]).map(x=>x.order_item_id))
    if (selectedStock.some(x=>alreadyReturned.has(x.orderItemId))) fail('Этот товар уже возвращали. Сначала уточните именно эту позицию.')
  }

  // Reuse the SAME reviewed checkpoint truth as the existing issue action.
  // A later stocktake with a recorded answer is not a blanket prohibition.
  const handover=await getOrderStockHandoverState(db,orderId)
  if (handover?.items.some(row=>selectedStock.some(item=>item.orderItemId===row.orderItemId) && row.reviewNeeded)) {
    fail('Уточните выдачу выбранного товара после последней проверки склада.')
  }

  for (const source of new Set(selectedPhysicalStock.map(x=>x.sourceType))) {
    const open=await activeStocktakeSessionForHandover(db,source as 'warehouse'|'boutique')
    if(open)fail('Сейчас на этой точке идёт ревизия. Отправку выбранной вещи сохраните после окончания пересчёта.')
  }

  const groups = new Map<string,StockKey>()
  for(const item of selectedPhysicalStock) {
    const key=`${item.sourceType}:${toInt(item.variantId,0)}`
    const previous=groups.get(key)
    const unresolved=item.reservationStatus==='unresolved'
    groups.set(key,{
      source:item.sourceType as 'warehouse'|'boutique',variantId:toInt(item.variantId,0),
      quantity:(previous?.quantity||0)+item.quantity,
      activeQuantity:(previous?.activeQuantity||0)+(unresolved?0:item.quantity),
      unresolvedQuantity:(previous?.unresolvedQuantity||0)+(unresolved?item.quantity:0),
      needsConfirmation:false,
      stockId:0,before:0,reservedBefore:0,productId:0,productName:'',
      gender:null,color:null,material:null,length:null,size:null,
    })
  }
  for(const group of groups.values()) {
    const stock=await db.prepare(
      `SELECT s.id,s.quantity,s.reserved_quantity,v.product_id,p.name AS product_name,
              v.gender,v.color,v.material,v.length,v.size_label AS size,
              v.is_active AS variant_active,p.is_active AS product_active
       FROM inventory_stock s
       JOIN catalog_variants v ON v.id=s.variant_id
       JOIN catalog_products p ON p.id=v.product_id
       WHERE s.inventory_source=? AND s.variant_id=? LIMIT 1`
    ).bind(group.source,group.variantId).first<Record<string,unknown>>()
    if (!stock?.id || toInt(stock.variant_active,0)!==1 || toInt(stock.product_active,0)!==1) throw new CriticalOperationConflictError('Товар изменён в каталоге. Обновите заказ.')
    group.stockId=toInt(stock.id,0);group.before=toInt(stock.quantity,0);group.reservedBefore=toInt(stock.reserved_quantity,0)
    group.productId=toInt(stock.product_id,0);group.productName=cleanText(stock.product_name)
    group.gender=cleanText(stock.gender)||null;group.color=cleanText(stock.color)||null
    group.material=cleanText(stock.material)||null;group.length=cleanText(stock.length)||null;group.size=cleanText(stock.size)||null
    group.needsConfirmation=group.before<group.quantity
      || group.reservedBefore<group.activeQuantity || group.unresolvedQuantity>0
  }
  const requiredConfirmations=[] as DispatchStockConfirmationRequired['items']
  for(const group of groups.values()){
    const key=`${group.source}:${group.variantId}`
    const confirmation=confirmations.find(row=>`${row.source}:${row.variantId}`===key)
    if(confirmation && (confirmation.expectedQuantity!==group.before || confirmation.operationQuantity!==group.quantity)){
      fail('Остаток или выбранное количество изменились. Обновите отправку и подтвердите ещё раз.')
    }
    if(group.needsConfirmation && !confirmation){
      requiredConfirmations.push({
        source:group.source,variantId:group.variantId,
        expectedQuantity:group.before,trackedPhysicalQuantity:group.before,
        operationQuantity:group.quantity,productName:group.productName,
        reservationShortage:group.reservedBefore<group.activeQuantity || group.unresolvedQuantity>0,
      })
    }
  }
  if(confirmations.some(row=>!groups.has(`${row.source}:${row.variantId}`))){
    fail('В подтверждении есть товар, которого нет в выбранной отправке.')
  }
  if(requiredConfirmations.length)throw new DispatchStockConfirmationRequired(requiredConfirmations)

  // Commit in one D1 transaction. A competing worker must make a required
  // predicate fail and trigger the deliberate unique-key rollback below.
  const stamp=new Date().toISOString()
  const date=cleanText(input.dispatchDate)||stamp.slice(0,10)
  const statements:D1PreparedStatement[]=[
    db.prepare(`INSERT INTO order_dispatches(order_id,request_id,dispatch_date,created_at,actor,status)
       VALUES(?,?,?,?,?,'sent')`).bind(orderId,requestId,date,stamp,cleanText(input.actor)),
  ]
  if(v2Context){
    // A cancelled V2 does not erase its history. Only a precise, previously
    // UN-SHIPPED reservation restored by that cancellation may leave stock.
    // The evidence is rechecked *inside the dispatch transaction*, before
    // ANY sale movement, stock decrement, reservation fulfilment or new journal.
    const line=selected[0]
    statements.push(db.prepare(
      `SELECT json('RETURN_V2_RESUMED_DISPATCH_CONFLICT')
       WHERE NOT EXISTS(
         SELECT 1 FROM orders o
         JOIN return_v2_unified_postings up ON up.order_id=o.id
         JOIN return_v2_unified_cancellations uc ON uc.posting_id=up.id
            AND uc.order_id=o.id AND uc.return_id=up.return_id
         JOIN returns ret ON ret.id=up.return_id AND ret.order_id=o.id
         JOIN return_v2_unified_lines ul ON ul.posting_id=up.id
         JOIN order_items oi ON oi.id=ul.order_item_id AND oi.order_id=o.id
         JOIN inventory_reservations ir ON ir.id=ul.reservation_id
             AND ir.order_item_id=oi.id AND ir.order_id=o.id
         WHERE o.id=? AND o.updated_at=? AND o.pricing_mode='itemized_v1'
           AND o.order_status NOT IN ('archived','deleted') AND o.archived_at IS NULL
           AND o.total_amount=up.initial_total AND o.received_amount=uc.initial_received
           AND COALESCE(o.return_amount,0)=0
           AND COALESCE(o.shipping_status,'not_sent')<>'sent'
           AND up.id=? AND ret.status='cancelled'
           AND uc.initial_total=up.initial_total
           AND uc.initial_received=up.initial_received
           AND uc.reversed_amount=up.cash_refund
           AND uc.reservations_restore_confirmed=1
           AND (up.cash_refund=0 OR
             (uc.refund_recovered_at IS NOT NULL AND uc.recovery_method IS NOT NULL
              AND EXISTS(SELECT 1 FROM financial_events fe
               WHERE fe.order_id=o.id AND fe.event_key='return-v2:unified:cancelled:'||up.id
                 AND fe.event_type='refund_reversal' AND fe.amount_delta=up.cash_refund
                 AND fe.payment_method=uc.recovery_method)))
           AND (SELECT COUNT(*) FROM return_v2_unified_postings h WHERE h.order_id=o.id)=1
           AND (SELECT COUNT(*) FROM return_v2_postings h WHERE h.order_id=o.id)=0
           AND (SELECT COUNT(*) FROM returns h WHERE h.order_id=o.id)=1
           AND NOT EXISTS(SELECT 1 FROM exchanges e WHERE e.order_id=o.id)
           AND ul.action='cancel_unshipped_reservation'
           AND ul.order_item_id=? AND ul.contracted_quantity=ul.original_line_quantity
           AND ul.original_line_quantity=?
           AND ir.status='active' AND ir.quantity=?
           AND ir.variant_id=? AND ir.inventory_source=?
           AND oi.quantity=? AND oi.stock_writeoff_status='reserved'
           AND oi.unit_price=ul.sold_unit_price
           AND oi.line_total=oi.quantity*oi.unit_price
           AND NOT EXISTS(SELECT 1 FROM order_dispatch_items di
             WHERE di.order_item_id=oi.id)
           AND NOT EXISTS(SELECT 1 FROM return_v2_resumed_dispatches rd
             WHERE rd.posting_id=up.id AND rd.order_item_id=oi.id)
           AND NOT EXISTS(SELECT 1 FROM return_items ri WHERE ri.return_id=ret.id
             AND (ri.physical_received_at IS NOT NULL OR COALESCE(ri.restocked,0)<>0))
       )`
    ).bind(orderId,v2Context.expectedOrderVersion,v2Context.postingId,
       line.orderItemId,line.quantity,line.quantity,line.variantId,
       line.sourceType,line.quantity))
  }else if(v2Gate.v2SchemaReady){
    // A stale V1 dispatcher must not overtake a V2 financial posting.
    statements.push(db.prepare(
      `SELECT json('V1_DISPATCH_V2_CONFLICT')
       WHERE EXISTS(SELECT 1 FROM orders o WHERE o.id=?
          AND NOT (${legacyV1WriteExclusionSql('o.id')}))`
    ).bind(orderId))
  }
  for(const item of selectedStock) {
    const r=perItemReservation.get(item.orderItemId)!
    if (item.dispatchPriorIssued) {
      statements.push(db.prepare(
        `INSERT INTO inventory_model_meta(key,value,updated_at)
         SELECT 'human_inventory_v2','__prior_issued_dispatch_conflict__',?
         WHERE NOT EXISTS(
           SELECT 1 FROM order_items oi
           JOIN inventory_reservations r ON r.order_item_id=oi.id AND r.order_id=oi.order_id
           JOIN orders o ON o.id=oi.order_id
           WHERE oi.id=? AND oi.order_id=? AND oi.quantity=?
             AND oi.stock_writeoff_status='fulfilled' AND COALESCE(oi.is_workshop,0)=0
             AND r.id=? AND r.status='fulfilled' AND r.quantity=oi.quantity
             AND r.inventory_source=? AND r.variant_id=?
             AND ${priorIssueEvidenceSql('oi','r')}
             AND o.shipping_status<>'sent'
             AND o.order_status NOT IN ('archived','deleted')
             AND COALESCE(o.archived_at,'')=''
             AND NOT EXISTS(SELECT 1 FROM order_dispatch_items di
               WHERE di.order_item_id=oi.id AND di.cancelled_quantity<di.quantity)
             AND NOT EXISTS(SELECT 1 FROM return_items ri JOIN returns rt ON rt.id=ri.return_id
               WHERE ri.order_item_id=oi.id AND ri.quantity>0
                 AND COALESCE(rt.status,'completed')<>'cancelled')
             AND NOT EXISTS(SELECT 1 FROM inventory_lifecycle_events le
               WHERE le.order_id=oi.order_id AND le.order_item_id=oi.id AND le.status='pending')
         )`
      ).bind(stamp,item.orderItemId,orderId,item.originalQuantity,
        toInt(r.id,0),item.sourceType,item.variantId))
      continue
    }
    statements.push(db.prepare(
      `INSERT INTO inventory_model_meta(key,value,updated_at)
       SELECT 'human_inventory_v2','__selected_dispatch_conflict__',?
       WHERE NOT EXISTS (
         SELECT 1 FROM inventory_reservations r JOIN order_items oi ON oi.id=r.order_item_id
         JOIN orders o ON o.id=r.order_id
         WHERE r.id=? AND r.order_id=? AND r.order_item_id=? AND r.status=?
           AND r.quantity=? AND r.variant_id=? AND r.inventory_source=?
           AND oi.quantity=? AND oi.stock_writeoff_status=?
           AND (o.shipping_status<>'sent' OR EXISTS(
             SELECT 1 FROM inventory_lifecycle_events le
             JOIN exchanges e ON e.id=le.operation_id
               AND (e.new_order_item_id=oi.id OR EXISTS(
                 SELECT 1 FROM exchange_items ei WHERE ei.exchange_id=e.id
                   AND ei.id=le.operation_item_id AND ei.order_item_id=oi.id AND ei.role='new'
               ))
             WHERE le.id=? AND le.order_id=o.id AND le.order_item_id=oi.id
               AND le.operation_type='exchange' AND le.event_type='exchange_new_out'
               AND le.status='pending' AND le.pending_reason='awaiting_dispatch'
               AND COALESCE(e.status,'completed')<>'cancelled'
           ))
           AND o.order_status NOT IN ('archived','deleted')
           AND COALESCE(o.archived_at,'')=''
       )`
    ).bind(stamp,toInt(r.id,0),orderId,item.orderItemId,
      item.reservationStatus==='unresolved'?'unresolved':'active',
      item.originalQuantity,item.variantId,item.sourceType,item.originalQuantity,
      item.reservationStatus==='unresolved'?'pending_reservation':'reserved',
      toInt(item.exchangeEventId,0)))
  }
  for(const item of selectedWorkshop) {
    statements.push(db.prepare(
      `INSERT INTO inventory_model_meta(key,value,updated_at)
       SELECT 'human_inventory_v2','__workshop_dispatch_conflict__',?
       WHERE NOT EXISTS(
         SELECT 1 FROM order_items oi
         JOIN workshop_tasks t ON t.order_id=oi.order_id AND t.order_item_id=oi.id
         WHERE oi.order_id=? AND oi.id=? AND oi.quantity=? AND oi.is_workshop=1
           AND t.status IN ('ready','done')
           AND NOT EXISTS (SELECT 1 FROM order_dispatch_items di WHERE di.order_item_id=oi.id AND di.cancelled_quantity<di.quantity)
           AND (
             NOT EXISTS(SELECT 1 FROM orders o WHERE o.id=oi.order_id AND o.shipping_status='sent')
             OR EXISTS(SELECT 1 FROM exchanges e
               WHERE e.id=? AND e.order_id=oi.order_id
                 AND (e.new_order_item_id=oi.id OR EXISTS(
                   SELECT 1 FROM exchange_items ei WHERE ei.exchange_id=e.id
                     AND ei.role='new' AND ei.order_item_id=oi.id AND ei.quantity=oi.quantity))
                 AND COALESCE(e.status,'completed')<>'cancelled')
           )
       )`
    ).bind(stamp,orderId,item.orderItemId,item.quantity,toInt(item.exchangeWorkshopId,0)))
  }
  // Split each selected stock row BEFORE fulfilling it. The original item ID
  // remains the issued item; a newly minted item ID owns the remaining hold.
  // Both rows have unambiguous full-line status for legacy Return/Exchange UI.
  const copyWholesaleCost = selectedPhysicalStock.some(item=>item.originalQuantity>item.quantity)
    && (await readTableColumnSet(db,'order_items')).has('wholesale_unit_cost_snapshot');
  const wholesaleCostColumn = copyWholesaleCost ? ',wholesale_unit_cost_snapshot' : '';
  for (const item of selectedPhysicalStock) {
    const remaining = item.originalQuantity - item.quantity
    if (remaining <= 0) continue
    const r = perItemReservation.get(item.orderItemId)!
    const splitKey = `dispatch-rem:${requestId}:${item.orderItemId}`
    const splitItemSql = `(SELECT id FROM order_items
       WHERE order_id=? AND inventory_obligation_key=? ORDER BY id DESC LIMIT 1)`
    const pending = item.reservationStatus === 'unresolved'
    const itemState = pending ? 'pending_reservation' : 'reserved'
    const reservationState = pending ? 'unresolved' : 'active'
    statements.push(
      db.prepare(`INSERT INTO order_items (
        order_id,product_id,variant_id,product_name_snapshot,audience_type,gender_snapshot,
        color_snapshot,material_snapshot,length_snapshot,size_snapshot,quantity,unit_price,line_total,
        catalog_price_snapshot,is_workshop,source_type,workshop_comment,workshop_urgent,
        workshop_due_date,workshop_due_time,stock_writeoff_status,created_at,
        inventory_obligation_key,inventory_obligation_origin_at${wholesaleCostColumn}
      ) SELECT order_id,product_id,variant_id,product_name_snapshot,audience_type,gender_snapshot,
        color_snapshot,material_snapshot,length_snapshot,size_snapshot,?,unit_price,
        line_total - CAST(line_total * ? / quantity AS INTEGER),
        catalog_price_snapshot,0,source_type,workshop_comment,workshop_urgent,
        workshop_due_date,workshop_due_time,?, ?,
        ?,inventory_obligation_origin_at${wholesaleCostColumn}
        FROM order_items WHERE id=? AND order_id=? AND quantity=? AND stock_writeoff_status=?`
      ).bind(remaining,item.quantity,itemState,stamp,splitKey,item.orderItemId,orderId,item.originalQuantity,itemState),
      db.prepare(`INSERT INTO inventory_reservations(
        order_id,order_item_id,inventory_source,product_id,variant_id,quantity,status,
        reference_type,reference_id,unresolved_reason,created_at,updated_at)
        SELECT r.order_id,${splitItemSql},r.inventory_source,r.product_id,r.variant_id,?,
               r.status,r.reference_type,r.reference_id,r.unresolved_reason,?,?
        FROM inventory_reservations r WHERE r.id=? AND r.status=? AND r.quantity=?`
      ).bind(orderId,splitKey,remaining,stamp,stamp,toInt(r.id,0),reservationState,item.originalQuantity),
      db.prepare(`UPDATE order_items
        SET quantity=?,line_total=CAST(line_total * ? / quantity AS INTEGER)
        WHERE id=? AND quantity=? AND stock_writeoff_status=?`
      ).bind(item.quantity,item.quantity,item.orderItemId,item.originalQuantity,itemState),
    )
  }
  for(const g of groups.values()){
    const bounded=boundedDispatchStock(g.before,g.quantity,g.reservedBefore,g.activeQuantity)
    statements.push(
      db.prepare(`INSERT INTO inventory_model_meta(key,value,updated_at)
          SELECT 'human_inventory_v2','__dispatch_stock_changed__',?
          WHERE NOT EXISTS(
            SELECT 1 FROM inventory_stock WHERE id=? AND inventory_source=? AND variant_id=? AND quantity=? AND reserved_quantity=?
          )`).bind(stamp,g.stockId,g.source,g.variantId,g.before,g.reservedBefore),
      db.prepare(`UPDATE inventory_stock SET quantity=?,reserved_quantity=?,
        last_action='Отправка товаров',last_source_ref=?,updated_at=?
        WHERE id=? AND quantity=? AND reserved_quantity=?`
      ).bind(bounded.after,bounded.reservedAfter,`dispatch:${requestId}`,stamp,g.stockId,g.before,g.reservedBefore),
    )
    if(g.needsConfirmation){
      // Confirmation records the concrete physical shipment, not an invented
      // whole-SKU stocktake or a release of other orders' reservations.
      statements.push(db.prepare(
        `INSERT OR IGNORE INTO inventory_operation_evidence(
          evidence_key,inventory_source,variant_id,operation_type,operation_reference,
          tracked_physical_before,confirmed_operation_quantity,explained_quantity,unexplained_quantity,
          confirmed_by,occurred_at,created_at
        ) VALUES(?,?,?,'shipping',?,?,?,?,?,?,?,?)`
      ).bind(`dispatch:${requestId}:${g.source}:${g.variantId}`,
        g.source,g.variantId,`${order.external_id}:dispatch:${requestId}`,
        g.before,g.quantity,bounded.deducted,bounded.unaccounted,
        cleanText(input.actor)||'Сотрудник',stamp,stamp))
    }
  }
  const running=new Map(Array.from(groups.entries()).map(([k,g])=>[k,g.before]))
  for(const item of selected){
    const dispatchIdSql='(SELECT id FROM order_dispatches WHERE request_id=?)'
    if(item.sourceType==='workshop'){
      statements.push(db.prepare(
        `INSERT INTO order_dispatch_items(dispatch_id,order_item_id,source_type,variant_id,quantity,created_at)
         VALUES(${dispatchIdSql},?,'workshop',?,?,?)`
      ).bind(requestId,item.orderItemId,item.variantId||null,item.quantity,stamp))
      continue
    }
    const r=perItemReservation.get(item.orderItemId)!
    if (item.dispatchPriorIssued) {
      statements.push(db.prepare(
        `INSERT INTO order_dispatch_items(
          dispatch_id,order_item_id,source_type,variant_id,reservation_id,quantity,created_at
        ) VALUES(${dispatchIdSql},?,?,?,?,?,?)`
      ).bind(requestId,item.orderItemId,item.sourceType,item.variantId,toInt(r.id,0),item.quantity,stamp))
      continue
    }
    const group=groups.get(`${item.sourceType}:${toInt(item.variantId,0)}`)!
    const key=`${item.sourceType}:${item.variantId}`
    const beforeLine=running.get(key)||0
    const next=Math.max(0,beforeLine-item.quantity)
    const accountedDeduction=beforeLine-next
    running.set(key,next)
    const ref=`dispatch:${requestId}:item:${item.orderItemId}`
    statements.push(
      db.prepare(
        `INSERT INTO inventory_movements(
          inventory_source,movement_type,product_id,variant_id,product_name_snapshot,gender_snapshot,
          color_snapshot,material_snapshot,length_snapshot,size_snapshot,quantity_delta,quantity_after,
          reference_type,reference_id,comment,created_at
        ) VALUES(?,'sale',?,?,?,?,?,?,?,?,?,?,'order_dispatch',?,?,?)`
      ).bind(group.source,group.productId,group.variantId,group.productName,group.gender,group.color,
        group.material,group.length,group.size,-accountedDeduction,next,ref,
        `Отправлен заказ ${order.external_id}${group.needsConfirmation?' · наличие подтверждено при отправке':''}`,stamp),
      db.prepare(`UPDATE inventory_reservations SET quantity=?,status='fulfilled',
         unresolved_reason=NULL,fulfilled_at=?,updated_at=?
         WHERE id=? AND status=? AND quantity=?`
      ).bind(item.quantity,stamp,stamp,toInt(r.id,0),
        item.reservationStatus==='unresolved'?'unresolved':'active',item.originalQuantity),
      db.prepare(`UPDATE order_items SET stock_writeoff_status='fulfilled',stock_quantity_before=?,stock_quantity_after=?
         WHERE id=? AND stock_writeoff_status=?`
      ).bind(beforeLine,next,item.orderItemId,
        item.reservationStatus==='unresolved'?'pending_reservation':'reserved'),
      db.prepare(
        `INSERT INTO order_dispatch_items(
          dispatch_id,order_item_id,source_type,variant_id,reservation_id,movement_id,quantity,created_at
        ) VALUES(${dispatchIdSql},?,?,?,?,(
          SELECT id FROM inventory_movements WHERE reference_type='order_dispatch' AND reference_id=? ORDER BY id DESC LIMIT 1
        ),?,?)`
      ).bind(requestId,item.orderItemId,item.sourceType,item.variantId,toInt(r.id,0),ref,item.quantity,stamp),
    )
    const replacement = replacementByItem.get(item.orderItemId)
    if(replacement) {
      // Same D1 transaction: the exchange lifecycle and shipment ledger
      // must NEVER disagree about whether the replacement left the premises.
      statements.push(
        db.prepare(`INSERT INTO inventory_model_meta(key,value,updated_at)
          SELECT 'human_inventory_v2','__exchange_dispatch_state_conflict__',?
          WHERE NOT EXISTS(
            SELECT 1 FROM inventory_lifecycle_events le JOIN exchanges e ON e.id=le.operation_id
            WHERE le.id=? AND le.order_id=? AND le.order_item_id=?
              AND le.operation_id=? AND le.status='pending' AND le.pending_reason='awaiting_dispatch'
              AND le.variant_id=? AND le.quantity=? AND COALESCE(e.status,'completed')<>'cancelled'
          )`).bind(stamp,replacement.eventId,orderId,item.orderItemId,replacement.exchangeId,item.variantId,item.quantity),
        db.prepare(`UPDATE inventory_lifecycle_events
          SET status='applied',pending_reason=NULL,applied_at=?,updated_at=?,
              movement_id=(SELECT id FROM inventory_movements WHERE reference_type='order_dispatch'
                AND reference_id=? ORDER BY id DESC LIMIT 1),
              resolution_comment=?
          WHERE id=? AND order_id=? AND order_item_id=?
            AND status='pending' AND pending_reason='awaiting_dispatch'`)
          .bind(stamp,stamp,ref,'Отправлено в общей выдаче заказа',replacement.eventId,orderId,item.orderItemId),
      )
    }
  }
  // The legacy boolean is a compatibility projection. A partial shipment may
  // never mark the entire order sent.
  statements.push(db.prepare(
    `UPDATE orders SET
       shipping_status=CASE WHEN NOT EXISTS(
         SELECT 1 FROM order_items oi
         WHERE oi.order_id=orders.id AND oi.quantity>0
           AND ((COALESCE(oi.is_workshop,0)=0
                 AND (COALESCE(oi.stock_writeoff_status,'') NOT IN ('fulfilled','exchanged','cancelled','returned')
                   OR (oi.stock_writeoff_status='fulfilled'
                       AND NOT EXISTS(SELECT 1 FROM order_dispatch_items di
                         WHERE di.order_item_id=oi.id AND di.cancelled_quantity<di.quantity)
                       AND NOT EXISTS(SELECT 1 FROM return_items ri JOIN returns rt ON rt.id=ri.return_id
                         WHERE ri.order_item_id=oi.id AND ri.quantity>0
                           AND COALESCE(rt.status,'completed')<>'cancelled')
                         AND NOT ${recordedExchangeShipmentSql('oi')})))
             OR (COALESCE(oi.is_workshop,0)=1
                 AND NOT EXISTS(SELECT 1 FROM order_dispatch_items di
                   JOIN order_dispatches d ON d.id=di.dispatch_id
                   WHERE di.order_item_id=oi.id AND di.cancelled_quantity<di.quantity)))
       ) THEN 'sent' ELSE 'not_sent' END,
       shipping_date=CASE WHEN NOT EXISTS(
         SELECT 1 FROM order_items oi
         WHERE oi.order_id=orders.id AND oi.quantity>0
           AND ((COALESCE(oi.is_workshop,0)=0
                  AND (COALESCE(oi.stock_writeoff_status,'') NOT IN ('fulfilled','exchanged','cancelled','returned')
                   OR (oi.stock_writeoff_status='fulfilled'
                       AND NOT EXISTS(SELECT 1 FROM order_dispatch_items di
                         WHERE di.order_item_id=oi.id AND di.cancelled_quantity<di.quantity)
                       AND NOT EXISTS(SELECT 1 FROM return_items ri JOIN returns rt ON rt.id=ri.return_id
                         WHERE ri.order_item_id=oi.id AND ri.quantity>0
                           AND COALESCE(rt.status,'completed')<>'cancelled')
                         AND NOT ${recordedExchangeShipmentSql('oi')})))
                OR (COALESCE(oi.is_workshop,0)=1 AND NOT EXISTS(SELECT 1 FROM order_dispatch_items di WHERE di.order_item_id=oi.id AND di.cancelled_quantity<di.quantity)))
       ) THEN ? ELSE NULL END,
       updated_at=? WHERE id=? AND COALESCE(shipping_status,'not_sent')<>'sent'`
  ).bind(date,stamp,orderId))
  if(v2Context){
    // Unique journal is committed in the SAME batch as the physical sale.
    // Lost HTTP responses cannot create duplicate inventory movements.
    statements.push(db.prepare(
      `INSERT INTO return_v2_resumed_dispatches(
         request_id,posting_id,order_id,order_item_id,quantity,
         expected_order_version,created_at)
       SELECT d.request_id,?,?,?, ?,?,?
       FROM order_dispatches d WHERE d.request_id=? AND d.order_id=?`
    ).bind(v2Context.postingId,orderId,selected[0].orderItemId,
      selected[0].quantity,v2Context.expectedOrderVersion,stamp,requestId,orderId))
  }
  try{
    const result=await db.batch(statements)
    const first=result[0]
    if(toInt(first?.meta?.changes,0)!==1)fail('Отправка уже выполняется. Обновите заказ.')
  }catch(error){
    if(v2Gate.v2SchemaReady && !v2Context)
      await assertLegacyMutationAllowedAfterReturnV2(db,orderId,'shipping')
    const msg=cleanText(error instanceof Error?error.message:error)
    if(/unique constraint failed/i.test(msg)){
      const recorded=await db.prepare('SELECT id,order_id FROM order_dispatches WHERE request_id=?').bind(requestId).first<{id:number;order_id:number}>()
      if(recorded?.id && recorded.order_id===orderId) {
        await identicalReplay(recorded.id)
        return {ok:true,alreadyCommitted:true,dispatchId:recorded.id}
      }
      fail('Заказ или остаток изменился одновременно с отправкой. Обновите заказ.')
    }
    throw error
  }
  const saved=await db.prepare('SELECT id FROM order_dispatches WHERE request_id=?').bind(requestId).first<{id:number}>()
  return {ok:true,alreadyCommitted:false,dispatchId:saved?.id||null,shippedLines:selected.length,
    shippedQuantity:selected.reduce((n,x)=>n+x.quantity,0)}
}
