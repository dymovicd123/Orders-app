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
