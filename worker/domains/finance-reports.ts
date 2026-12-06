import { readFinanceChannel, prepareChannelFinanceRead } from './finance-channel.ts'
import { readDeliveryExpensesForPeriod } from './delivery-expenses.ts'
// Step 190.6A: structural module extracted from worker/index.ts.
// Business behavior is intentionally unchanged.
import { mapSqlRows } from '../core/sql.ts'
import { canonicalPaymentMethodName, cleanText, toInt } from '../core/text.ts'
import { normalizeManagerColor, parseReportDateRange } from './activity.ts'
import { isOrderPricingFoundationEnabled } from './orders-relations.ts'
import { listCallCentreRecords, listLeadRecords, listPlans, listTeamEmployees } from './team.ts'

// An exchange cash correction records the immutable event under exchange.id,
// but its retained payment row is keyed by payment.id. Match by their proven
// active relationship, not by a guessed amount or creation timestamp.
export function matchExchangePaymentLineage(
  events: Array<Record<string, unknown>>,
  payment: { exchangeId: number; orderId: number; paymentDate: string; amount: number; method: string; operationType: string },
): Array<Record<string, unknown>> {
  if (payment.operationType !== 'exchange_extra' || payment.exchangeId <= 0) return [];
  return events.filter(event =>
    cleanText(event.source_type) === 'exchange'
    && toInt(event.source_id, 0) === payment.exchangeId
    && toInt(event.order_id, 0) === payment.orderId
    && cleanText(event.event_type) === payment.operationType
    && cleanText(event.event_date) === payment.paymentDate
    && Number(event.amount_delta || 0) === payment.amount
    && canonicalPaymentMethodName(event.payment_method) === payment.method
  );
}

export const productDayDistinctOrdersSql = `SELECT o.order_date AS date, COUNT(DISTINCT o.id) AS order_count
 FROM orders o JOIN order_items oi ON oi.order_id=o.id
 WHERE o.order_date BETWEEN ? AND ? AND o.order_status<>'deleted' AND oi.quantity>0
 GROUP BY o.order_date`;

