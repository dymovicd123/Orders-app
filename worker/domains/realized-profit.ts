import {moneyValid,summarizeRealized} from '../../shared/realized-profit.ts'
import type {ProfitIdentity,RealizedEntry} from '../../shared/realized-profit.ts'
import type {MarginBasis,RealizationQuality} from '../../shared/business-performance.ts'
import {RETURN_V2_UNIFIED_INTEGRITY_QUERIES} from './return-v2-unified-integrity-sql.ts'
import {v2MoneyEvidenceSql} from './return-v2-money-parts.ts'

export const realizedOrdersSql=String.raw`
SELECT o.id,o.sales_channel AS channel,o.pricing_mode AS pricing,o.shipping_status AS shipping,
 SUBSTR(o.shipping_date,1,10) AS shipDate,o.total_amount AS total,
 EXISTS(SELECT 1 FROM critical_operations co WHERE co.target_type='order' AND co.target_id=o.id AND co.status='started') AS busy
FROM orders o WHERE o.order_status<>'deleted' AND (?3='all' OR o.sales_channel=?3)
AND (SUBSTR(o.shipping_date,1,10) BETWEEN ?1 AND ?2
 OR EXISTS(SELECT 1 FROM order_dispatches d WHERE d.order_id=o.id AND d.dispatch_date BETWEEN ?1 AND ?2)
 OR EXISTS(SELECT 1 FROM order_dispatches d JOIN order_dispatch_items di ON di.dispatch_id=d.id JOIN order_dispatch_corrections dc ON dc.dispatch_item_id=di.id WHERE d.order_id=o.id AND date(dc.created_at,'+5 hours') BETWEEN ?1 AND ?2)
 OR EXISTS(SELECT 1 FROM returns r WHERE r.order_id=o.id AND r.return_date BETWEEN ?1 AND ?2 AND COALESCE(r.status,'completed')<>'cancelled')
 OR EXISTS(SELECT 1 FROM exchanges e WHERE e.order_id=o.id AND e.exchange_date BETWEEN ?1 AND ?2 AND COALESCE(e.status,'completed')<>'cancelled')
 OR EXISTS(SELECT 1 FROM inventory_lifecycle_events le WHERE le.order_id=o.id AND le.status='applied' AND date(le.applied_at,'+5 hours') BETWEEN ?1 AND ?2)
) ORDER BY o.id LIMIT 3001
`;
export const realizedItemsSql=String.raw`
SELECT oi.id AS itemId,oi.order_id AS orderId,o.sales_channel AS channel,
 oi.product_id AS productId,oi.variant_id AS variantId,
 COALESCE(NULLIF(TRIM(p.name),''),NULLIF(TRIM(oi.product_name_snapshot),''),'Без названия') AS name,
 COALESCE(oi.material_snapshot,'') AS material,COALESCE(oi.length_snapshot,'') AS length,
 COALESCE(oi.gender_snapshot,'') AS gender,COALESCE(oi.audience_type,'') AS category,
 COALESCE(oi.color_snapshot,'') AS color,COALESCE(oi.size_snapshot,'') AS size,
 oi.quantity,oi.unit_price AS price,oi.line_total AS lineTotal,oi.stock_writeoff_status AS stockStatus,
 oi.wholesale_unit_cost_snapshot AS wholesaleCost,
 (SELECT CASE WHEN COUNT(*)=1 AND typeof(MAX(ep.cost_price))='integer' AND MAX(ep.cost_price)>=0 THEN MAX(ep.cost_price) END
 FROM catalog_variants cv JOIN catalog_stock_positions sp ON sp.id=cv.stock_position_id AND sp.product_id=cv.product_id
 JOIN catalog_execution_prices ep ON ep.stock_position_id=sp.id AND ep.category=cv.category
 WHERE cv.id=oi.variant_id AND cv.product_id=oi.product_id AND TRIM(COALESCE(oi.product_name_snapshot,''))=TRIM(p.name)) AS catalogCost,
 EXISTS(SELECT 1 FROM exchange_order_item_price_corrections ec WHERE ec.order_item_id=oi.id) AS priceCorrected
FROM order_items oi JOIN orders o ON o.id=oi.order_id LEFT JOIN catalog_products p ON p.id=oi.product_id
WHERE oi.order_id IN (SELECT CAST(value AS INTEGER) FROM json_each(?1)) ORDER BY oi.order_id,oi.id LIMIT 12001
`;
export const realizedDispatchesSql=String.raw`
SELECT d.order_id AS orderId,di.id AS id,di.order_item_id AS itemId,d.dispatch_date AS date,
 d.status,di.quantity,di.cancelled_quantity AS cancelled,di.variant_id AS variantId,di.source_type AS source,
 s.order_id AS snapshotOrder,s.quantity AS snapshotQuantity,s.variant_id AS snapshotVariant,s.source_type AS snapshotSource,
 s.unit_price AS snapshotPrice,s.unit_cost AS snapshotCost
FROM order_dispatches d JOIN order_dispatch_items di ON di.dispatch_id=d.id
LEFT JOIN retail_dispatch_cost_snapshots s ON s.dispatch_id=d.id AND s.order_item_id=di.order_item_id
WHERE d.order_id IN (SELECT CAST(value AS INTEGER) FROM json_each(?1)) ORDER BY d.dispatch_date,di.id LIMIT 16001
`;
export const realizedCorrectionsSql=String.raw`
SELECT d.order_id AS orderId,dc.dispatch_item_id AS dispatchId,date(dc.created_at,'+5 hours') AS date,dc.quantity,dc.stock_restored AS restored
FROM order_dispatch_corrections dc JOIN order_dispatch_items di ON di.id=dc.dispatch_item_id
JOIN order_dispatches d ON d.id=di.dispatch_id WHERE d.order_id IN (SELECT CAST(value AS INTEGER) FROM json_each(?1)) LIMIT 16001
`;
export const realizedReturnsSql=String.raw`
SELECT r.order_id AS orderId,r.id AS id,r.return_date AS date,r.amount,
 up.id AS postingId,up.initial_total-up.final_total AS reduction,
 CASE WHEN up.id IS NOT NULL AND json_valid(up.intent_fingerprint) THEN COALESCE(json_extract(up.intent_fingerprint,'$.historicalBaselineOnly'),0) ELSE 0 END AS baselineOnly,
 CASE WHEN up.id IS NOT NULL AND r.status='completed' AND r.amount=up.cash_refund AND up.cash_refund>=0 AND (up.cash_refund=0 OR ${v2MoneyEvidenceSql("'return-v2:unified:'||up.request_id",'r.order_id','r.id','up.cash_refund','up.refund_method')}) THEN 1 ELSE 0 END AS proven,
 EXISTS(SELECT 1 FROM exchanges e WHERE e.refund_return_id=r.id AND COALESCE(e.status,'completed')<>'cancelled') AS exchangeRefund
FROM returns r LEFT JOIN return_v2_unified_postings up ON up.return_id=r.id AND up.order_id=r.order_id
WHERE r.order_id IN (SELECT CAST(value AS INTEGER) FROM json_each(?1)) AND COALESCE(r.status,'completed')<>'cancelled' LIMIT 12001
`;
export const realizedReturnLinesSql=String.raw`
SELECT up.order_id AS orderId,up.return_id AS returnId,ul.order_item_id AS itemId,ul.action,
 ul.contracted_quantity AS quantity,ul.sold_unit_price AS price,ul.contract_reduction AS reduction,
 ri.id AS receiptId,ri.inventory_source AS destination,ri.physical_received_at AS receivedAt
FROM return_v2_unified_postings up JOIN returns r ON r.id=up.return_id AND r.order_id=up.order_id
JOIN return_v2_unified_lines ul ON ul.posting_id=up.id
LEFT JOIN return_items ri ON ri.return_id=r.id AND ri.order_item_id=ul.order_item_id
 AND ri.quantity=ul.contracted_quantity AND ri.amount=ul.contract_reduction AND ri.contract_quantity_applied=1 AND ri.physical_tracking=1
WHERE up.order_id IN (SELECT CAST(value AS INTEGER) FROM json_each(?1)) AND COALESCE(r.status,'completed')<>'cancelled' LIMIT 12001
`;
export const realizedExchangesSql=String.raw`
SELECT e.order_id AS orderId,e.id AS id,e.exchange_date AS date,
 (SELECT CASE WHEN COUNT(*)=1 THEN MAX(co.context_json) END FROM critical_operations co
 WHERE co.target_type='exchange' AND co.target_id=e.id AND co.operation_type='exchange_set_create' AND co.status='completed') AS context,
 EXISTS(SELECT 1 FROM exchange_order_item_price_corrections ec WHERE ec.exchange_id=e.id) AS corrected
FROM exchanges e WHERE e.order_id IN (SELECT CAST(value AS INTEGER) FROM json_each(?1)) AND COALESCE(e.status,'completed')<>'cancelled' LIMIT 12001
`;
export const realizedExchangeLinesSql=String.raw`
SELECT e.order_id AS orderId,ei.exchange_id AS exchangeId,ei.id AS receiptId,ei.order_item_id AS itemId,ei.role,ei.quantity,
 ei.inventory_source AS destination,ei.physical_received_at AS receivedAt,
 (SELECT CASE WHEN COUNT(*)=1 THEN MAX(ce.entity_key) END FROM critical_operation_entities ce JOIN critical_operations co ON co.request_id=ce.request_id
 WHERE co.target_type='exchange' AND co.target_id=e.id AND co.operation_type='exchange_set_create' AND co.status='completed'
 AND ce.entity_type='exchange_item' AND ce.entity_id=ei.id) AS planKey
FROM exchange_items ei JOIN exchanges e ON e.id=ei.exchange_id
WHERE e.order_id IN (SELECT CAST(value AS INTEGER) FROM json_each(?1)) AND COALESCE(e.status,'completed')<>'cancelled' LIMIT 12001
`;
export const realizedLifecycleSql=String.raw`
SELECT le.order_id AS orderId,le.operation_type AS operationType,le.operation_id AS operationId,le.operation_item_id AS receiptId,
 le.order_item_id AS itemId,le.event_type AS kind,le.quantity,date(le.applied_at,'+5 hours') AS date,
 CASE WHEN m.id IS NOT NULL AND m.variant_id IS le.variant_id AND m.inventory_source=le.inventory_source
 AND m.quantity_delta=CASE WHEN le.direction='out' THEN -le.quantity ELSE le.quantity END
 AND ((le.event_type='exchange_new_out' AND m.movement_type='sale') OR (le.direction='in' AND m.movement_type='return'))
 AND (SELECT COUNT(*) FROM inventory_lifecycle_events other WHERE other.movement_id=m.id AND other.status='applied')=1
 THEN 1 ELSE 0 END AS proven
FROM inventory_lifecycle_events le LEFT JOIN inventory_movements m ON m.id=le.movement_id
WHERE le.order_id IN (SELECT CAST(value AS INTEGER) FROM json_each(?1)) AND le.status='applied' LIMIT 16001
`;
export const realizedLegacyFlagsSql=String.raw`
SELECT o.id AS orderId,
 EXISTS(SELECT 1 FROM return_v2_postings p WHERE p.order_id=o.id) AS legacyReturn,
 EXISTS(SELECT 1 FROM return_v2_legacy_baselines b WHERE b.order_id=o.id) AS legacyBaseline
FROM orders o WHERE o.id IN (SELECT CAST(value AS INTEGER) FROM json_each(?1))
`;

