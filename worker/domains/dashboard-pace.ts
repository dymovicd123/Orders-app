// Calendar periods use the same Almaty business date as the dashboard.
export function dashboardPaceDates(today: string) {
  const [year, month, day] = today.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1, day))
  if (date.toISOString().slice(0, 10) !== today) throw new Error('Invalid dashboard date')
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate()
  const previousDays = new Date(Date.UTC(year, month - 1, 0)).getUTCDate()
  const comparisonDays = Math.min(day, previousDays)
  const iso = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10)
  return {
    today,
    elapsedDays: day,
    daysInMonth,
    remainingDays: daysInMonth - day,
    comparisonDays,
    currentStart: iso(year, month, 1),
    currentComparisonEnd: iso(year, month, comparisonDays),
    previousStart: iso(year, month - 1, 1),
    previousEnd: iso(year, month - 1, comparisonDays),
  }
}

export function calculateDashboardPace(
  dates: ReturnType<typeof dashboardPaceDates>,
  netCash: number,
  plan: number,
  comparisonCurrent: number,
  comparisonPrevious: number,
) {
  const { elapsedDays, daysInMonth, remainingDays } = dates
  const averagePerDay = netCash / elapsedDays
  const forecast = averagePerDay * daysInMonth
  const hasPlan = plan > 0
  const outstanding = hasPlan ? Math.max(0, plan - netCash) : null
  return {
    ...dates,
    netCash,
    plan,
    elapsedFraction: elapsedDays / daysInMonth,
    averagePerDay: Math.round(averagePerDay),
    forecast: Math.round(forecast),
    forecastPlanFraction: hasPlan ? Math.max(0, forecast) / plan : null,
    requiredPerDay: outstanding === null ? null : outstanding === 0 ? 0 :
      remainingDays > 0 ? Math.ceil(outstanding / remainingDays) : null,
    outstanding,
    comparisonCurrent,
    comparisonPrevious,
    comparisonChange: comparisonPrevious > 0
      ? (comparisonCurrent - comparisonPrevious) / comparisonPrevious : null,
  }
}

// Identical money basis to monthly plan progress: payment dates, minus
// non-cancelled refunds by their operation dates, excluding deleted orders.
// Both sums are bounded by business dates; no order-line or stock scans.
export const dashboardPaceCashSql = `SELECT
  COALESCE((SELECT SUM(p.amount) FROM payments p JOIN orders o ON o.id = p.order_id
    WHERE p.payment_date BETWEEN ? AND ? AND o.order_status <> 'deleted' AND o.sales_channel='retail'), 0)
  - COALESCE((SELECT SUM(r.amount) FROM returns r JOIN orders o ON o.id = r.order_id
    WHERE r.return_date BETWEEN ? AND ? AND COALESCE(r.status, 'completed') <> 'cancelled'
    AND o.order_status <> 'deleted' AND o.sales_channel='retail'), 0) AS net_cash`
