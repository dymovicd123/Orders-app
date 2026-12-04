export type FinanceSalesChannel = 'all' | 'retail' | 'wholesale'
export function readFinanceChannel(url: URL): FinanceSalesChannel {
  const value = url.searchParams.get('salesChannel') || 'all'
  if (value !== 'all' && value !== 'retail' && value !== 'wholesale') throw new Error('Неизвестный канал продаж.')
  return value
}
export function financeOrderChannelSql(channel: FinanceSalesChannel, orderId: string, orderRef: string): string {
  if (channel === 'all') return '1=1'
  return "(EXISTS (SELECT 1 FROM main.orders scoped_order WHERE scoped_order.id = "+orderId+" AND scoped_order.sales_channel = '"+channel+"') OR (NOT EXISTS (SELECT 1 FROM main.orders scoped_live WHERE scoped_live.id = "+orderId+") AND EXISTS (SELECT 1 FROM retained_sales_finance_only scoped_retained WHERE scoped_retained.original_order_id = "+orderId+" AND scoped_retained.order_ref = "+orderRef+" AND scoped_retained.sales_channel = '"+channel+"')))"
}
export function prepareChannelFinanceRead(db: D1Database, channel: FinanceSalesChannel, sql: string) {
  if (channel === 'all') return db.prepare(sql)
  const ctes: string[] = []
  if (/\b(?:FROM|JOIN)\s+orders\b/i.test(sql)) ctes.push("orders AS NOT MATERIALIZED (SELECT * FROM main.orders WHERE sales_channel = '"+channel+"')")
  if (/\b(?:FROM|JOIN)\s+financial_events\b/i.test(sql)) ctes.push("financial_events AS NOT MATERIALIZED (SELECT event.* FROM main.financial_events event WHERE "+financeOrderChannelSql(channel,'event.order_id','event.external_order_id')+")")
  return db.prepare(ctes.length ? 'WITH '+ctes.join(', ')+' '+sql : sql)
}
