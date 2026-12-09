import type {TrendRow,TrendQuality,TrendFinance} from '../../shared/warehouse-model-trends.ts'

export const modelTrendHistorySql=String.raw`
WITH eligible AS (
 SELECT id,external_id AS ref,sales_channel,order_date,1 AS live
 FROM orders WHERE order_date BETWEEN ?1 AND ?2 AND order_status NOT IN ('deleted','cancelled')
 AND (?3='all' OR sales_channel=?3)
 UNION ALL
 SELECT r.original_order_id,r.external_id,r.sales_channel,r.order_date,0
 FROM retained_order_summaries r WHERE r.order_date BETWEEN ?1 AND ?2
 AND COALESCE(r.order_status,'active') NOT IN ('deleted','cancelled')
 AND (?3='all' OR r.sales_channel=?3)
 AND NOT EXISTS(SELECT 1 FROM orders o WHERE o.id=r.original_order_id OR o.external_id=r.external_id)
), candidates AS (
 SELECT e.*,co.request_id,CASE WHEN json_valid(co.context_json) THEN co.context_json ELSE '{}' END AS context,
 COUNT(*) OVER(PARTITION BY e.ref) AS n
 FROM eligible e JOIN critical_operations co ON co.target_id=e.id
 WHERE co.target_type='order' AND co.operation_type='order_create' AND co.status='completed'
), plans AS (
 SELECT *,json_extract(context,'$.plan') AS plan
 FROM candidates WHERE n=1 AND json_extract(context,'$.recoveredLegacyCreatePlan') IS NOT 1
 AND json_extract(context,'$.plan.externalId')=ref
 AND COALESCE(json_extract(context,'$.plan.salesChannel'),'retail')=sales_channel
 AND json_type(context,'$.plan.normalizedItems')='array'
 AND json_type(context,'$.plan.preResolvedCatalog')='array'
 AND json_array_length(context,'$.plan.normalizedItems')>0
 AND json_array_length(context,'$.plan.normalizedItems')=json_array_length(context,'$.plan.preResolvedCatalog')
), parsed AS (
 SELECT p.ref,p.plan,j.key,CASE WHEN j.type='object' THEN j.value ELSE '{}' END AS item,
 CASE WHEN json_type(p.plan,'$.preResolvedCatalog['||j.key||']')='object'
 THEN json_extract(p.plan,'$.preResolvedCatalog['||j.key||']') ELSE '{}' END AS identity
 FROM plans p JOIN json_each(p.plan,'$.normalizedItems') j
), valid_plans AS (
 SELECT ref FROM parsed GROUP BY ref HAVING MIN(CASE
  WHEN json_type(item,'$.productName')='text' AND LENGTH(TRIM(json_extract(item,'$.productName')))>0
   AND json_type(item,'$.quantity')='integer' AND json_extract(item,'$.quantity')>0
   AND json_extract(item,'$.sourceType') IN ('warehouse','boutique','workshop')
   AND json_extract(item,'$.category') IN ('adult','child')
  THEN 1 ELSE 0 END)=1
), original_lines AS (
 SELECT p.ref,CASE WHEN json_type(p.identity,'$.productId')='integer' AND json_extract(p.identity,'$.productId')>0
  THEN json_extract(p.identity,'$.productId') END AS product_id,
 TRIM(json_extract(p.item,'$.productName')) AS product,
 json_extract(p.item,'$.sourceType') AS source,json_extract(p.item,'$.category') AS category,
 json_extract(p.item,'$.quantity') AS sold,0 AS returned,
 CASE WHEN json_type(p.item,'$.unitPrice')='integer' AND (json_extract(p.item,'$.unitPrice')>0
  OR (json_extract(p.plan,'$.pricingMode')='itemized_v1' AND json_extract(p.item,'$.unitPrice')=0))
 THEN json_extract(p.item,'$.unitPrice') END AS price,0 AS fallback
 FROM parsed p JOIN valid_plans v ON v.ref=p.ref
), live_items AS (
 SELECT e.ref,e.id AS order_id,oi.id,oi.product_id,COALESCE(NULLIF(TRIM(oi.product_name_snapshot),''),'Без названия') AS product,
 CASE WHEN oi.is_workshop=1 THEN 'workshop' ELSE COALESCE(NULLIF(oi.source_type,''),'warehouse') END AS source,
 CASE WHEN oi.audience_type IN ('adult','ВЗРОСЛЫЙ','Взрослый') THEN 'adult'
  WHEN oi.audience_type IN ('child','ДЕТСКИЙ','Детский') THEN 'child' ELSE 'unknown' END AS category,
 oi.quantity,oi.stock_writeoff_status,
 CASE WHEN oi.unit_price>0 OR (o.pricing_mode='itemized_v1' AND oi.unit_price=0) THEN oi.unit_price END AS price
 FROM eligible e JOIN orders o ON e.live=1 AND o.id=e.id JOIN order_items oi ON oi.order_id=o.id
), fallback_lines AS (
 SELECT l.ref,l.product_id,l.product,l.source,l.category,l.quantity AS sold,0 AS returned,l.price,l.quantity AS fallback
 FROM live_items l WHERE l.quantity>0 AND COALESCE(l.stock_writeoff_status,'') NOT IN ('cancelled','replaced_edit','reversed_delete')
 AND NOT EXISTS(SELECT 1 FROM valid_plans p WHERE p.ref=l.ref)
), return_lines AS (
 SELECT l.ref,l.product_id,l.product,l.source,l.category,0 AS sold,SUM(ri.quantity) AS returned,NULL AS price,0 AS fallback
 FROM live_items l JOIN return_items ri ON ri.order_item_id=l.id JOIN returns r ON r.id=ri.return_id AND r.order_id=l.order_id
 WHERE r.return_date<=?2 AND COALESCE(r.status,'completed')<>'cancelled' AND ri.quantity>0
 AND NOT EXISTS(SELECT 1 FROM exchanges e WHERE e.refund_return_id=r.id AND COALESCE(e.status,'completed')<>'cancelled')
 GROUP BY l.ref,l.id,l.product_id,l.product,l.source,l.category
), all_lines AS (
 SELECT * FROM original_lines UNION ALL SELECT * FROM fallback_lines UNION ALL SELECT * FROM return_lines
), named AS (
 SELECT CASE WHEN l.product_id>0 THEN 'product:'||l.product_id ELSE 'name:'||l.product END AS product_key,
 COALESCE(NULLIF(TRIM(p.name),''),l.product) AS product,l.source,l.category,l.sold,l.returned,l.price,l.fallback
 FROM all_lines l LEFT JOIN catalog_products p ON p.id=l.product_id
), models AS (
 SELECT 'model' AS kind,product_key,MAX(product) AS product,source,category,
 SUM(sold) AS sold,SUM(returned) AS returned,SUM(CASE WHEN price IS NOT NULL THEN sold ELSE 0 END) AS priced,
 SUM(CASE WHEN price IS NOT NULL THEN sold*price ELSE 0 END) AS revenue,SUM(fallback) AS fallback,
 0 AS original_orders,0 AS fallback_orders,0 AS missing_orders,0 AS retained_orders
 FROM named GROUP BY product_key,source,category
), quality AS (
 SELECT 'quality' AS kind,'' AS product_key,'' AS product,'' AS source,'' AS category,
 0 AS sold,0 AS returned,0 AS priced,0 AS revenue,0 AS fallback,
 COALESCE(SUM(CASE WHEN p.ref IS NOT NULL THEN 1 ELSE 0 END),0) AS original_orders,
 COALESCE(SUM(CASE WHEN p.ref IS NULL AND EXISTS(SELECT 1 FROM fallback_lines l WHERE l.ref=e.ref) THEN 1 ELSE 0 END),0) AS fallback_orders,
 COALESCE(SUM(CASE WHEN p.ref IS NULL AND NOT EXISTS(SELECT 1 FROM fallback_lines l WHERE l.ref=e.ref) THEN 1 ELSE 0 END),0) AS missing_orders,
 COALESCE(SUM(CASE WHEN e.live=0 THEN 1 ELSE 0 END),0) AS retained_orders
 FROM eligible e LEFT JOIN valid_plans p ON p.ref=e.ref
)
SELECT * FROM quality UNION ALL SELECT * FROM models LIMIT 6002
`
type Raw={kind:string;product_key:string;product:string;source:string;category:string;sold:number;returned:number;priced:number;revenue:number;fallback:number;original_orders:number;fallback_orders:number;missing_orders:number;retained_orders:number}
export function decodeModelTrendHistory(raw:Raw[]):{rows:TrendRow[];quality:TrendQuality}{
 const q=raw.find(r=>r.kind==='quality')
 if(!q||raw.length>6001)throw Error('Не удалось получить полную выборку динамики.')
 const quality={originalOrders:q.original_orders,fallbackOrders:q.fallback_orders,missingOrders:q.missing_orders,retainedOrders:q.retained_orders}
 const rows=raw.filter(r=>r.kind==='model').map(r=>({productKey:r.product_key,product:r.product,source:r.source,category:r.category,sold:r.sold,returned:r.returned,net:Math.max(0,r.sold-r.returned),pricedQuantity:r.priced,knownRevenue:r.revenue,fallbackQuantity:r.fallback}))
 return {rows,quality}
}
export async function readModelTrendHistory(db:D1Database,start:string,end:string,channel:string){
 const result=await db.prepare(modelTrendHistorySql).bind(start,end,channel).all<Raw>()
 return decodeModelTrendHistory(result.results||[])
}

 // Financial basis intentionally matches the dashboard's current live order totals.
 // Do not subtract refunds again, or allocate a disputed order total to arbitrary models.
 export const modelTrendFinanceSql=String.raw`
 WITH finance_orders AS (
 SELECT id,COALESCE(total_amount,0) AS amount
 FROM orders WHERE order_date BETWEEN ?1 AND ?2 AND order_status<>'deleted'
 AND (?3='all' OR sales_channel=?3)
 ), finance_lines AS (
 SELECT o.id AS order_id,oi.product_id,COALESCE(NULLIF(TRIM(oi.product_name_snapshot),''),'Без названия') AS product,
 CASE WHEN oi.is_workshop=1 THEN 'workshop' ELSE COALESCE(NULLIF(oi.source_type,''),'warehouse') END AS source,
 CASE WHEN oi.audience_type IN ('adult','ВЗРОСЛЫЙ','Взрослый') THEN 'adult'
 WHEN oi.audience_type IN ('child','ДЕТСКИЙ','Детский') THEN 'child' ELSE 'unknown' END AS category,
 oi.quantity,oi.line_total AS amount
 FROM finance_orders o JOIN order_items oi ON oi.order_id=o.id
 WHERE oi.quantity>0 AND COALESCE(oi.stock_writeoff_status,'') NOT IN ('cancelled','replaced_edit','reversed_delete')
 ), reconciled AS (
 SELECT o.id,o.amount,CASE WHEN COALESCE(SUM(l.amount),0)=o.amount
 AND SUM(CASE WHEN l.order_id IS NOT NULL AND (l.amount IS NULL OR l.amount<0) THEN 1 ELSE 0 END)=0
 THEN 1 ELSE 0 END AS verified
 FROM finance_orders o LEFT JOIN finance_lines l ON l.order_id=o.id GROUP BY o.id,o.amount
 ), allocated AS (
 SELECT CASE WHEN l.product_id>0 THEN 'product:'||l.product_id ELSE 'name:'||l.product END AS product_key,
 COALESCE(NULLIF(TRIM(p.name),''),l.product) AS product,l.source,l.category,l.quantity,l.amount
 FROM finance_lines l JOIN reconciled r ON r.id=l.order_id AND r.verified=1
 LEFT JOIN catalog_products p ON p.id=l.product_id
 )
 SELECT 'total' AS kind,'' AS product_key,'' AS product,'' AS source,'' AS category,0 AS quantity,
 COALESCE(SUM(amount),0) AS amount,COALESCE(SUM(CASE WHEN verified=0 THEN amount ELSE 0 END),0) AS unallocated,
 COALESCE(SUM(CASE WHEN verified=0 AND amount<>0 THEN 1 ELSE 0 END),0) AS unallocated_orders
 FROM reconciled
 UNION ALL
 SELECT 'model',product_key,MAX(product),source,category,SUM(quantity),SUM(amount),0,0
 FROM allocated GROUP BY product_key,source,category LIMIT 6002
 `
 type FinanceRaw={kind:string;product_key:string;product:string;source:string;category:string;quantity:number;amount:number;unallocated:number;unallocated_orders:number}
 export function decodeModelTrendFinance(raw:FinanceRaw[]):TrendFinance{
 const total=raw.find(r=>r.kind==='total')
 if(!total||raw.length>6001)throw Error('Не удалось получить полную выборку стоимости заказов.')
 const rows=raw.filter(r=>r.kind==='model').map(r=>({productKey:r.product_key,product:r.product,source:r.source,category:r.category,quantity:r.quantity,revenue:r.amount}))
 if(rows.reduce((n,r)=>n+r.revenue,0)+total.unallocated!==total.amount)throw Error('Не удалось сверить стоимость заказов.')
 return {total:total.amount,unallocated:total.unallocated,unallocatedOrders:total.unallocated_orders,rows}
 }
 export async function readModelTrendFinance(db:D1Database,start:string,end:string,channel:string){
 const result=await db.prepare(modelTrendFinanceSql).bind(start,end,channel).all<FinanceRaw>()
 return decodeModelTrendFinance(result.results||[])
 }
