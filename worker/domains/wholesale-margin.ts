import {cleanText,canonicalStockPositionValue,normalizeAudienceCategory} from '../core/text.ts'
import {resolveCatalogValueAlias} from './catalog.ts'
import {readTableColumnSet} from '../core/sql.ts'

export type SalesChannel = 'retail' | 'wholesale'

export type WholesaleMarginLine = {
  quantity: number
  saleAmount: number
  unitCostSnapshot: number | null
}

export function normalizeSalesChannel(value: unknown): SalesChannel {
  if (value === undefined || value === 'retail') return 'retail'
  if (value === 'wholesale') return 'wholesale'
  throw new RangeError('Неизвестное направление продаж.')
}

export function calculateWholesaleMargin(lines: readonly WholesaleMarginLine[]) {
  let revenue = 0
  let knownCost = 0
  let unpricedLines = 0
  let quantity = 0
  const safe = (value: number) => {
    if (!Number.isSafeInteger(value) || value < 0) throw new RangeError('Некорректные данные расчёта оптовой продажи.')
    return value
  }
  for (const line of lines) {
    safe(line.quantity)
    safe(line.saleAmount)
    if (line.quantity === 0) {
      if (line.saleAmount !== 0) throw new RangeError('Сумма без количества.')
      continue
    }
    quantity = safe(quantity + line.quantity)
    revenue = safe(revenue + line.saleAmount)
    if (line.unitCostSnapshot === null) {
      unpricedLines++
      continue
    }
    knownCost = safe(knownCost + safe(safe(line.unitCostSnapshot) * line.quantity))
  }
  const cost = unpricedLines ? null : knownCost
  const grossProfit = cost === null ? null : revenue - cost
  return {quantity,revenue,cost,grossProfit,marginPercent:grossProfit === null || revenue === 0 ? null : grossProfit / revenue * 100,unpricedLines}
}

export async function readWholesaleCatalogUnitCost(db: D1Database, productId: number, variantId: number): Promise<number | null> {
  if (!Number.isSafeInteger(productId) || productId <= 0 || !Number.isSafeInteger(variantId) || variantId <= 0) return null
  const result = await db.prepare(`
    SELECT ep.cost_price
    FROM catalog_variants cv
    JOIN catalog_products p ON p.id=cv.product_id AND p.is_active=1
    JOIN catalog_stock_positions sp ON sp.id=cv.stock_position_id AND sp.product_id=cv.product_id AND sp.is_active=1
    JOIN catalog_execution_prices ep ON ep.stock_position_id=sp.id AND ep.category=cv.category
    WHERE cv.id=? AND cv.product_id=? AND cv.is_active=1
    LIMIT 2
  `).bind(variantId,productId).all<{cost_price:number|null}>()
  const rows = result.results || []
  const cost = rows.length === 1 ? rows[0].cost_price : null
  return typeof cost === 'number' && Number.isSafeInteger(cost) && cost >= 0 && cost <= 1000000000 ? cost : null
}

export type WholesaleWorkshopCostIdentity={isWorkshop:boolean;material:string;length:string;category:string;size:string}
export async function readWholesaleOrderItemCost(db:D1Database,productId:number,variantId:number,item:WholesaleWorkshopCostIdentity):Promise<number|null>{
 if(variantId>0)return readWholesaleCatalogUnitCost(db,productId,variantId)
 if(!item.isWorkshop||!Number.isSafeInteger(productId)||productId<=0||!cleanText(item.material)||!cleanText(item.length))return null
 const material=canonicalStockPositionValue(await resolveCatalogValueAlias(db,'material',canonicalStockPositionValue(item.material)))
 const length=canonicalStockPositionValue(await resolveCatalogValueAlias(db,'length',canonicalStockPositionValue(item.length)))
 const category=normalizeAudienceCategory(item.category,item.size)
 const result=await db.prepare(`
 SELECT ep.cost_price FROM catalog_stock_positions sp
 JOIN catalog_products p ON p.id=sp.product_id AND p.is_active=1
 LEFT JOIN catalog_execution_prices ep ON ep.stock_position_id=sp.id AND ep.category=?
 WHERE sp.product_id=? AND sp.is_active=1 AND sp.material=? AND sp.length=?
 LIMIT 2
 `).bind(category,productId,material,length).all<{cost_price:number|null}>()
 const rows=result.results||[],cost=rows.length===1?rows[0].cost_price:null
 return typeof cost==='number'&&Number.isSafeInteger(cost)&&cost>=0&&cost<=1000000000?cost:null
}

export async function readWholesaleOrderMargin(db: D1Database, orderId: number) {
  const order = await db.prepare(`SELECT id, total_amount, wholesale_created_by_user_id
    FROM orders WHERE id=? AND sales_channel='wholesale' AND order_status NOT IN ('deleted','archived')`).bind(orderId)
    .first<{id:number;total_amount:number;wholesale_created_by_user_id:number|null}>()
  if (!order) return null
  const result = await db.prepare(`SELECT id,product_name_snapshot,quantity,line_total,wholesale_unit_cost_snapshot
    FROM order_items WHERE order_id=? AND quantity>0 ORDER BY id`).bind(orderId)
    .all<{id:number;product_name_snapshot:string;quantity:number;line_total:number;wholesale_unit_cost_snapshot:number|null}>()
  const lines = (result.results || []).map(row => ({
    itemId:row.id, productName:row.product_name_snapshot,
    saleAmount:row.line_total, unitCostSnapshot:row.wholesale_unit_cost_snapshot,
    ...calculateWholesaleMargin([{quantity:row.quantity,saleAmount:row.line_total,unitCostSnapshot:row.wholesale_unit_cost_snapshot}]),
  }))
  const totals = calculateWholesaleMargin(lines)
  return {orderId:order.id,createdByUserId:order.wholesale_created_by_user_id,lines,totals,
    // Do not present a trustworthy margin when a later operation diverges from the line sum.
    reconciled:totals.revenue===order.total_amount}
}

// Old pre-foundation fixtures and deployments contain only retail orders.
export async function isWholesaleOrder(db:D1Database,orderId:number){
  if(!(await readTableColumnSet(db,'orders')).has('sales_channel'))return false
  const row=await db.prepare('SELECT sales_channel FROM orders WHERE id=?').bind(orderId).first<{sales_channel:string}>()
  return row?.sales_channel==='wholesale'
}
export async function readWholesaleCostSnapshots(db:D1Database,orderId:number){
 const result=await db.prepare('SELECT id,product_id,variant_id,wholesale_unit_cost_snapshot,material_snapshot,length_snapshot,audience_type,is_workshop FROM order_items WHERE order_id=? AND quantity>0').bind(orderId).all<{id:number;product_id:number|null;variant_id:number|null;wholesale_unit_cost_snapshot:number|null;material_snapshot:string|null;length_snapshot:string|null;audience_type:string|null;is_workshop:number}>()
 return new Map((result.results||[]).map(row=>[row.id,row]))
}