type Order={id:number;channel:string;pricing:string;shipping:string;shipDate:string|null;total:number;busy:number}
type Item=Omit<ProfitIdentity,'modelKey'|'variantKey'>&{productId:number|null;variantId:number|null;quantity:number;price:number;lineTotal:number;stockStatus:string|null;wholesaleCost:number|null;catalogCost:number|null;priceCorrected:number}
type Dispatch={orderId:number;id:number;itemId:number;date:string;status:string;quantity:number;cancelled:number;variantId:number|null;source:string;snapshotOrder:number|null;snapshotQuantity:number|null;snapshotVariant:number|null;snapshotSource:string|null;snapshotPrice:number|null;snapshotCost:number|null}
type Correction={orderId:number;dispatchId:number;date:string|null;quantity:number;restored:number}
type ReturnRow={orderId:number;id:number;date:string;amount:number;postingId:number|null;reduction:number|null;exchangeRefund:number;baselineOnly:number;proven:number}
type ReturnLine={orderId:number;returnId:number;itemId:number;action:string;quantity:number;price:number;reduction:number;receiptId:number|null;destination:string|null;receivedAt:string|null}
type Exchange={orderId:number;id:number;date:string;context:string|null;corrected:number}
type ExchangeLine={orderId:number;exchangeId:number;receiptId:number;itemId:number;role:string;quantity:number;destination:string|null;receivedAt:string|null;planKey:string|null}
type Life={orderId:number;operationType:string;operationId:number;receiptId:number;itemId:number;kind:string;quantity:number;date:string|null;proven:number}
type LegacyFlag={orderId:number;legacyReturn:number;legacyBaseline:number}
type Evidence={orders:Order[];items:Item[];dispatches:Dispatch[];corrections:Correction[];returns:ReturnRow[];returnLines:ReturnLine[];exchanges:Exchange[];exchangeLines:ExchangeLine[];lifecycle:Life[];legacyFlags:LegacyFlag[];invalidReturns:ReadonlySet<number>}
type Sale={item:Item;date:string;quantity:number;price:number;unitCost:number|null;basis:MarginBasis}
type Reversal={item:Item;date:string;quantity:number;price:number;receiptId:number|null;operationId:number;kind:'return'|'exchange';destination:string|null;receivedAt:string|null}
const dateValid=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)
const positive=(v:unknown):v is number=>moneyValid(v)&&v>0
const identity=(i:Item):ProfitIdentity=>({...i,modelKey:i.productId?'id:'+i.productId:'name:'+i.name,variantKey:JSON.stringify([i.variantId,i.material,i.length,i.gender,i.category,i.color,i.size])})
const by=<T>(rows:T[],key:(r:T)=>number)=>{const map=new Map<number,T[]>();for(const r of rows){const k=key(r),a=map.get(k)||[];a.push(r);map.set(k,a)}return map}
const asCost=(i:Item,d?:Dispatch):{unitCost:number|null;basis:MarginBasis}=>{
 if(i.channel==='wholesale')return {unitCost:moneyValid(i.wholesaleCost)?i.wholesaleCost:null,basis:'snapshot'}
 const matches=d&&d.snapshotOrder===i.orderId&&d.snapshotQuantity===d.quantity&&d.snapshotVariant===d.variantId&&d.snapshotSource===d.source&&d.variantId===i.variantId
 if(matches&&moneyValid(d.snapshotCost))return {unitCost:d.snapshotCost,basis:'snapshot'}
 return {unitCost:moneyValid(i.catalogCost)?i.catalogCost:null,basis:'estimate'}
}
export function realizedEntries(e:Evidence,start:string,end:string){
 const entries:RealizedEntry[]=[],q:RealizationQuality={unresolvedOrders:0,unresolvedReturns:0,unresolvedExchanges:0,unresolvedShipments:0,returnsAmount:0,restoredCost:0,estimatedEvents:0,unknownEvents:0}
 const ordersBad=new Set<number>(),shipBad=new Set<number>(),retBad=new Set<number>(),exBad=new Set<number>()
 const itemMap=new Map(e.items.map(i=>[i.itemId,i]))
 const dispatchBy=by(e.dispatches,d=>d.orderId),itemsBy=by(e.items,i=>i.orderId),corrBy=by(e.corrections,c=>c.dispatchId),retBy=by(e.returns,r=>r.orderId),rlBy=by(e.returnLines,r=>r.returnId),exBy=by(e.exchanges,x=>x.orderId),elBy=by(e.exchangeLines,x=>x.exchangeId),lifeBy=by(e.lifecycle,x=>x.orderId)
 const flags=new Map(e.legacyFlags.map(f=>[f.orderId,f]))
 const relevant=(d:string|null)=>dateValid(d)&&d>=start&&d<=end
 for(const o of e.orders){
  const items=itemsBy.get(o.id)||[],dispatches=dispatchBy.get(o.id)||[],returns=retBy.get(o.id)||[],exchanges=exBy.get(o.id)||[],life=lifeBy.get(o.id)||[]
  const badShip=()=>{ordersBad.add(o.id);shipBad.add(o.id)}
  const badReturn=(id:number)=>{ordersBad.add(o.id);retBad.add(id)}
  const badExchange=(id:number)=>{ordersBad.add(o.id);exBad.add(id)}
  if(o.busy){badShip();continue}
  const saleBy=new Map<number,Sale[]>(),removed=new Map<number,number>(),reversals:Reversal[]=[]
  const addSale=(s:Sale)=>{const old=saleBy.get(s.item.itemId)||[];old.push(s);saleBy.set(s.item.itemId,old);entries.push({identity:identity(s.item),date:s.date,quantity:s.quantity,revenue:s.quantity*s.price,cost:s.unitCost===null?null:s.quantity*s.unitCost,basis:s.basis,kind:'sale'})}
  const itemFor=(id:number)=>{const i=itemMap.get(id);return i?.orderId===o.id?i:undefined}
  const validPrice=(i:Item)=>o.pricing==='itemized_v1'&&moneyValid(i.price)&&moneyValid(i.quantity)&&i.price*i.quantity===i.lineTotal&&!i.priceCorrected
  const activeReturns=returns.filter(r=>!r.exchangeRefund),legacy=flags.get(o.id)
  if(!dispatches.length&&!exchanges.length&&!activeReturns.length&&!legacy?.legacyReturn&&!legacy?.legacyBaseline&&o.shipping==='sent'&&dateValid(o.shipDate)){
   if(o.pricing==='itemized_v1'&&items.some(i=>i.quantity>0)&&items.every(i=>validPrice(i))&&items.reduce((n,i)=>n+i.lineTotal,0)===o.total){
    for(const i of items.filter(i=>i.quantity>0))addSale({item:i,date:o.shipDate,quantity:i.quantity,price:i.price,...asCost(i),basis:'estimate'})
   }else if(relevant(o.shipDate))badShip()
  }else{
   for(const d of dispatches){
    const i=itemFor(d.itemId),corrections=corrBy.get(d.id)||[]
    const touched=relevant(d.date)||corrections.some(c=>relevant(c.date))
    if(!i||!positive(d.quantity)||!moneyValid(d.cancelled)||d.cancelled>d.quantity||!dateValid(d.date)||d.variantId!==i.variantId){if(touched)badShip();continue}
    const snapshotMatches=d.snapshotOrder===o.id&&d.snapshotQuantity===d.quantity&&d.snapshotVariant===d.variantId&&d.snapshotSource===d.source
    const price=snapshotMatches&&moneyValid(d.snapshotPrice)?d.snapshotPrice:validPrice(i)?i.price:null
    if(price===null){if(touched)badShip();continue}
    const c=asCost(i,d),basis:MarginBasis=snapshotMatches&&moneyValid(d.snapshotPrice)?c.basis:(i.channel==='wholesale'&&validPrice(i)?c.basis:'estimate')
    const validCorrections=corrections.every(x=>x.orderId===o.id&&dateValid(x.date)&&x.date>=d.date&&positive(x.quantity)&&[0,1].includes(x.restored))&&corrections.reduce((n,x)=>n+x.quantity,0)===d.cancelled
    if(!validCorrections||(d.status==='cancelled'&&d.cancelled!==d.quantity)){if(touched||relevant(o.shipDate))badShip();continue}
    addSale({item:i,date:d.date,quantity:d.quantity,price,...c,basis})
    for(const x of corrections){
     entries.push({identity:identity(i),date:x.date!,quantity:-x.quantity,revenue:-x.quantity*price,cost:x.restored?(c.unitCost===null?null:-x.quantity*c.unitCost):0,basis,kind:'cancellation'})
     removed.set(i.itemId,(removed.get(i.itemId)||0)+x.quantity)
    }
   }
   for(const ex of exchanges){
    const lines=elBy.get(ex.id)||[]
    const touched=relevant(ex.date)||life.some(l=>l.operationType==='exchange'&&l.operationId===ex.id&&relevant(l.date))||dispatches.some(d=>relevant(d.date)&&lines.some(l=>l.itemId===d.itemId))
    let plan:any
    try{plan=JSON.parse(ex.context||'null')?.executionPlan}catch{}
    const ok=plan?.orderId===o.id&&plan.exchangeDate===ex.date&&Array.isArray(plan.oldItems)&&Array.isArray(plan.newItems)&&!ex.corrected&&lines.length===plan.oldItems.length+plan.newItems.length
    if(!ok){if(touched)badExchange(ex.id);continue}
    const matched=new Set<string>(),old:Reversal[]=[],newSales:Sale[]=[]
    let valid=true
    for(const l of lines){
     const i=itemFor(l.itemId),match=/^exchange:set:(old|new):([1-9]\d*)$/.exec(l.planKey||'')
     if(!i||!match||match[1]!==l.role||matched.has(l.planKey!)||!positive(l.quantity)){valid=false;break}
     matched.add(l.planKey!)
     const p=plan[l.role==='old'?'oldItems':'newItems'][Number(match[2])-1]
     if(!p){valid=false;break}
     if(l.role==='old'){
      if(p.orderItemId!==i.itemId||p.quantity!==l.quantity||!moneyValid(p.unitPrice)||p.removedValue!==p.unitPrice*l.quantity||typeof p.wasIssued!=='boolean'){valid=false;break}
      if(p.physicalState==='not_issued'&&!p.wasIssued)continue
      if(!p.wasIssued){valid=false;break}
      old.push({item:i,date:ex.date,quantity:l.quantity,price:p.unitPrice,receiptId:l.receiptId,operationId:ex.id,kind:'exchange',destination:l.destination,receivedAt:l.receivedAt})
     }else{
      if(p.item?.quantity!==l.quantity||!moneyValid(p.item?.unitPrice)||p.productId!==i.productId||p.variantId!==i.variantId){valid=false;break}
      const prior=life.filter(x=>x.operationType==='exchange'&&x.operationId===ex.id&&x.receiptId===l.receiptId&&x.itemId===i.itemId&&x.kind==='exchange_new_out')
      if(prior.length){
       const x=prior[0]
       if(prior.length!==1||!x.proven||!dateValid(x.date)||x.quantity!==l.quantity||dispatches.some(d=>d.itemId===i.itemId&&d.quantity>d.cancelled)){valid=false;break}
       newSales.push({item:i,date:x.date,quantity:l.quantity,price:p.item.unitPrice,...asCost(i)})
      }else if(p.shipmentState==='sent'&&!dispatches.some(d=>d.itemId===i.itemId&&d.quantity>d.cancelled)){valid=false;break}
     }
    }
    if(!valid||matched.size!==lines.length){if(touched)badExchange(ex.id);continue}
    for(const x of newSales)addSale(x)
    reversals.push(...old)
   }
   for(const r of activeReturns){
    const lines=rlBy.get(r.id)||[],touched=relevant(r.date)||life.some(l=>l.operationType==='return'&&l.operationId===r.id&&relevant(l.date))
    if(!r.postingId||!r.proven||e.invalidReturns.has(r.id)||!moneyValid(r.reduction)||lines.reduce((n,l)=>n+l.reduction,0)!==r.reduction){if(touched)badReturn(r.id);continue}
    if(!lines.length){if(r.baselineOnly===1&&r.reduction===0&&r.amount===0)continue;if(touched)badReturn(r.id);continue}
    const seen=new Set<number>(),pending:Reversal[]=[]
    let valid=true
    for(const l of lines){
     const i=itemFor(l.itemId)
     if(!i||seen.has(l.itemId)||!positive(l.quantity)||!moneyValid(l.price)||l.reduction!==l.quantity*l.price){valid=false;break}
     seen.add(l.itemId)
     if(l.action==='physical_return_pending'){
      if(!l.receiptId){valid=false;break}
      pending.push({item:i,date:r.date,quantity:l.quantity,price:l.price,receiptId:l.receiptId,operationId:r.id,kind:'return',destination:l.destination,receivedAt:l.receivedAt})
     }else if(!['cancel_unshipped_reservation','cancel_unresolved_reservation'].includes(l.action)||l.receiptId!==null){valid=false;break}
    }
    if(!valid){if(touched)badReturn(r.id);continue}
    reversals.push(...pending)
   }
   const used=new Map<number,number>()
   for(const r of reversals.sort((a,b)=>a.date.localeCompare(b.date)||a.operationId-b.operationId)){
    const sales=(saleBy.get(r.item.itemId)||[]).filter(s=>s.date<=r.date),cancelled=dispatches.filter(d=>d.itemId===r.item.itemId).flatMap(d=>corrBy.get(d.id)||[]).filter(c=>dateValid(c.date)&&c.date<=r.date).reduce((n,c)=>n+c.quantity,0)
    const cap=sales.reduce((n,s)=>n+s.quantity,0)-cancelled-(used.get(r.item.itemId)||0)
    const receipt=life.filter(l=>l.operationType===r.kind&&l.operationId===r.operationId&&l.receiptId===r.receiptId&&l.itemId===r.item.itemId&&l.kind===(r.kind==='return'?'return_in':'exchange_old_in'))
    const affected=relevant(r.date)||receipt.some(l=>relevant(l.date))
    const bad=()=>{if(affected){if(r.kind==='return')badReturn(r.operationId);else badExchange(r.operationId)}}
    if(!sales.length||cap<r.quantity||sales.some(s=>s.price!==r.price)){bad();continue}
    used.set(r.item.itemId,(used.get(r.item.itemId)||0)+r.quantity)
    entries.push({identity:identity(r.item),date:r.date,quantity:-r.quantity,revenue:-r.quantity*r.price,cost:0,basis:sales.some(s=>s.basis==='estimate')?'estimate':'snapshot',kind:r.kind})
    if(receipt.length){
     const x=receipt[0]
     if(receipt.length!==1||!x.proven||!dateValid(x.date)||x.date<r.date||x.quantity!==r.quantity){bad();continue}
     const cost=sales[0].unitCost,same=cost!==null&&sales.every(s=>s.unitCost===cost)
     entries.push({identity:identity(r.item),date:x.date,quantity:0,revenue:0,cost:same?-cost!*r.quantity:null,basis:sales.some(s=>s.basis==='estimate')?'estimate':'snapshot',kind:'receipt'})
    }else if(r.receivedAt&&['warehouse','boutique'].includes(r.destination||'')){bad()}
   }
   if(o.shipping==='sent'&&relevant(o.shipDate)){
    for(const i of items.filter(i=>i.quantity>0)){
     const delivered=(saleBy.get(i.itemId)||[]).reduce((n,s)=>n+s.quantity,0)-(removed.get(i.itemId)||0)-(used.get(i.itemId)||0)
     if(delivered!==i.quantity)badShip()
    }
   }else if(items.some(i=>i.quantity>0&&['written_off','sent'].includes(i.stockStatus||'')&&!(saleBy.get(i.itemId)||[]).length)&&dispatches.some(d=>relevant(d.date)))badShip()
  }
 }
 q.unresolvedOrders=ordersBad.size;q.unresolvedReturns=retBad.size;q.unresolvedExchanges=exBad.size;q.unresolvedShipments=shipBad.size
 return {entries,quality:q}
}
export async function readRealizedPerformance(db:D1Database,start:string,end:string,channel:string){
 const orders=(await db.prepare(realizedOrdersSql).bind(start,end,channel).all<Order>()).results||[]
 if(orders.length>3000)return {ok:false as const,message:'Выберите более короткий период.'}
 const ids=JSON.stringify(orders.map(o=>o.id))
 const read=async<T>(sql:string)=>(await db.prepare(sql).bind(ids).all<T>()).results||[]
 const [items,dispatches,corrections,returns,returnLines,exchanges,exchangeLines,lifecycle,legacyFlags]=await Promise.all([
  read<Item>(realizedItemsSql),read<Dispatch>(realizedDispatchesSql),read<Correction>(realizedCorrectionsSql),read<ReturnRow>(realizedReturnsSql),read<ReturnLine>(realizedReturnLinesSql),read<Exchange>(realizedExchangesSql),read<ExchangeLine>(realizedExchangeLinesSql),read<Life>(realizedLifecycleSql),read<LegacyFlag>(realizedLegacyFlagsSql)
 ])
 if([items,returns,returnLines,exchanges,exchangeLines].some(x=>x.length>12000)||[dispatches,corrections,lifecycle].some(x=>x.length>16000))return {ok:false as const,message:'Выберите более короткий период.'}
 // Validate each immutable posting independently; a later exchange or a legacy
 // return on the same order must not invalidate an otherwise documented event.
 const invalidReturns=new Set<number>()
 const postingIds=JSON.stringify(returns.filter(r=>r.postingId&&!r.exchangeRefund).map(r=>r.postingId))
 if(postingIds!=='[]'){
  for(const [index,query] of RETURN_V2_UNIFIED_INTEGRITY_QUERIES.entries()){
   if(index===2)continue // current contract total is not historical event evidence
   const batch=query.replace('SELECT COUNT(*) AS invalid_count','SELECT DISTINCT up.return_id AS id').replace('WHERE o.id=?','WHERE up.id IN (SELECT CAST(value AS INTEGER) FROM json_each(?))')
   if(batch===query||batch.includes('o.id=?'))throw new Error('Не удалось проверить историю возвратов.')
   for(const row of (await db.prepare(batch).bind(postingIds).all<{id:number}>()).results||[])invalidReturns.add(row.id)
  }
 }
 const {entries,quality}=realizedEntries({orders,items,dispatches,corrections,returns,returnLines,exchanges,exchangeLines,lifecycle,legacyFlags,invalidReturns},start,end)
 return {ok:true as const,summary:summarizeRealized(entries,quality,start,end)}
}
