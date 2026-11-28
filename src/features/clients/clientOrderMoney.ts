export type ClientOrderMoney = {
  total_amount: number
  debt_amount: number
  return_amount: number
  retained_only?: boolean
  retained_return_count?: number | null
  returns?: ReadonlyArray<{status?: string | null; amount?: number | null}>
}

export function clientOrderMoney(order: ClientOrderMoney) {
  const total = Math.max(0, Number(order.total_amount) || 0)
  const debt = Math.max(0, Number(order.debt_amount) || 0)
  const refund = Math.max(0, Number(order.return_amount) || 0)
  const hasActiveReturn = (order.returns || []).some(row =>
    (row.status || 'completed') !== 'cancelled')
  return {
    total,
    debt,
    refund,
    hasReturn: refund > 0 || hasActiveReturn,
    // Archive counts may include cancelled records. Do not infer an active
    // refund or debt from a retained history count alone.
    retainedReturnCount: order.retained_only ? Math.max(0, Number(order.retained_return_count) || 0) : 0,
  }
}
