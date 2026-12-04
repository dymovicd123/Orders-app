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