export async function listFinanceReports(db: D1Database, url: URL) {
  const runD1Bounded = async (tasks: Array<() => Promise<any>>) => {
    const results: any[] = [];
    for (let index = 0; index < tasks.length; index += 6) {
      results.push(...await Promise.all(tasks.slice(index, index + 6).map(task => task())));
    }
    return results;
  };

  const financeWorkspaceOnly = cleanText(url.searchParams.get('scope')).toLowerCase() === 'finance';
  // Opt-in only: legacy/full and finance workspace contracts remain unchanged.
  const requestedReport = cleanText(url.searchParams.get('reportType'));
  const reportType = !financeWorkspaceOnly && ['payments', 'managers', 'products', 'cities', 'returns', 'debts', 'leads', 'callCentre'].includes(requestedReport)
    ? requestedReport : '';
  const requestedChannel = readFinanceChannel(url);
  const retailOnly = ['managers', 'leads', 'callCentre'].includes(reportType);
  if (retailOnly && requestedChannel === 'wholesale') throw new Error('Отчёт доступен только для розницы.');
  const salesChannel = retailOnly && url.searchParams.has('salesChannel') ? 'retail' : requestedChannel;
  const prepare = (sql: string) => prepareChannelFinanceRead(db, salesChannel, sql);
  const needsReport = (...types: string[]) => !reportType || types.includes(reportType);
  const emptyRowsResult = () => Promise.resolve({ results: [] } as any);
  const productPricingFoundationEnabled = !financeWorkspaceOnly && needsReport('products')
    ? await isOrderPricingFoundationEnabled(db)
    : false;
  const productExactPricingProjection = productPricingFoundationEnabled
    ? `COALESCE(SUM(CASE WHEN o.pricing_mode = 'itemized_v1' THEN oi.quantity ELSE 0 END), 0) AS itemized_quantity,
              COALESCE(SUM(CASE WHEN o.pricing_mode = 'itemized_v1' THEN oi.line_total ELSE 0 END), 0) AS itemized_gross_sales,
              COUNT(DISTINCT CASE WHEN o.pricing_mode = 'itemized_v1' THEN oi.order_id END) AS itemized_order_count,
              COUNT(DISTINCT CASE WHEN COALESCE(o.pricing_mode, 'legacy_manual_total') <> 'itemized_v1' THEN oi.order_id END) AS legacy_order_count`
    : `0 AS itemized_gross_sales,
              0 AS itemized_order_count,
              COUNT(DISTINCT oi.order_id) AS legacy_order_count`;

  const { startDate, endDate } = parseReportDateRange(url);
  const startAt = `${startDate}T00:00:00.000Z`;
  const endAt = `${endDate}T23:59:59.999Z`;

  const [overviewRow, paymentMethods, productRows, cityRows, cityCashRows, dayRows, returnsRows,
    exchangeRows, closedDebtRows, currentDebtRow, currentDebtTopRows, inventoryRows, repeatClientRows,
    activityRows] = await runD1Bounded([
    () => !needsReport('managers', 'products', 'cities') ? emptyRowsResult() : prepare(
      `SELECT
         COUNT(*) AS order_count,
         COALESCE(SUM(total_amount), 0) AS total_sales,
         COALESCE(SUM(received_amount), 0) AS total_received,
         COALESCE(SUM(return_amount), 0) AS total_returns,
         COALESCE(SUM(debt_amount), 0) AS period_debt,
         COALESCE(AVG(NULLIF(total_amount, 0)), 0) AS avg_check
       FROM orders
       WHERE order_date BETWEEN ? AND ?
         AND order_status <> 'deleted'`
    ).bind(startDate, endDate).first<any>(),

    () => financeWorkspaceOnly ? emptyRowsResult() : !needsReport('payments') ? emptyRowsResult() : prepare(
      `SELECT p.method AS method, COUNT(*) AS count, COALESCE(SUM(p.amount), 0) AS total
       FROM payments p
       JOIN orders o ON o.id = p.order_id
       WHERE p.payment_date BETWEEN ? AND ?
         AND o.order_status <> 'deleted'
       GROUP BY p.method
       ORDER BY total DESC, count DESC, method ASC`
    ).bind(startDate, endDate).all<any>(),

    () => financeWorkspaceOnly ? emptyRowsResult() : !needsReport('products') ? emptyRowsResult() : prepare(
      `SELECT oi.product_name_snapshot AS product,
              COALESCE(SUM(oi.quantity), 0) AS quantity,
              COUNT(DISTINCT oi.order_id) AS order_count,
              ${productExactPricingProjection},
              COALESCE(SUM(o.total_amount), 0) AS order_sales
       FROM order_items oi
       JOIN orders o ON o.id = oi.order_id
       WHERE o.order_date BETWEEN ? AND ?
         AND o.order_status <> 'deleted' AND oi.quantity>0
       GROUP BY oi.product_name_snapshot
       ORDER BY quantity DESC, order_count DESC, product ASC
       LIMIT 250`
    ).bind(startDate, endDate).all<any>(),

    () => financeWorkspaceOnly ? emptyRowsResult() : !needsReport('cities') ? emptyRowsResult() : prepare(
      `SELECT COALESCE(NULLIF(o.city, ''), 'Не указан') AS city,
              COUNT(*) AS order_count,
              COUNT(DISTINCT o.customer_id) AS clients,
              COUNT(DISTINCT o.manager_id) AS managers,
              COALESCE(SUM(o.total_amount), 0) AS total_sales,
              COALESCE(SUM(o.received_amount), 0) AS total_received,
              COALESCE(SUM(o.debt_amount), 0) AS total_debt,
              COALESCE(SUM(o.return_amount), 0) AS total_returns
       FROM orders o
       WHERE o.order_date BETWEEN ? AND ?
         AND o.order_status <> 'deleted'
       GROUP BY city
       ORDER BY order_count DESC, total_sales DESC, city ASC`
    ).bind(startDate, endDate).all<any>(),

    () => financeWorkspaceOnly ? emptyRowsResult() : !needsReport('cities') ? emptyRowsResult() : prepare(
      `SELECT x.city AS city,
              COALESCE(SUM(x.total_received), 0) AS total_received,
              COALESCE(SUM(x.total_returns), 0) AS total_returns
       FROM (
         SELECT COALESCE(NULLIF(o.city, ''), 'Не указан') AS city, p.amount AS total_received, 0 AS total_returns
         FROM payments p
         JOIN orders o ON o.id = p.order_id
         WHERE p.payment_date BETWEEN ? AND ? AND o.order_status <> 'deleted'
         UNION ALL
         SELECT COALESCE(NULLIF(o.city, ''), 'Не указан') AS city, 0 AS total_received, r.amount AS total_returns
         FROM returns r
         JOIN orders o ON o.id = r.order_id
         WHERE r.return_date BETWEEN ? AND ? AND COALESCE(r.status, 'completed') <> 'cancelled' AND o.order_status <> 'deleted'
       ) x
       GROUP BY x.city
       ORDER BY total_received DESC, x.city ASC`
    ).bind(startDate, endDate, startDate, endDate).all<any>(),

    () => !needsReport() ? emptyRowsResult() : prepare(
      `SELECT o.order_date AS date,
              COUNT(*) AS order_count,
              COALESCE(SUM(o.total_amount), 0) AS total_sales,
              COALESCE(SUM(o.received_amount), 0) AS total_received,
              COALESCE(SUM(o.return_amount), 0) AS total_returns,
              COALESCE(SUM(o.debt_amount), 0) AS total_debt
       FROM orders o
       WHERE o.order_date BETWEEN ? AND ?
         AND o.order_status <> 'deleted'
       GROUP BY o.order_date
       ORDER BY o.order_date ASC`
    ).bind(startDate, endDate).all<any>(),

    () => !needsReport('payments', 'managers', 'returns') ? emptyRowsResult() : prepare(
      `SELECT r.id, r.order_id, o.external_id, o.order_date, r.return_date, r.amount, r.payment_method, r.status,
              COALESCE(r.comment, '') AS comment,
              COALESCE(m.name, '') AS manager,
              COALESCE(m.color_key, '#475569') AS manager_color,
              COALESCE(c.display_name, c.phone_normalized, '—') AS customer,
              COALESCE(o.city, '') AS city,
              CASE WHEN EXISTS (
                SELECT 1 FROM exchanges e
                WHERE e.refund_return_id = r.id
                  AND COALESCE(e.status, 'completed') <> 'cancelled'
                  AND e.financial_action = 'refund'
              ) THEN 'exchange_refund' ELSE 'order_return' END AS return_type
       FROM returns r
       JOIN orders o ON o.id = r.order_id
       LEFT JOIN managers m ON m.id = COALESCE(r.manager_id, o.manager_id)
       LEFT JOIN customers c ON c.id = o.customer_id
       WHERE r.return_date BETWEEN ? AND ?
         AND COALESCE(r.status, 'completed') <> 'cancelled'
         AND o.order_status <> 'deleted'
       ORDER BY r.return_date DESC, r.id DESC`
    ).bind(startDate, endDate).all<any>(),

    () => !needsReport() ? emptyRowsResult() : prepare(
      `SELECT e.id, e.order_id, o.external_id, o.order_date, e.exchange_date, e.old_quantity,
              e.old_return_source, e.new_source_type, e.financial_action,
              e.financial_amount, e.status, COALESCE(e.comment, '') AS comment
       FROM exchanges e
       JOIN orders o ON o.id = e.order_id
       WHERE e.exchange_date BETWEEN ? AND ?
         AND o.order_status <> 'deleted'
       ORDER BY e.exchange_date DESC, e.id DESC`
    ).bind(startDate, endDate).all<any>(),

    () => !needsReport('debts') ? emptyRowsResult() : prepare(
      `SELECT p.id, p.order_id, o.external_id, o.order_date, p.payment_date, p.method, p.amount,
              COALESCE(p.comment, '') AS comment
       FROM payments p
       JOIN orders o ON o.id = p.order_id
       WHERE p.payment_kind IN ('debt_close', 'extra')
         AND NOT EXISTS (
           SELECT 1 FROM exchanges e
           WHERE (e.payment_id = p.id OR EXISTS (
                     SELECT 1 FROM critical_operation_entities ce
                     JOIN critical_operations co ON co.request_id=ce.request_id
                     WHERE co.operation_type='exchange_set_create'
                       AND co.target_id=e.id AND ce.entity_type='payment'
                       AND ce.entity_id=p.id AND ce.entity_key LIKE 'exchange:set:payment%'
                   ))
             AND COALESCE(e.status, 'completed') <> 'cancelled'
             AND e.financial_action = 'extra_payment'
         )
         AND p.payment_date BETWEEN ? AND ?
         AND o.order_status <> 'deleted'
       ORDER BY p.payment_date DESC, p.id DESC`
    ).bind(startDate, endDate).all<any>(),

    () => !needsReport('debts') ? emptyRowsResult() : prepare(
      `SELECT COUNT(*) AS order_count, COALESCE(SUM(debt_amount), 0) AS total_debt
       FROM orders
       WHERE debt_amount > 0
         AND order_status <> 'deleted'`
    ).first<any>(),

    () => !needsReport('debts') ? emptyRowsResult() : prepare(
      `SELECT o.id, o.external_id, o.order_date, COALESCE(m.name, '') AS manager,
              COALESCE(c.display_name, c.phone_normalized, '') AS customer,
              o.debt_amount
       FROM orders o
       LEFT JOIN managers m ON m.id = o.manager_id
       LEFT JOIN customers c ON c.id = o.customer_id
       WHERE o.debt_amount > 0
         AND o.order_status <> 'deleted'
       ORDER BY o.debt_amount DESC, o.order_date ASC
       LIMIT 30`
    ).all<any>(),

    () => financeWorkspaceOnly ? emptyRowsResult() : !needsReport() ? emptyRowsResult() : prepare(
      `SELECT movement_type, inventory_source,
              COUNT(*) AS count,
              COALESCE(SUM(quantity_delta), 0) AS quantity_delta
       FROM inventory_movements
       WHERE created_at BETWEEN ? AND ?
       GROUP BY movement_type, inventory_source
       ORDER BY movement_type ASC, inventory_source ASC`
    ).bind(startAt, endAt).all<any>(),

    () => financeWorkspaceOnly ? emptyRowsResult() : !needsReport() ? emptyRowsResult() : prepare(
      `SELECT COALESCE(c.phone_normalized, '') AS client_key,
              COALESCE(c.display_name, c.phone_normalized, 'Не указан') AS client,
              COUNT(o.id) AS period_orders,
              COALESCE(SUM(o.total_amount), 0) AS period_sales,
              COALESCE(c.orders_count, 0) AS total_orders,
              COALESCE(c.first_order_at, '') AS first_order_at,
              COALESCE(c.last_order_at, '') AS last_order_at
       FROM orders o
       JOIN customers c ON c.id = o.customer_id
       WHERE o.order_date BETWEEN ? AND ?
         AND o.order_status <> 'deleted'
       GROUP BY c.id
       HAVING COALESCE(c.orders_count, 0) > 1 OR COUNT(o.id) > 1
       ORDER BY period_orders DESC, period_sales DESC, client ASC
       LIMIT 100`
    ).bind(startDate, endDate).all<any>(),

    () => financeWorkspaceOnly ? emptyRowsResult() : !needsReport() ? emptyRowsResult() : prepare(
      `SELECT event_type, COUNT(*) AS count
       FROM activity_log
       WHERE created_at BETWEEN ? AND ?
       GROUP BY event_type
       ORDER BY count DESC, event_type ASC`
    ).bind(startAt, endAt).all<any>(),
  ]);


  const [paymentByDayRows, paymentOperationRows, beforeOrderOutsidePeriodRows, managerOrderDayRows, managerPaymentDayRows, managerReturnDayRows, productDayRows, productDayCountRows, cityDayRows, cityCashDayRows, returnsDetailRows, closedDebtDetailRows, paymentEventRows] = await runD1Bounded([
    () => financeWorkspaceOnly || reportType === 'payments' ? emptyRowsResult() : !needsReport('payments') ? emptyRowsResult() : prepare(
      `SELECT p.payment_date AS date, p.method AS method, COALESCE(SUM(p.amount), 0) AS total
       FROM payments p
       JOIN orders o ON o.id = p.order_id
       WHERE p.payment_date BETWEEN ? AND ?
         AND o.order_status <> 'deleted'
       GROUP BY p.payment_date, p.method
       ORDER BY p.payment_date ASC, total DESC, p.method ASC`
    ).bind(startDate, endDate).all<any>(),

    () => !needsReport('payments', 'managers', 'cities') ? emptyRowsResult() : prepare(
      `SELECT p.id,
              p.order_id,
              o.external_id,
              o.order_date,
              COALESCE(o.created_at, '') AS order_created_at,
              p.payment_date,
              p.method,
              p.amount,
              p.payment_kind,
              COALESCE(p.comment, '') AS comment,
              COALESCE(p.created_at, '') AS created_at,
              o.manager_id,
              COALESCE(m.name, o.manager_snapshot_name, 'Не указан') AS manager,
              COALESCE(m.color_key, '#475569') AS manager_color,
              COALESCE(c.display_name, c.phone_normalized, '—') AS customer,
              COALESCE(o.city, '') AS city,
              (SELECT e.id FROM exchanges e
               WHERE (e.payment_id = p.id OR EXISTS (
                     SELECT 1 FROM critical_operation_entities ce
                     JOIN critical_operations co ON co.request_id=ce.request_id
                     WHERE co.operation_type='exchange_set_create'
                       AND co.target_id=e.id AND ce.entity_type='payment'
                       AND ce.entity_id=p.id AND ce.entity_key LIKE 'exchange:set:payment%'
                   ))
                 AND COALESCE(e.status, 'completed') <> 'cancelled'
                 AND e.financial_action = 'extra_payment'
               ORDER BY e.id DESC LIMIT 1) AS active_exchange_id,
              CASE
                WHEN EXISTS (
                  SELECT 1 FROM exchanges e
                  WHERE (e.payment_id = p.id OR EXISTS (
                     SELECT 1 FROM critical_operation_entities ce
                     JOIN critical_operations co ON co.request_id=ce.request_id
                     WHERE co.operation_type='exchange_set_create'
                       AND co.target_id=e.id AND ce.entity_type='payment'
                       AND ce.entity_id=p.id AND ce.entity_key LIKE 'exchange:set:payment%'
                   ))
                    AND COALESCE(e.status, 'completed') <> 'cancelled'
                    AND e.financial_action = 'extra_payment'
                ) THEN 'exchange_extra'
                WHEN p.payment_kind = 'debt_close' THEN 'debt_close'
                WHEN p.payment_kind = 'extra' THEN 'order_extra'
                ELSE 'order_payment'
              END AS operation_type,
              CASE
                WHEN p.payment_date < o.order_date THEN 'before_order'
                WHEN p.payment_date > o.order_date THEN 'after_order'
                ELSE 'same_day'
              END AS date_relation,
              CAST(julianday(p.payment_date) - julianday(o.order_date) AS INTEGER) AS date_offset_days
       FROM payments p
       JOIN orders o ON o.id = p.order_id
       LEFT JOIN managers m ON m.id = o.manager_id
       LEFT JOIN customers c ON c.id = o.customer_id
       WHERE p.payment_date BETWEEN ? AND ?
         AND o.order_status <> 'deleted'
       ORDER BY p.payment_date DESC, p.id DESC`
    ).bind(startDate, endDate).all<any>(),

    () => !needsReport() ? emptyRowsResult() : prepare(
      `SELECT p.id,
              p.order_id,
              o.external_id,
              o.order_date,
              COALESCE(o.created_at, '') AS order_created_at,
              p.payment_date,
              p.method,
              p.amount,
              p.payment_kind,
              COALESCE(p.comment, '') AS comment,
              COALESCE(p.created_at, '') AS created_at,
              o.manager_id,
              COALESCE(m.name, o.manager_snapshot_name, 'Не указан') AS manager,
              COALESCE(m.color_key, '#475569') AS manager_color,
              COALESCE(c.display_name, c.phone_normalized, '—') AS customer,
              COALESCE(o.city, '') AS city,
              CASE
                WHEN EXISTS (
                  SELECT 1 FROM exchanges e
                  WHERE (e.payment_id = p.id OR EXISTS (
                     SELECT 1 FROM critical_operation_entities ce
                     JOIN critical_operations co ON co.request_id=ce.request_id
                     WHERE co.operation_type='exchange_set_create'
                       AND co.target_id=e.id AND ce.entity_type='payment'
                       AND ce.entity_id=p.id AND ce.entity_key LIKE 'exchange:set:payment%'
                   ))
                    AND COALESCE(e.status, 'completed') <> 'cancelled'
                    AND e.financial_action = 'extra_payment'
                ) THEN 'exchange_extra'
                WHEN p.payment_kind = 'debt_close' THEN 'debt_close'
                WHEN p.payment_kind = 'extra' THEN 'order_extra'
                ELSE 'order_payment'
              END AS operation_type,
              CAST(julianday(p.payment_date) - julianday(o.order_date) AS INTEGER) AS date_offset_days
       FROM payments p
       JOIN orders o ON o.id = p.order_id
       LEFT JOIN managers m ON m.id = o.manager_id
       LEFT JOIN customers c ON c.id = o.customer_id
       WHERE o.order_date BETWEEN ? AND ?
         AND p.payment_date < o.order_date
         AND p.payment_date < ?
         AND o.order_status <> 'deleted'
       ORDER BY p.payment_date DESC, p.id DESC`
    ).bind(startDate, endDate, startDate).all<any>(),

    () => financeWorkspaceOnly ? emptyRowsResult() : !needsReport('managers') ? emptyRowsResult() : prepare(
      `SELECT o.order_date AS date,
              o.manager_id,
              COALESCE(m.name, o.manager_snapshot_name, 'Не указан') AS manager,
              COALESCE(m.color_key, '#475569') AS color_key,
              COUNT(o.id) AS order_count,
              COUNT(CASE WHEN o.total_amount <> 0 THEN 1 END) AS nonzero_order_count,
              COALESCE(SUM(o.total_amount), 0) AS total_sales,
              COALESCE(SUM(o.received_amount), 0) AS total_received,
              COALESCE(SUM(o.return_amount), 0) AS total_returns,
              COALESCE(SUM(o.debt_amount), 0) AS total_debt,
              COALESCE(AVG(NULLIF(o.total_amount, 0)), 0) AS avg_check
       FROM orders o
       LEFT JOIN managers m ON m.id = o.manager_id
       WHERE o.order_date BETWEEN ? AND ?
         AND o.order_status <> 'deleted'
       GROUP BY o.order_date, o.manager_id, m.name, m.color_key, o.manager_snapshot_name
       ORDER BY o.order_date ASC, total_sales DESC, manager ASC, o.manager_id ASC`
    ).bind(startDate, endDate).all<any>(),

    () => financeWorkspaceOnly ? emptyRowsResult() : !needsReport('managers') ? emptyRowsResult() : prepare(
      `SELECT p.payment_date AS date,
              o.manager_id,
              COALESCE(m.name, o.manager_snapshot_name, 'Не указан') AS manager,
              COALESCE(m.color_key, '#475569') AS color_key,
              COALESCE(SUM(CASE
                WHEN p.payment_kind NOT IN ('debt_close', 'extra')
                  AND NOT EXISTS (
                    SELECT 1 FROM exchanges e
                    WHERE (e.payment_id = p.id OR EXISTS (
                     SELECT 1 FROM critical_operation_entities ce
                     JOIN critical_operations co ON co.request_id=ce.request_id
                     WHERE co.operation_type='exchange_set_create'
                       AND co.target_id=e.id AND ce.entity_type='payment'
                       AND ce.entity_id=p.id AND ce.entity_key LIKE 'exchange:set:payment%'
                   ))
                      AND COALESCE(e.status, 'completed') <> 'cancelled'
                      AND e.financial_action = 'extra_payment'
                  )
                THEN p.amount ELSE 0 END), 0) AS primary_received,
              COALESCE(SUM(CASE WHEN p.payment_kind = 'debt_close' THEN p.amount ELSE 0 END), 0) AS debt_closed,
              COALESCE(SUM(CASE
                WHEN p.payment_kind = 'extra'
                  AND NOT EXISTS (
                    SELECT 1 FROM exchanges e
                    WHERE (e.payment_id = p.id OR EXISTS (
                     SELECT 1 FROM critical_operation_entities ce
                     JOIN critical_operations co ON co.request_id=ce.request_id
                     WHERE co.operation_type='exchange_set_create'
                       AND co.target_id=e.id AND ce.entity_type='payment'
                       AND ce.entity_id=p.id AND ce.entity_key LIKE 'exchange:set:payment%'
                   ))
                      AND COALESCE(e.status, 'completed') <> 'cancelled'
                      AND e.financial_action = 'extra_payment'
                  )
                THEN p.amount ELSE 0 END), 0) AS order_extra_received,
              COALESCE(SUM(CASE WHEN EXISTS (
                SELECT 1 FROM exchanges e
                WHERE (e.payment_id = p.id OR EXISTS (
                     SELECT 1 FROM critical_operation_entities ce
                     JOIN critical_operations co ON co.request_id=ce.request_id
                     WHERE co.operation_type='exchange_set_create'
                       AND co.target_id=e.id AND ce.entity_type='payment'
                       AND ce.entity_id=p.id AND ce.entity_key LIKE 'exchange:set:payment%'
                   ))
                  AND COALESCE(e.status, 'completed') <> 'cancelled'
                  AND e.financial_action = 'extra_payment'
              ) THEN p.amount ELSE 0 END), 0) AS extra_received
       FROM payments p
       JOIN orders o ON o.id = p.order_id
       LEFT JOIN managers m ON m.id = o.manager_id
       WHERE p.payment_date BETWEEN ? AND ?
         AND o.order_status <> 'deleted'
       GROUP BY p.payment_date, o.manager_id, m.name, m.color_key, o.manager_snapshot_name
       ORDER BY p.payment_date ASC, manager ASC, o.manager_id ASC`
    ).bind(startDate, endDate).all<any>(),

    () => financeWorkspaceOnly ? emptyRowsResult() : !needsReport('managers') ? emptyRowsResult() : prepare(
      `SELECT r.return_date AS date,
              COALESCE(r.manager_id, o.manager_id) AS manager_id,
              COALESCE(m.name, o.manager_snapshot_name, 'Не указан') AS manager,
              COALESCE(m.color_key, '#475569') AS color_key,
              COALESCE(SUM(r.amount), 0) AS total_returns
       FROM returns r
       JOIN orders o ON o.id = r.order_id
       LEFT JOIN managers m ON m.id = COALESCE(r.manager_id, o.manager_id)
       WHERE r.return_date BETWEEN ? AND ?
         AND COALESCE(r.status, 'completed') <> 'cancelled'
         AND o.order_status <> 'deleted'
       GROUP BY r.return_date, COALESCE(r.manager_id, o.manager_id), m.name, m.color_key, o.manager_snapshot_name
       ORDER BY r.return_date ASC, manager ASC, manager_id ASC`
    ).bind(startDate, endDate).all<any>(),

    () => financeWorkspaceOnly ? emptyRowsResult() : !needsReport('products') ? emptyRowsResult() : prepare(
      `SELECT o.order_date AS date,
              TRIM(oi.product_name_snapshot || ' ' || COALESCE(oi.material_snapshot, '') || ' ' || COALESCE(oi.gender_snapshot, '')) AS product,
              COALESCE(SUM(oi.quantity), 0) AS quantity,
              COUNT(DISTINCT oi.order_id) AS order_count
       FROM order_items oi
       JOIN orders o ON o.id = oi.order_id
       WHERE o.order_date BETWEEN ? AND ?
         AND o.order_status <> 'deleted' AND oi.quantity>0
       GROUP BY o.order_date, product
       ORDER BY o.order_date ASC, quantity DESC, order_count DESC, product ASC`
    ).bind(startDate, endDate).all<any>(),

    () => financeWorkspaceOnly || !needsReport('products') ? emptyRowsResult() : prepare(productDayDistinctOrdersSql).bind(startDate, endDate).all<any>(),

    () => financeWorkspaceOnly ? emptyRowsResult() : !needsReport('cities') ? emptyRowsResult() : prepare(
      `SELECT o.order_date AS date,
              COALESCE(NULLIF(o.city, ''), 'Не указан') AS city,
              COUNT(o.id) AS order_count,
              COALESCE(SUM(o.total_amount), 0) AS total_sales,
              COALESCE(SUM(o.received_amount), 0) AS total_received,
              COALESCE(SUM(o.debt_amount), 0) AS total_debt,
              COUNT(DISTINCT o.customer_id) AS clients,
              COUNT(DISTINCT o.manager_id) AS managers,
              COALESCE(AVG(NULLIF(o.total_amount, 0)), 0) AS avg_check
       FROM orders o
       WHERE o.order_date BETWEEN ? AND ?
         AND o.order_status <> 'deleted'
       GROUP BY o.order_date, city
       ORDER BY o.order_date ASC, order_count DESC, total_sales DESC, city ASC`
    ).bind(startDate, endDate).all<any>(),

    () => financeWorkspaceOnly ? emptyRowsResult() : !needsReport('cities') ? emptyRowsResult() : prepare(
      `SELECT x.date AS date, x.city AS city,
              COALESCE(SUM(x.total_received), 0) AS total_received,
              COALESCE(SUM(x.total_returns), 0) AS total_returns
       FROM (
         SELECT p.payment_date AS date, COALESCE(NULLIF(o.city, ''), 'Не указан') AS city, p.amount AS total_received, 0 AS total_returns
         FROM payments p
         JOIN orders o ON o.id = p.order_id
         WHERE p.payment_date BETWEEN ? AND ? AND o.order_status <> 'deleted'
         UNION ALL
         SELECT r.return_date AS date, COALESCE(NULLIF(o.city, ''), 'Не указан') AS city, 0 AS total_received, r.amount AS total_returns
         FROM returns r
         JOIN orders o ON o.id = r.order_id
         WHERE r.return_date BETWEEN ? AND ? AND COALESCE(r.status, 'completed') <> 'cancelled' AND o.order_status <> 'deleted'
       ) x
       GROUP BY x.date, x.city
       ORDER BY x.date ASC, x.city ASC`
    ).bind(startDate, endDate, startDate, endDate).all<any>(),

    () => financeWorkspaceOnly ? emptyRowsResult() : !needsReport('returns') ? emptyRowsResult() : prepare(
      `SELECT r.id,
              r.order_id,
              o.external_id,
              o.order_date,
              r.return_date AS date,
              r.return_date AS operation_date,
              r.amount,
              r.status,
              COALESCE(r.comment, '') AS comment,
              COALESCE(m.name, o.manager_snapshot_name, 'Не указан') AS manager,
              COALESCE(c.display_name, c.phone_normalized, '—') AS customer,
              COALESCE(GROUP_CONCAT(ri.product_name_snapshot || ' × ' || ri.quantity, ' · '), '') AS items,
              CASE WHEN EXISTS (
                SELECT 1 FROM exchanges e
                WHERE e.refund_return_id = r.id
                  AND COALESCE(e.status, 'completed') <> 'cancelled'
                  AND e.financial_action = 'refund'
              ) THEN 'exchange_refund' ELSE 'order_return' END AS return_type
       FROM returns r
       JOIN orders o ON o.id = r.order_id
       LEFT JOIN managers m ON m.id = COALESCE(r.manager_id, o.manager_id)
       LEFT JOIN customers c ON c.id = o.customer_id
       LEFT JOIN return_items ri ON ri.return_id = r.id
       WHERE r.return_date BETWEEN ? AND ?
         AND COALESCE(r.status, 'completed') <> 'cancelled'
         AND o.order_status <> 'deleted'
       GROUP BY r.id
       ORDER BY r.return_date DESC, r.id DESC`
    ).bind(startDate, endDate).all<any>(),

    () => financeWorkspaceOnly ? emptyRowsResult() : !needsReport('debts') ? emptyRowsResult() : prepare(
      `SELECT p.id,
              p.order_id,
              o.external_id,
              o.order_date,
              p.payment_date AS date,
              p.payment_date AS operation_date,
              p.method,
              p.amount,
              COALESCE(p.comment, '') AS comment,
              COALESCE(m.name, o.manager_snapshot_name, 'Не указан') AS manager,
              COALESCE(c.display_name, c.phone_normalized, '—') AS customer,
              COALESCE(o.city, '') AS city
       FROM payments p
       JOIN orders o ON o.id = p.order_id
       LEFT JOIN managers m ON m.id = o.manager_id
       LEFT JOIN customers c ON c.id = o.customer_id
       WHERE p.payment_kind IN ('debt_close', 'extra')
         AND NOT EXISTS (
           SELECT 1 FROM exchanges e
           WHERE (e.payment_id = p.id OR EXISTS (
                     SELECT 1 FROM critical_operation_entities ce
                     JOIN critical_operations co ON co.request_id=ce.request_id
                     WHERE co.operation_type='exchange_set_create'
                       AND co.target_id=e.id AND ce.entity_type='payment'
                       AND ce.entity_id=p.id AND ce.entity_key LIKE 'exchange:set:payment%'
                   ))
             AND COALESCE(e.status, 'completed') <> 'cancelled'
             AND e.financial_action = 'extra_payment'
         )
         AND p.payment_date BETWEEN ? AND ?
         AND o.order_status <> 'deleted'
       ORDER BY p.payment_date DESC, p.id DESC`
    ).bind(startDate, endDate).all<any>(),

    () => !needsReport() ? emptyRowsResult() : prepare(
      `SELECT id, order_id, external_order_id, event_date, event_at, event_type, related_type,
              amount_delta, payment_method, source_type, source_id, source_ref, reason, is_backfill, created_at
       FROM financial_events
       WHERE event_date BETWEEN ? AND ?
         AND amount_delta > 0
         AND event_type IN ('order_payment', 'debt_close', 'order_extra', 'exchange_extra')
       ORDER BY event_at DESC, id DESC`
    ).bind(startDate, endDate).all<any>(),
  ]);

  const rawPaymentOperationRows = mapSqlRows(paymentOperationRows) as any[];
  const returns = mapSqlRows(returnsRows);
  const exchanges = mapSqlRows(exchangeRows);
  const closedDebts = mapSqlRows(closedDebtRows);
  const paymentMethodMap = new Map<string, { method: string; count: number; total: number }>();
  if (financeWorkspaceOnly) {
    for (const row of rawPaymentOperationRows) {
      const method = canonicalPaymentMethodName(row.method);
      const current = paymentMethodMap.get(method) || { method, count: 0, total: 0 };
      current.count += 1;
      current.total += Number(row.amount || 0);
      paymentMethodMap.set(method, current);
    }
  } else {
    for (const row of mapSqlRows(paymentMethods) as any[]) {
      const method = canonicalPaymentMethodName(row.method);
      const current = paymentMethodMap.get(method) || { method, count: 0, total: 0 };
      current.count += Number(row.count || 0);
      current.total += Number(row.total || 0);
      paymentMethodMap.set(method, current);
    }
  }
  const paymentRows = Array.from(paymentMethodMap.values()).sort((a, b) => b.total - a.total || a.method.localeCompare(b.method, 'ru'));

  const cityMap = new Map<string, any>();
  for (const row of mapSqlRows(cityRows) as any[]) cityMap.set(cleanText(row.city) || 'Не указан', { ...row, total_received: 0, total_returns: 0 });
  for (const row of mapSqlRows(cityCashRows) as any[]) {
    const city = cleanText(row.city) || 'Не указан';
    const current = cityMap.get(city) || { city, order_count: 0, total_sales: 0, total_debt: 0 };
    current.total_received = Number(row.total_received || 0);
    current.total_returns = Number(row.total_returns || 0);
    cityMap.set(city, current);
  }
  const normalizedCityRows = Array.from(cityMap.values()).sort((a, b) => Number(b.total_received || 0) - Number(a.total_received || 0) || String(a.city).localeCompare(String(b.city), 'ru'));

  const paymentEvents = mapSqlRows(paymentEventRows) as any[];
  const paymentEventsBySourceId = new Map<number, any[]>();
  const paymentEventsByExchangeId = new Map<number, any[]>();
  const paymentEventsByFingerprint = new Map<string, any[]>();
  const financeDateOffset = (left: string, right: string) => {
    const leftDate = /^\d{4}-\d{2}-\d{2}$/.test(left) ? Date.parse(`${left}T00:00:00.000Z`) : Number.NaN;
    const rightDate = /^\d{4}-\d{2}-\d{2}$/.test(right) ? Date.parse(`${right}T00:00:00.000Z`) : Number.NaN;
    return Number.isFinite(leftDate) && Number.isFinite(rightDate) ? Math.round((leftDate - rightDate) / 86_400_000) : 0;
  };
  const financeEventFingerprint = (orderId: number, eventDate: string, eventType: string, amount: number, method: string, eventAt: string) => [
    orderId,
    eventDate,
    eventType,
    Math.trunc(amount),
    canonicalPaymentMethodName(method),
    eventAt,
  ].join('|');
  for (const event of paymentEvents) {
    const sourceId = toInt(event.source_id, 0);
    if (cleanText(event.source_type) === 'payment' && sourceId) {
      const current = paymentEventsBySourceId.get(sourceId) || [];
      current.push(event);
      paymentEventsBySourceId.set(sourceId, current);
    }
    if (cleanText(event.source_type) === 'exchange' && sourceId) {
      const current = paymentEventsByExchangeId.get(sourceId) || [];
      current.push(event);
      paymentEventsByExchangeId.set(sourceId, current);
    }
    const fingerprint = financeEventFingerprint(
      toInt(event.order_id, 0),
      cleanText(event.event_date),
      cleanText(event.event_type),
      Number(event.amount_delta || 0),
      cleanText(event.payment_method),
      cleanText(event.event_at),
    );
    const current = paymentEventsByFingerprint.get(fingerprint) || [];
    current.push(event);
    paymentEventsByFingerprint.set(fingerprint, current);
  }

  const paymentOperations = rawPaymentOperationRows.map((row: any) => {
    const operationType = cleanText(row.operation_type) || 'order_payment';
    const operationLabel = operationType === 'debt_close'
      ? 'Закрытие долга'
      : operationType === 'exchange_extra'
        ? 'Доплата по обмену'
        : operationType === 'order_extra'
          ? 'Закрытие долга (старый тип)'
          : 'Оплата заказа';
    const id = Number(row.id || 0);
    const orderId = Number(row.order_id || 0);
    const orderDate = cleanText(row.order_date);
    const orderCreatedAt = cleanText(row.order_created_at);
    const orderCreatedDate = orderCreatedAt.slice(0, 10);
    const paymentDate = cleanText(row.payment_date);
    const createdAt = cleanText(row.created_at);
    const recordedDate = createdAt.slice(0, 10);
    const amount = Number(row.amount || 0);
    const method = canonicalPaymentMethodName(row.method);
    const dateRelation = cleanText(row.date_relation) || 'same_day';

    const sourceCandidates = (paymentEventsBySourceId.get(id) || []).filter((event: any) => (
      cleanText(event.event_type) === operationType
      && Number(event.amount_delta || 0) === amount
      && canonicalPaymentMethodName(event.payment_method) === method
      && cleanText(event.event_date) === paymentDate
    ));
    const fingerprintCandidates = paymentEventsByFingerprint.get(financeEventFingerprint(
      orderId,
      paymentDate,
      operationType,
      amount,
      method,
      createdAt,
    )) || [];

    const exchangeCandidates = matchExchangePaymentLineage(
      paymentEventsByExchangeId.get(toInt(row.active_exchange_id, 0)) || [],
      { exchangeId: toInt(row.active_exchange_id, 0), orderId, paymentDate, amount, method, operationType },
    );
    let lineageEvent: any = null;
    let eventLineageStatus = 'missing';
    if (sourceCandidates.length === 1) {
      lineageEvent = sourceCandidates[0];
      eventLineageStatus = 'source_id';
    } else if (sourceCandidates.length > 1) {
      eventLineageStatus = 'ambiguous';
    } else if (exchangeCandidates.length === 1) {
      lineageEvent = exchangeCandidates[0];
      eventLineageStatus = 'exchange_id';
    } else if (exchangeCandidates.length > 1) {
      eventLineageStatus = 'ambiguous';
    } else if (fingerprintCandidates.length === 1) {
      lineageEvent = fingerprintCandidates[0];
      eventLineageStatus = 'exact_fingerprint';
    } else if (fingerprintCandidates.length > 1) {
      eventLineageStatus = 'ambiguous';
    }

    const eventReason = cleanText(lineageEvent?.reason);
    const eventIsBackfill = toInt(lineageEvent?.is_backfill, 0) === 1;
    let traceCode = operationType;
    let traceSeverity: 'normal' | 'info' | 'review' = 'normal';
    let traceTitle = operationLabel;
    let traceExplanation = 'Операция относится к выбранному периоду.';

    if (dateRelation === 'before_order') {
      traceCode = operationType === 'order_payment' ? 'primary_before_order' : `${operationType}_before_order`;
      traceSeverity = 'review';
      traceTitle = 'Оплата раньше даты заказа';
      traceExplanation = operationType === 'debt_close'
        ? 'Закрытие долга датировано раньше бизнес-даты самого заказа. Такая последовательность невозможна без ошибки в датах и требует проверки.'
        : operationType === 'exchange_extra'
          ? 'Доплата по обмену датирована раньше бизнес-даты исходного заказа. Дату операции нужно проверить.'
          : operationType === 'order_extra'
            ? 'Историческая последующая оплата датирована раньше бизнес-даты заказа. Несмотря на старый тип записи, дату нужно проверить.'
            : 'Первичная оплата датирована раньше бизнес-даты заказа. Это требует проверки.';
    } else if (operationType === 'debt_close') {
      traceCode = 'debt_close';
      traceTitle = 'Закрытие долга';
      traceExplanation = 'Отдельная оплата долга после создания заказа — нормальная денежная операция.';
    } else if (operationType === 'order_extra') {
      traceCode = 'legacy_order_extra';
      traceSeverity = 'info';
      traceTitle = 'Закрытие долга (старый тип)';
      traceExplanation = 'Старая запись использует прежний технический тип «extra». В текущей модели отдельной доплаты по обычному заказу нет: такая последующая оплата относится к закрытию долга.';
    } else if (operationType === 'exchange_extra') {
      traceCode = 'exchange_extra';
      traceTitle = 'Доплата по обмену';
      traceExplanation = 'Доплата связана с обменом и учитывается по дате операции обмена.';
    } else if (eventLineageStatus === 'ambiguous') {
      traceCode = 'lineage_ambiguous';
      traceSeverity = 'review';
      traceTitle = 'Неоднозначное происхождение оплаты';
      traceExplanation = 'Найдено несколько одинаково подходящих исторических событий. Система не выдаёт догадку за доказанный факт.';
    } else if (eventLineageStatus === 'missing') {
      traceCode = 'lineage_missing';
      traceSeverity = dateRelation === 'same_day' ? 'info' : 'review';
      traceTitle = 'Нет точной записи происхождения оплаты';
      traceExplanation = 'Текущая оплата существует, но точное неизменяемое событие её создания не найдено.';
    } else if (eventIsBackfill || eventReason === 'baseline') {
      traceCode = 'legacy_baseline';
      traceSeverity = 'info';
      traceTitle = 'Историческая базовая запись';
      traceExplanation = 'Эта запись восстановлена как достоверный снимок существовавшего состояния. Первоначальное действие пользователя по старой истории доказать нельзя.';
    } else if (dateRelation === 'after_order') {
      if (eventReason === 'order_create' && orderCreatedDate && recordedDate === paymentDate && orderCreatedDate === paymentDate) {
        traceCode = 'backdated_order_entry';
        traceSeverity = 'info';
        traceTitle = 'Заказ введён позже своей бизнес-даты';
        traceExplanation = 'Оплата записана в том же создании заказа, но сам заказ был введён в систему позже указанной бизнес-даты.';
      } else if (eventReason === 'order_create') {
        traceCode = 'primary_future_dated';
        traceSeverity = 'review';
        traceTitle = 'Первичная оплата имеет другую дату';
        traceExplanation = 'Оплата создана вместе с заказом, но её бизнес-дата позже даты заказа.';
      } else {
        traceCode = 'primary_recorded_later';
        traceSeverity = 'review';
        traceTitle = 'Первичная оплата записана позже заказа';
        traceExplanation = 'Строка остаётся первичной оплатой, хотя дата отличается от даты заказа. Нужно проверить смысл операции.';
      }
    } else {
      traceCode = 'primary_same_day';
      traceTitle = 'Дата оплаты совпадает с датой заказа';
      traceExplanation = 'Первичная оплата и заказ относятся к одному бизнес-дню.';
    }

    return {
      id,
      orderId,
      externalId: cleanText(row.external_id),
      orderDate,
      orderCreatedAt,
      paymentDate,
      method,
      amount,
      paymentKind: cleanText(row.payment_kind),
      operationType,
      operationLabel,
      comment: cleanText(row.comment),
      createdAt,
      recordedLagDays: financeDateOffset(recordedDate, paymentDate),
      orderRecordedLagDays: financeDateOffset(orderCreatedDate, orderDate),
      managerId: row.manager_id == null ? null : Number(row.manager_id),
      manager: cleanText(row.manager) || 'Не указан',
      managerColor: normalizeManagerColor(row.manager_color, toInt(row.manager_id, 1) - 1),
      customer: cleanText(row.customer) || '—',
      city: cleanText(row.city),
      dateRelation,
      dateOffsetDays: Number(row.date_offset_days || 0),
      eventLineageStatus,
      eventId: lineageEvent?.id == null ? null : Number(lineageEvent.id),
      eventAt: cleanText(lineageEvent?.event_at) || null,
      eventRecordedAt: cleanText(lineageEvent?.created_at) || null,
      eventType: cleanText(lineageEvent?.event_type) || null,
      eventReason: eventReason || null,
      eventIsBackfill,
      traceCode,
      traceSeverity,
      traceTitle,
      traceExplanation,
    };
  });
  const beforeOrderOutsidePeriod = mapSqlRows(beforeOrderOutsidePeriodRows).map((row: any) => {
    const operationType = cleanText(row.operation_type) || 'order_payment';
    const operationLabel = operationType === 'debt_close'
      ? 'Закрытие долга'
      : operationType === 'exchange_extra'
        ? 'Доплата по обмену'
        : operationType === 'order_extra'
          ? 'Закрытие долга (старый тип)'
          : 'Оплата заказа';
    const orderDate = cleanText(row.order_date);
    const orderCreatedAt = cleanText(row.order_created_at);
    const paymentDate = cleanText(row.payment_date);
    const createdAt = cleanText(row.created_at);
    return {
      id: Number(row.id || 0),
      orderId: Number(row.order_id || 0),
      externalId: cleanText(row.external_id),
      orderDate,
      orderCreatedAt,
      paymentDate,
      method: canonicalPaymentMethodName(row.method),
      amount: Number(row.amount || 0),
      paymentKind: cleanText(row.payment_kind),
      operationType,
      operationLabel,
      comment: cleanText(row.comment),
      createdAt,
      recordedLagDays: financeDateOffset(createdAt.slice(0, 10), paymentDate),
      orderRecordedLagDays: financeDateOffset(orderCreatedAt.slice(0, 10), orderDate),
      managerId: row.manager_id == null ? null : Number(row.manager_id),
      manager: cleanText(row.manager) || 'Не указан',
      managerColor: normalizeManagerColor(row.manager_color, toInt(row.manager_id, 1) - 1),
      customer: cleanText(row.customer) || '—',
      city: cleanText(row.city),
      dateRelation: 'before_order',
      dateOffsetDays: Number(row.date_offset_days || 0),
      eventLineageStatus: 'outside_selected_operation_period',
      eventId: null,
      eventAt: null,
      eventRecordedAt: null,
      eventType: null,
      eventReason: null,
      eventIsBackfill: false,
      traceCode: 'payment_before_order_outside_period',
      traceSeverity: 'review' as const,
      traceTitle: 'Оплата раньше даты заказа',
      traceExplanation: 'Заказ входит в выбранный период по дате заказа, но его оплата датирована ещё раньше и лежит за границей выбранного периода денежных операций. Дату нужно проверить.',
    };
  });
  const paymentTraceReview = [...paymentOperations.filter((row: any) => row.traceSeverity === 'review'), ...beforeOrderOutsidePeriod]
    .sort((a: any, b: any) => String(b.paymentDate).localeCompare(String(a.paymentDate)) || Number(b.id || 0) - Number(a.id || 0));
  const paymentTraceInfo = paymentOperations.filter((row: any) => row.traceSeverity === 'info');
  const crossDatePaymentOperations = paymentOperations.filter((row: any) => row.orderDate < startDate || row.orderDate > endDate);
  const orderPaymentsTotal = paymentOperations.filter((row: any) => row.operationType === 'order_payment').reduce((sum: number, row: any) => sum + row.amount, 0);
  const orderExtraPaymentsTotal = paymentOperations.filter((row: any) => row.operationType === 'order_extra').reduce((sum: number, row: any) => sum + row.amount, 0);
  const debtPaymentsTotal = paymentOperations.filter((row: any) => row.operationType === 'debt_close' || row.operationType === 'order_extra').reduce((sum: number, row: any) => sum + row.amount, 0);
  const exchangeExtraPaymentsTotal = paymentOperations.filter((row: any) => row.operationType === 'exchange_extra').reduce((sum: number, row: any) => sum + row.amount, 0);
  const totalPayments = paymentOperations.reduce((sum: number, row: any) => sum + row.amount, 0);
  const paymentKinds = [
    { operationType: 'order_payment', label: 'Оплаты заказов', count: paymentOperations.filter((row: any) => row.operationType === 'order_payment').length, total: orderPaymentsTotal },
    { operationType: 'debt_close', label: 'Закрытие долгов', count: paymentOperations.filter((row: any) => row.operationType === 'debt_close' || row.operationType === 'order_extra').length, total: debtPaymentsTotal },
    { operationType: 'exchange_extra', label: 'Доплаты по обменам', count: paymentOperations.filter((row: any) => row.operationType === 'exchange_extra').length, total: exchangeExtraPaymentsTotal },
  ];
  const paymentDateAnomalies = [...paymentOperations.filter((row: any) => row.dateRelation === 'before_order'), ...beforeOrderOutsidePeriod];
  const completedReturns = returns.filter((row: any) => cleanText(row.status) !== 'cancelled');
  // One logical return may have two actual refund methods. Retain the single
  // return amount in business totals, but reconcile each channel independently.
  const splitReturnRows = completedReturns.filter((row: any) => cleanText(row.payment_method).includes(' + '));
  const refundPartsByReturnId = new Map<number, Array<{ method: string; amount: number }>>();
  if (splitReturnRows.length) {
    const returnIds = JSON.stringify(splitReturnRows.map((row: any) => toInt(row.id, 0)));
    const splitResult = await prepare(`
      SELECT co.target_id AS return_id, fe.payment_method, -fe.amount_delta AS amount
      FROM financial_events fe
      JOIN critical_operations co ON fe.source_ref='critical-operation:' || co.request_id
      WHERE co.operation_type='return_create' AND fe.event_type='order_refund'
        AND co.target_id IN (SELECT value FROM json_each(?))
      UNION ALL
      SELECT e.refund_return_id AS return_id, fe.payment_method, -fe.amount_delta AS amount
      FROM financial_events fe
      JOIN exchanges e ON e.id=fe.source_id
      WHERE fe.source_type='exchange' AND fe.event_type='exchange_refund'
        AND fe.event_key LIKE '1901:%:exchange-set-refund%'
        AND e.refund_return_id IN (SELECT value FROM json_each(?))
      UNION ALL
      SELECT fe.source_id AS return_id,fe.payment_method,-fe.amount_delta AS amount
      FROM financial_events fe WHERE fe.source_type='return' AND fe.event_type='order_refund'
        AND fe.reason='return_v2_unified' AND fe.source_id IN (SELECT value FROM json_each(?))
    `).bind(returnIds, returnIds, returnIds).all<any>();
    for (const part of mapSqlRows(splitResult) as any[]) {
      const id = toInt(part.return_id, 0);
      const parts = refundPartsByReturnId.get(id) || [];
      parts.push({ method: canonicalPaymentMethodName(part.payment_method), amount: Number(part.amount || 0) });
      refundPartsByReturnId.set(id, parts);
    }
  }
  const regularReturnsTotal = completedReturns.filter((row: any) => cleanText(row.return_type) !== 'exchange_refund').reduce((sum: number, row: any) => sum + Number(row.amount || 0), 0);
  const exchangeRefundsTotal = completedReturns.filter((row: any) => cleanText(row.return_type) === 'exchange_refund').reduce((sum: number, row: any) => sum + Number(row.amount || 0), 0);
  const returnsTotal = regularReturnsTotal + exchangeRefundsTotal;
  const completedExchanges = exchanges.filter((row: any) => cleanText(row.status) !== 'cancelled');
  const refundExchanges = completedExchanges.filter((row: any) => cleanText(row.financial_action) === 'refund');
  const extraExchanges = completedExchanges.filter((row: any) => cleanText(row.financial_action) === 'extra_payment');
  const refundExchangeTotal = refundExchanges.reduce((sum: number, row: any) => sum + Number(row.financial_amount || 0), 0);
  const extraExchangeTotal = extraExchanges.reduce((sum: number, row: any) => sum + Number(row.financial_amount || 0), 0);

  const sales = Number((overviewRow as any)?.total_sales || 0);
  const received = totalPayments;
  const periodReturns = returnsTotal;

  const emptyReconciliation = (method: string) => ({
    method,
    orderPayments: 0,
    debtClosures: 0,
    exchangeExtras: 0,
    grossInflow: 0,
    refunds: 0,
    deliveryExpenses: 0,
    netMovement: 0,
  });
  const paymentMethodReconciliationMap = new Map<string, ReturnType<typeof emptyReconciliation>>();
  const paymentReconciliationDayMap = new Map<string, Omit<ReturnType<typeof emptyReconciliation>, 'method'> & { date: string }>();
  const touchDay = (date: string) => {
    const key = cleanText(date);
    const current = paymentReconciliationDayMap.get(key) || {
      date: key, orderPayments: 0, debtClosures: 0, exchangeExtras: 0, grossInflow: 0, refunds: 0, deliveryExpenses: 0, netMovement: 0,
    };
    paymentReconciliationDayMap.set(key, current);
    return current;
  };
  for (const operation of paymentOperations) {
    const method = canonicalPaymentMethodName(operation.method);
    const current = paymentMethodReconciliationMap.get(method) || emptyReconciliation(method);
    const day = touchDay(operation.paymentDate);
    if (operation.operationType === 'exchange_extra') {
      current.exchangeExtras += Number(operation.amount || 0);
      day.exchangeExtras += Number(operation.amount || 0);
    } else if (operation.operationType === 'debt_close' || operation.operationType === 'order_extra') {
      current.debtClosures += Number(operation.amount || 0);
      day.debtClosures += Number(operation.amount || 0);
    } else {
      current.orderPayments += Number(operation.amount || 0);
      day.orderPayments += Number(operation.amount || 0);
    }
    current.grossInflow += Number(operation.amount || 0);
    day.grossInflow += Number(operation.amount || 0);
    paymentMethodReconciliationMap.set(method, current);
  }
  for (const row of completedReturns as any[]) {
    const originalAmount = Number(row.amount || 0);
    const split = refundPartsByReturnId.get(toInt(row.id, 0)) || [];
    const provenSplit = split.length > 1
      && split.every(part => part.amount > 0 && part.method)
      && split.reduce((sum, part) => sum + part.amount, 0) === originalAmount;
    // Legacy one-method returns are unchanged; split rows use verified events.
    const parts = provenSplit ? split : [{ method: canonicalPaymentMethodName(row.payment_method), amount: originalAmount }];
    for (const part of parts) {
      const method = canonicalPaymentMethodName(part.method);
      const current = paymentMethodReconciliationMap.get(method) || emptyReconciliation(method);
      current.refunds += part.amount;
      const day = touchDay(cleanText(row.return_date));
      day.refunds += part.amount;
      paymentMethodReconciliationMap.set(method, current);
    }
  }
  const deliveryExpenseRows = needsReport('payments') ? await readDeliveryExpensesForPeriod(db,startDate,endDate,salesChannel) : [];
  let deliveryExpensesTotal=0;
  for(const row of deliveryExpenseRows){
    const method=canonicalPaymentMethodName(row.method);
    const current=paymentMethodReconciliationMap.get(method)||emptyReconciliation(method);
    const amount=Number(row.amount||0);
    current.deliveryExpenses+=amount;
    touchDay(row.date).deliveryExpenses+=amount;
    deliveryExpensesTotal+=amount;
    paymentMethodReconciliationMap.set(method,current);
  }
  const paymentMethodReconciliation = Array.from(paymentMethodReconciliationMap.values())
    .map((row) => ({ ...row, netMovement: row.grossInflow - row.refunds - row.deliveryExpenses }))
    .sort((a, b) => b.grossInflow - a.grossInflow || a.method.localeCompare(b.method, 'ru'));
  const paymentReconciliationByDay = Array.from(paymentReconciliationDayMap.values())
    .map((row) => ({ ...row, netMovement: row.grossInflow - row.refunds - row.deliveryExpenses }))
    .sort((a, b) => a.date.localeCompare(b.date));


  const paymentMethodsByDayMap = new Map<string, { date: string; total: number; methods: Record<string, number> }>();
  const paymentMethodsByDaySource = financeWorkspaceOnly || reportType === 'payments'
    ? Array.from(rawPaymentOperationRows.reduce((groups: Map<string, any>, row: any) => {
        const date = cleanText(row.payment_date);
        const rawMethod = row.method == null ? null : String(row.method);
        const key = JSON.stringify([date, rawMethod]);
        const current = groups.get(key) || { date, method: rawMethod, total: 0 };
        current.total += Number(row.amount || 0);
        groups.set(key, current);
        return groups;
      }, new Map<string, any>()).values()).sort((a: any, b: any) => {
        const dateOrder = String(a.date).localeCompare(String(b.date));
        if (dateOrder) return dateOrder;
        const totalOrder = Number(b.total || 0) - Number(a.total || 0);
        if (totalOrder) return totalOrder;
        if (a.method == null && b.method != null) return -1;
        if (a.method != null && b.method == null) return 1;
        const left = String(a.method ?? '');
        const right = String(b.method ?? '');
        return left < right ? -1 : left > right ? 1 : 0;
      })
    : mapSqlRows(paymentByDayRows) as any[];
  for (const row of paymentMethodsByDaySource) {
    const date = cleanText(row.date);
    const method = canonicalPaymentMethodName(row.method);
    const total = Number(row.total || 0);
    if (!paymentMethodsByDayMap.has(date)) paymentMethodsByDayMap.set(date, { date, total: 0, methods: {} });
    const bucket = paymentMethodsByDayMap.get(date)!;
    bucket.methods[method] = (bucket.methods[method] || 0) + total;
    bucket.total += total;
  }

  const managerIdentityKey = (managerId: number, managerName: unknown) => {
    const normalizedName = (cleanText(managerName) || 'Не указан').replace(/\s+/g, ' ').trim().toLocaleUpperCase('ru-RU');
    return managerId > 0 ? `id:${managerId}` : `legacy:${normalizedName}`;
  };
  const managerDayKey = (date: unknown, managerId: number, managerName: unknown) =>
    `${cleanText(date)}||${managerIdentityKey(managerId, managerName)}`;

  const managerPaymentMap = new Map<string, { managerId: number; manager: string; colorKey: string; primary_received: number; order_extra_received: number; debt_closed: number; extra_received: number }>();
  for (const row of mapSqlRows(managerPaymentDayRows) as any[]) {
    const managerId = toInt(row.manager_id, 0);
    const manager = cleanText(row.manager) || 'Не указан';
    const key = managerDayKey(row.date, managerId, manager);
    const current = managerPaymentMap.get(key) || {
      managerId, manager, colorKey: normalizeManagerColor(row.color_key, managerId - 1),
      primary_received: 0, order_extra_received: 0, debt_closed: 0, extra_received: 0,
    };
    current.manager = manager;
    current.colorKey = normalizeManagerColor(row.color_key, managerId - 1);
    current.primary_received += Number(row.primary_received || 0);
    current.order_extra_received += Number(row.order_extra_received || 0);
    current.debt_closed += Number(row.debt_closed || 0);
    current.extra_received += Number(row.extra_received || 0);
    managerPaymentMap.set(key, current);
  }
  const managerReturnMap = new Map<string, { managerId: number; manager: string; colorKey: string; totalReturns: number }>();
  for (const row of mapSqlRows(managerReturnDayRows) as any[]) {
    const managerId = toInt(row.manager_id, 0);
    const manager = cleanText(row.manager) || 'Не указан';
    const key = managerDayKey(row.date, managerId, manager);
    const current = managerReturnMap.get(key) || {
      managerId, manager, colorKey: normalizeManagerColor(row.color_key, managerId - 1), totalReturns: 0,
    };
    current.manager = manager;
    current.colorKey = normalizeManagerColor(row.color_key, managerId - 1);
    current.totalReturns += Number(row.total_returns || 0);
    managerReturnMap.set(key, current);
  }
  const managerOrderMap = new Map<string, any>();
  for (const row of mapSqlRows(managerOrderDayRows) as any[]) {
    const managerId = toInt(row.manager_id, 0);
    const manager = cleanText(row.manager) || 'Не указан';
    const key = managerDayKey(row.date, managerId, manager);
    const current = managerOrderMap.get(key) || {
      date: cleanText(row.date), manager_id: managerId, manager,
      color_key: normalizeManagerColor(row.color_key, managerId - 1),
      order_count: 0, nonzero_order_count: 0, total_sales: 0, total_received: 0, total_returns: 0, total_debt: 0,
    };
    current.manager = manager;
    current.color_key = normalizeManagerColor(row.color_key, managerId - 1);
    current.order_count += Number(row.order_count || 0);
    current.nonzero_order_count += Number(row.nonzero_order_count || 0);
    current.total_sales += Number(row.total_sales || 0);
    current.total_received += Number(row.total_received || 0);
    current.total_returns += Number(row.total_returns || 0);
    current.total_debt += Number(row.total_debt || 0);
    managerOrderMap.set(key, current);
  }
  const managerKeys = new Set<string>([...managerOrderMap.keys(), ...managerPaymentMap.keys(), ...managerReturnMap.keys()]);
  const managerDaysMap = new Map<string, any>();
  const managerSummaryMap = new Map<string, any>();
  for (const key of managerKeys) {
    const separator = key.indexOf('||');
    const date = separator >= 0 ? key.slice(0, separator) : key;
    const row = managerOrderMap.get(key) || {};
    const paymentInfo = managerPaymentMap.get(key) || { managerId: 0, manager: '', colorKey: '', primary_received: 0, order_extra_received: 0, debt_closed: 0, extra_received: 0 };
    const returnInfo = managerReturnMap.get(key) || { managerId: 0, manager: '', colorKey: '', totalReturns: 0 };
    const managerId = toInt(row.manager_id, 0) || toInt(paymentInfo.managerId, 0) || toInt(returnInfo.managerId, 0);
    const manager = cleanText(row.manager) || paymentInfo.manager || returnInfo.manager || 'Не указан';
    const colorKey = normalizeManagerColor(cleanText(row.color_key) || paymentInfo.colorKey || returnInfo.colorKey, managerId - 1);
    const actualReceived = Number(paymentInfo.primary_received || 0) + Number(paymentInfo.order_extra_received || 0) + Number(paymentInfo.debt_closed || 0) + Number(paymentInfo.extra_received || 0);
    const actualReturns = Number(returnInfo.totalReturns || 0);
    const nonzeroOrderCount = Number(row.nonzero_order_count || 0);
    if (!managerDaysMap.has(date)) managerDaysMap.set(date, { date, orderCount: 0, totalSales: 0, totalReceived: 0, totalReturns: 0, totalDebt: 0, managers: [] });
    const bucket = managerDaysMap.get(date);
    const managerRow = {
      managerId,
      manager,
      colorKey,
      order_count: Number(row.order_count || 0),
      total_sales: Number(row.total_sales || 0),
      total_received: actualReceived,
      primary_received: Number(paymentInfo.primary_received || 0),
      order_extra_received: Number(paymentInfo.order_extra_received || 0),
      debt_closed: Number(paymentInfo.debt_closed || 0),
      extra_received: Number(paymentInfo.extra_received || 0),
      total_returns: actualReturns,
      total_debt: Number(row.total_debt || 0),
      avg_check: nonzeroOrderCount > 0 ? Math.round(Number(row.total_sales || 0) / nonzeroOrderCount) : 0,
    };
    const summaryKey = managerIdentityKey(managerId, manager);
    const summary = managerSummaryMap.get(summaryKey) || {
      manager_id: managerId,
      manager,
      color_key: colorKey,
      order_count: 0,
      total_sales: 0,
      total_received: 0,
      total_returns: 0,
      total_debt: 0,
      nonzero_order_count: 0,
    };
    summary.manager = manager;
    summary.color_key = colorKey;
    summary.order_count += managerRow.order_count;
    summary.total_sales += managerRow.total_sales;
    summary.total_returns += managerRow.total_returns;
    summary.total_debt += managerRow.total_debt;
    summary.nonzero_order_count += nonzeroOrderCount;
    managerSummaryMap.set(summaryKey, summary);
    bucket.orderCount += managerRow.order_count;
    bucket.totalSales += managerRow.total_sales;
    bucket.totalReceived += managerRow.total_received;
    bucket.totalReturns += managerRow.total_returns;
    bucket.totalDebt += managerRow.total_debt;
    bucket.managers.push(managerRow);
  }
  for (const bucket of managerDaysMap.values()) bucket.managers.sort((a: any, b: any) => b.total_received - a.total_received || a.manager.localeCompare(b.manager, 'ru') || a.managerId - b.managerId);
  if (!financeWorkspaceOnly) for (const operation of paymentOperations) {
    const managerId = operation.managerId == null ? 0 : Number(operation.managerId);
    const manager = cleanText(operation.manager) || 'Не указан';
    const summaryKey = managerIdentityKey(managerId, manager);
    const summary = managerSummaryMap.get(summaryKey) || {
      manager_id: managerId,
      manager,
      color_key: normalizeManagerColor(operation.managerColor, managerId - 1),
      order_count: 0,
      total_sales: 0,
      total_received: 0,
      total_returns: 0,
      total_debt: 0,
      nonzero_order_count: 0,
    };
    summary.total_received += Number(operation.amount || 0);
    managerSummaryMap.set(summaryKey, summary);
  }
  const normalizedManagerRows = Array.from(managerSummaryMap.values()).map((summary: any) => ({
    manager_id: summary.manager_id,
    manager: summary.manager,
    color_key: summary.color_key,
    order_count: summary.order_count,
    total_sales: summary.total_sales,
    total_received: summary.total_received,
    total_returns: summary.total_returns,
    total_debt: summary.total_debt,
    avg_check: summary.nonzero_order_count > 0 ? summary.total_sales / summary.nonzero_order_count : 0,
  })).sort((a, b) => Number(b.total_received || 0) - Number(a.total_received || 0) || String(a.manager).localeCompare(String(b.manager), 'ru'));

  const rawProductRows = mapSqlRows(productRows) as any[];
  const normalizedProductRows = productPricingFoundationEnabled
    ? rawProductRows.map((row) => {
        const quantity = Math.max(0, Number(row.quantity || 0));
        const itemizedQuantity = Math.max(0, Number(row.itemized_quantity || 0));
        const itemizedGrossSales = Number(row.itemized_gross_sales || 0);
        return {
          ...row,
          quantity,
          order_count: Math.max(0, Number(row.order_count || 0)),
          itemized_quantity: itemizedQuantity,
          itemized_gross_sales: itemizedGrossSales,
          itemized_order_count: Math.max(0, Number(row.itemized_order_count || 0)),
          legacy_order_count: Math.max(0, Number(row.legacy_order_count || 0)),
          legacy_quantity: Math.max(0, quantity - itemizedQuantity),
          average_sold_price: itemizedQuantity > 0 ? Math.round(itemizedGrossSales / itemizedQuantity) : null,
        };
      })
    : rawProductRows;

  const productDayCounts = new Map<string, number>(mapSqlRows(productDayCountRows).map((row: any) => [cleanText(row.date), Number(row.order_count || 0)]));
  const productDaysMap = new Map<string, any>();
  for (const row of mapSqlRows(productDayRows) as any[]) {
    const date = cleanText(row.date);
    if (!productDaysMap.has(date)) productDaysMap.set(date, { date, quantity: 0, orderCount: productDayCounts.get(date) || 0, products: [] });
    const bucket = productDaysMap.get(date);
    const productRow = { product: cleanText(row.product) || '—', quantity: Number(row.quantity || 0), order_count: Number(row.order_count || 0) };
    bucket.quantity += productRow.quantity;
    bucket.products.push(productRow);
  }

  const cityOrderDayMap = new Map<string, any>();
  for (const row of mapSqlRows(cityDayRows) as any[]) cityOrderDayMap.set(`${cleanText(row.date)}||${cleanText(row.city) || 'Не указан'}`, row);
  const cityCashDayMap = new Map<string, any>();
  for (const row of mapSqlRows(cityCashDayRows) as any[]) cityCashDayMap.set(`${cleanText(row.date)}||${cleanText(row.city) || 'Не указан'}`, row);
  const cityDaysMap = new Map<string, any>();
  for (const key of new Set<string>([...cityOrderDayMap.keys(), ...cityCashDayMap.keys()])) {
    const [date, city] = key.split('||');
    const row = cityOrderDayMap.get(key) || {};
    const cash = cityCashDayMap.get(key) || {};
    if (!cityDaysMap.has(date)) cityDaysMap.set(date, { date, orderCount: 0, totalSales: 0, cities: [] });
    const bucket = cityDaysMap.get(date);
    const cityRow = {
      city,
      order_count: Number(row.order_count || 0),
      total_sales: Number(row.total_sales || 0),
      total_received: Number(cash.total_received || 0),
      total_returns: Number(cash.total_returns || 0),
      total_debt: Number(row.total_debt || 0),
      clients: Number(row.clients || 0),
      managers: Number(row.managers || 0),
      avg_check: Math.round(Number(row.avg_check || 0)),
    };
    bucket.orderCount += cityRow.order_count;
    bucket.totalSales += cityRow.total_sales;
    bucket.cities.push(cityRow);
  }
  for (const bucket of cityDaysMap.values()) bucket.cities.sort((a: any, b: any) => b.total_received - a.total_received || a.city.localeCompare(b.city, 'ru'));

  const returnDaysMap = new Map<string, any>();
  for (const row of mapSqlRows(returnsDetailRows) as any[]) {
    const date = cleanText(row.date);
    if (!returnDaysMap.has(date)) returnDaysMap.set(date, { date, count: 0, total: 0, returns: [] });
    const bucket = returnDaysMap.get(date);
    const returnRow = {
      id: Number(row.id || 0),
      external_id: cleanText(row.external_id),
      order_date: cleanText(row.order_date),
      operation_date: cleanText(row.operation_date),
      manager: cleanText(row.manager) || 'Не указан',
      customer: cleanText(row.customer) || '—',
      amount: Number(row.amount || 0),
      items: cleanText(row.items),
      comment: cleanText(row.comment),
      status: cleanText(row.status),
      returnType: cleanText(row.return_type) || 'order_return',
    };
    if (returnRow.status !== 'cancelled') {
      bucket.count += 1;
      bucket.total += returnRow.amount;
    }
    bucket.returns.push(returnRow);
  }

  const closedDebtDaysMap = new Map<string, any>();
  for (const row of mapSqlRows(closedDebtDetailRows) as any[]) {
    const date = cleanText(row.date);
    if (!closedDebtDaysMap.has(date)) closedDebtDaysMap.set(date, { date, count: 0, total: 0, rows: [] });
    const bucket = closedDebtDaysMap.get(date);
    const debtRow = {
      id: Number(row.id || 0),
      external_id: cleanText(row.external_id),
      order_date: cleanText(row.order_date),
      operation_date: cleanText(row.operation_date),
      manager: cleanText(row.manager) || 'Не указан',
      customer: cleanText(row.customer) || '—',
      city: cleanText(row.city),
      method: cleanText(row.method),
      amount: Number(row.amount || 0),
      comment: cleanText(row.comment),
    };
    bucket.count += 1;
    bucket.total += debtRow.amount;
    bucket.rows.push(debtRow);
  }

  const [leadReport, callCentreReport, planReport, teamReport] = financeWorkspaceOnly
    ? [
        { rows: [], totals: {} },
        { rows: [], totals: {} },
        { managerPlans: [], departmentPlans: [] },
        { employees: [] },
      ] as any
    : await Promise.all([
        needsReport('leads') ? listLeadRecords(db, url) : Promise.resolve({ rows: [], totals: {} }),
        needsReport('callCentre') ? listCallCentreRecords(db, url) : Promise.resolve({ rows: [], totals: {} }),
        needsReport() ? listPlans(db, url) : Promise.resolve({ managerPlans: [], departmentPlans: [] }),
        needsReport() ? listTeamEmployees(db) : Promise.resolve({ employees: [] }),
      ]);

  return {
    ok: true,
    type: 'finance',
    salesChannel,
    ...(reportType ? { reportType } : {}),
    startDate,
    endDate,
    generatedAt: new Date().toISOString(),
    overview: {
      orderCount: Number((overviewRow as any)?.order_count || 0),
      totalSales: sales,
      totalReceived: received,
      totalReturns: periodReturns,
      netCash: received - periodReturns - deliveryExpensesTotal,
      deliveryExpensesTotal,
      periodDebt: Number((overviewRow as any)?.period_debt || 0),
      avgCheck: Math.round(Number((overviewRow as any)?.avg_check || 0)),
      paymentCount: paymentOperations.length,
      orderPaymentsTotal,
      orderExtraPaymentsTotal,
      debtPaymentsTotal,
      exchangeExtraPaymentsTotal,
      grossReceived: totalPayments,
      regularReturnsTotal,
      exchangeRefundsTotal,
      totalReturned: returnsTotal,
      extraExchangeTotal,
      refundExchangeTotal,
      paymentDateAnomalyCount: paymentDateAnomalies.length,
      paymentDateAnomalyTotal: paymentDateAnomalies.reduce((sum: number, row: any) => sum + row.amount, 0),
      paymentTraceReviewCount: paymentTraceReview.length,
      paymentTraceInfoCount: paymentTraceInfo.length,
      crossDatePaymentCount: crossDatePaymentOperations.length,
      crossDatePaymentTotal: crossDatePaymentOperations.reduce((sum: number, row: any) => sum + row.amount, 0),
      currentDebt: Number((currentDebtRow as any)?.total_debt || 0),
      currentDebtOrders: Number((currentDebtRow as any)?.order_count || 0),
    },
    reports: {
      paymentMethods: paymentRows,
      paymentKinds,
      paymentOperations,
      paymentDateAnomalies,
      paymentTraceReview,
      paymentTraceInfo,
      crossDatePaymentOperations,
      traceScope: { startDate, endDate, selectedOperationPeriodOnly: true, includesOrderPeriodBeforePayments: true },
      consistency: {
        ledgerTotal: totalPayments,
        methodsTotal: paymentRows.reduce((sum, row: any) => sum + Number(row.total || 0), 0),
        kindsTotal: paymentKinds.reduce((sum, row) => sum + Number(row.total || 0), 0),
        difference: Math.max(
          Math.abs(totalPayments - paymentRows.reduce((sum, row: any) => sum + Number(row.total || 0), 0)),
          Math.abs(totalPayments - paymentKinds.reduce((sum, row) => sum + Number(row.total || 0), 0)),
        ),
        ok: totalPayments === paymentRows.reduce((sum, row: any) => sum + Number(row.total || 0), 0)
          && totalPayments === paymentKinds.reduce((sum, row) => sum + Number(row.total || 0), 0),
      },
      managers: normalizedManagerRows,
      products: normalizedProductRows,
      cities: normalizedCityRows,
      days: mapSqlRows(dayRows),
      returns,
      exchanges,
      closedDebts,
      currentDebtTop: mapSqlRows(currentDebtTopRows),
      inventoryMovements: mapSqlRows(inventoryRows),
      repeatClients: mapSqlRows(repeatClientRows),
      activityByType: mapSqlRows(activityRows),
      paymentMethodsByDay: Array.from(paymentMethodsByDayMap.values()).sort((a, b) => a.date.localeCompare(b.date)),
      paymentMethodReconciliation,
      paymentReconciliationByDay,
      managerDays: Array.from(managerDaysMap.values()),
      productDays: Array.from(productDaysMap.values()),
      cityDays: Array.from(cityDaysMap.values()),
      returnDays: Array.from(returnDaysMap.values()).sort((a, b) => cleanText(b.date).localeCompare(cleanText(a.date))),
      closedDebtDays: Array.from(closedDebtDaysMap.values()).sort((a, b) => cleanText(b.date).localeCompare(cleanText(a.date))),
      leads: leadReport.rows,
      leadsTotals: leadReport.totals,
      callCentre: callCentreReport.rows,
      callCentreTotals: callCentreReport.totals,
      managerPlans: planReport.managerPlans,
      departmentPlans: planReport.departmentPlans,
      teamEmployees: teamReport.employees,
    },
  };
}

// Read-on-demand details; business dates and city grouping intentionally match the aggregate.
export async function listCityReportOrders(db: D1Database, url: URL) {
  const { startDate, endDate } = parseReportDateRange(url);
  const city = cleanText(url.searchParams.get('city'));
  if (!city || city.length > 160) return { ok: false, message: 'Выберите город из отчёта.', status: 400 };
  const requestedLimit = Number(url.searchParams.get('limit') || 25);
  const requestedOffset = Number(url.searchParams.get('offset') || 0);
  const limit = Number.isSafeInteger(requestedLimit) ? Math.min(50, Math.max(1, requestedLimit)) : 25;
  const offset = Number.isSafeInteger(requestedOffset) ? Math.max(0, requestedOffset) : 0;
  if (offset > 100000) return { ok: false, message: 'Слишком большой номер страницы.', status: 400 };
  const result = await prepareChannelFinanceRead(db, readFinanceChannel(url),
    `SELECT o.id, o.external_id, o.order_date, o.order_status, o.shipping_status,
            o.total_amount, o.received_amount, o.debt_amount,
            CASE WHEN o.customer_name_override IS NOT NULL
              THEN COALESCE(NULLIF(o.customer_name_override, ''), NULLIF(c.phone_normalized, ''), '—')
              ELSE COALESCE(NULLIF(c.display_name, ''), NULLIF(c.phone_normalized, ''), '—')
            END AS customer,
            COALESCE(NULLIF(m.name, ''), NULLIF(o.manager_snapshot_name, ''), 'Не указан') AS manager
     FROM orders o
     LEFT JOIN customers c ON c.id = o.customer_id
     LEFT JOIN managers m ON m.id = o.manager_id
     WHERE o.order_date BETWEEN ? AND ?
       AND o.order_status <> 'deleted'
       AND COALESCE(NULLIF(o.city, ''), 'Не указан') = ?
     ORDER BY o.order_date DESC, o.id DESC
     LIMIT ? OFFSET ?`
  ).bind(startDate, endDate, city, limit + 1, offset).all<any>();
  const rows = mapSqlRows(result);
  return {
    ok: true, city, startDate, endDate, offset, limit,
    hasMore: rows.length > limit,
    orders: rows.slice(0, limit).map((row: any) => ({
      id: Number(row.id || 0), externalId: cleanText(row.external_id),
      orderDate: cleanText(row.order_date), orderStatus: cleanText(row.order_status),
      shippingStatus: cleanText(row.shipping_status), customer: cleanText(row.customer),
      manager: cleanText(row.manager), totalAmount: Number(row.total_amount || 0),
      receivedAmount: Number(row.received_amount || 0), debtAmount: Number(row.debt_amount || 0),
    })),
  };
}
