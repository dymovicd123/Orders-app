import { pendingReceivingVariantFilter } from './pending-receiving-variant.ts'
// Step 190.6A: structural module extracted from worker/index.ts.
// Business behavior is intentionally unchanged.
import { readFinanceChannel } from './finance-channel.ts'
import { mapSqlRows } from '../core/sql.ts'
import { cleanText, normalizeDate, toInt, upperText } from '../core/text.ts'
import type { ActivityEventInput } from '../core/types.ts'
import { prepareCriticalMappedInsert, type CriticalOperationHandle } from './critical.ts'

export function activityLogStatement(db: D1Database, input: ActivityEventInput,
  guard?: { handle: CriticalOperationHandle; entityType: string; entityKey: string }) {
  const timestamp = input.createdAt || new Date().toISOString();
  return prepareCriticalMappedInsert(db,
      `INSERT INTO activity_log (
        event_type, entity_type, entity_id, order_id, external_order_id,
        title, details, amount, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    , [
      cleanText(input.eventType) || 'unknown',
      cleanText(input.entityType) || 'system',
      input.entityId ?? null,
      input.orderId ?? null,
      input.externalOrderId ? cleanText(input.externalOrderId) : null,
      cleanText(input.title) || 'Действие',
      input.details ? cleanText(input.details) : null,
      Math.max(0, toInt(input.amount, 0)),
      timestamp,
    ], guard?.handle, guard?.entityType || 'activity_log', guard?.entityKey || 'unguarded');
}

export async function writeActivityLog(db: D1Database, input: ActivityEventInput) {
  try {
    await activityLogStatement(db,input).run();
  } catch (error) {
    console.warn('Activity log write skipped:', error);
  }
}


export async function listActivityLog(db: D1Database, url: URL) {
  // Step 189D: this is a lightweight order-linked diagnostic journal, not the
  // source of truth for money, stock, returns or exchanges. Domain histories
  // remain authoritative and no actor-audit workflow is introduced here.
  const limit = Math.min(200, Math.max(20, toInt(url.searchParams.get('limit'), 80)));
  const orderId = toInt(url.searchParams.get('orderId'), 0);
  const eventType = cleanText(url.searchParams.get('eventType'));
  const query = upperText(url.searchParams.get('q'));
  const where: string[] = ['al.order_id IS NOT NULL'];
  if(url.searchParams.get('salesChannel')==='retail')where.push("o.sales_channel='retail'");
  if(url.searchParams.get('salesChannel')==='wholesale')where.push("o.sales_channel='wholesale'");
  const bindings: unknown[] = [];

  if (orderId) {
    where.push('al.order_id = ?');
    bindings.push(orderId);
  }

  if (eventType && eventType !== 'all') {
    where.push('al.event_type = ?');
    bindings.push(eventType);
  }

  if (query) {
    where.push(`(
      INSTR(UPPER(COALESCE(al.external_order_id, o.external_id, '')), ?) > 0
      OR INSTR(UPPER(COALESCE(m.name, o.manager_snapshot_name, '')), ?) > 0
      OR INSTR(UPPER(COALESCE(al.title, '')), ?) > 0
      OR INSTR(UPPER(COALESCE(al.details, '')), ?) > 0
    )`);
    bindings.push(query, query, query, query);
  }

  const whereSql = `WHERE ${where.join(' AND ')}`;
  const result = await db.prepare(
    `SELECT al.id, al.event_type, al.entity_type, al.entity_id, al.order_id,
            COALESCE(al.external_order_id, o.external_id, '') AS external_order_id,
            al.title, al.details, al.amount, al.created_at,
            COALESCE(m.name, o.manager_snapshot_name, '') AS manager_name,
            COALESCE(m.color_key, '#475569') AS manager_color
     FROM activity_log al
     LEFT JOIN orders o ON o.id = al.order_id
     LEFT JOIN managers m ON m.id = o.manager_id
     ${whereSql}
     ORDER BY al.created_at DESC, al.id DESC
     LIMIT ?`
  ).bind(...bindings, limit).all<any>();

  return {
    ok: true,
    count: result.results?.length || 0,
    activities: (result.results || []).map((row: any) => ({
      id: Number(row.id),
      eventType: cleanText(row.event_type),
      entityType: cleanText(row.entity_type),
      entityId: row.entity_id == null ? null : Number(row.entity_id),
      orderId: row.order_id == null ? null : Number(row.order_id),
      externalOrderId: cleanText(row.external_order_id),
      managerName: cleanText(row.manager_name) || null,
      managerColor: cleanText(row.manager_color) || null,
      title: cleanText(row.title),
      details: cleanText(row.details),
      amount: toInt(row.amount, 0),
      createdAt: cleanText(row.created_at),
    })),
  };
}



export function parseReportDateRange(url: URL) {
  const todayIso = normalizeDate('');
  const monthStart = `${todayIso.slice(0, 7)}-01`;
  const startDate = normalizeDate(url.searchParams.get('startDate') || monthStart);
  const endDate = normalizeDate(url.searchParams.get('endDate') || todayIso);
  if (startDate > endDate) {
    throw new Error('Начало периода не может быть позже конца периода.');
  }
  return { startDate, endDate };
}



export async function listReturnHistory(db: D1Database, url: URL) {
  const limit = Math.min(100, Math.max(20, toInt(url.searchParams.get('limit'), 50)));
  const offset = Math.max(0, toInt(url.searchParams.get('offset'), 0));
  const query = upperText(url.searchParams.get('q'));
  const dateFrom = cleanText(url.searchParams.get('dateFrom'));
  const dateTo = cleanText(url.searchParams.get('dateTo'));
  const status = cleanText(url.searchParams.get('status')).toLowerCase();
  const where: string[] = [`NOT EXISTS (
    SELECT 1 FROM return_v2_unified_postings reconciliation
    JOIN return_v2_legacy_baselines baseline ON baseline.posting_id=reconciliation.id
    WHERE reconciliation.return_id=r.id AND reconciliation.order_id=r.order_id
      AND reconciliation.cash_refund=0 AND r.amount=0
      AND CASE WHEN json_valid(reconciliation.intent_fingerprint)
        THEN json_extract(reconciliation.intent_fingerprint,'$.historicalBaselineOnly') ELSE 0 END=1
      AND NOT EXISTS(SELECT 1 FROM return_v2_unified_lines ul WHERE ul.posting_id=reconciliation.id)
      AND NOT EXISTS(SELECT 1 FROM return_items ri WHERE ri.return_id=r.id)
  )`];
  const bindings: unknown[] = [];
  // Work #733: a LIVE receipt inbox is never filtered by the History search.
  // The oldest unreceived physical item must remain discoverable even if it
  // happened months ago and is not in the default newest 50 history rows.
  if(url.searchParams.get('salesChannel')==='retail')where.push("o.sales_channel='retail'");
  if(url.searchParams.get('salesChannel')==='wholesale')where.push("o.sales_channel='wholesale'");
  const pendingOnly = url.searchParams.get('pendingOnly') === '1';
  const pendingBarcode=pendingReceivingVariantFilter('return',url);
  if(pendingBarcode){where.push(pendingBarcode.sql);bindings.push(...pendingBarcode.bindings);}
  if (pendingOnly) where.push(`COALESCE(r.status,'completed') <> 'cancelled'
    AND EXISTS (SELECT 1 FROM return_items pending_ri WHERE pending_ri.return_id = r.id
      AND pending_ri.physical_tracking = 1 AND pending_ri.physical_received_at IS NULL)
    AND NOT EXISTS (SELECT 1 FROM exchanges parent_e WHERE parent_e.refund_return_id = r.id)`);
  if (dateFrom) { where.push('r.return_date >= ?'); bindings.push(normalizeDate(dateFrom)); }
  if (dateTo) { where.push('r.return_date <= ?'); bindings.push(normalizeDate(dateTo)); }
  if (status === 'completed') where.push("COALESCE(r.status, 'completed') <> 'cancelled'");
  if (status === 'cancelled') where.push("COALESCE(r.status, 'completed') = 'cancelled'");
  if (query) {
    where.push(`(
      INSTR(UPPER(COALESCE(o.external_id, '')), ?) > 0 OR INSTR(UPPER(COALESCE(c.display_name, '')), ?) > 0
      OR INSTR(UPPER(COALESCE(c.phone_normalized, '')), ?) > 0 OR INSTR(UPPER(COALESCE(o.city, '')), ?) > 0
      OR INSTR(UPPER(COALESCE(m.name, '')), ?) > 0 OR INSTR(UPPER(COALESCE(r.comment, '')), ?) > 0
      OR INSTR(UPPER(COALESCE(r.cancellation_comment, '')), ?) > 0
      OR EXISTS (SELECT 1 FROM return_items ri_search WHERE ri_search.return_id = r.id AND INSTR(UPPER(
        COALESCE(ri_search.product_name_snapshot, '') || ' ' || COALESCE(ri_search.gender_snapshot, '') || ' ' ||
        COALESCE(ri_search.color_snapshot, '') || ' ' || COALESCE(ri_search.material_snapshot, '') || ' ' ||
        COALESCE(ri_search.length_snapshot, '') || ' ' || COALESCE(ri_search.size_snapshot, '')
      ), ?) > 0)
    )`);
    bindings.push(query, query, query, query, query, query, query, query);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const summary = await db.prepare(
    `SELECT COUNT(*) AS total_count,
            SUM(CASE WHEN COALESCE(r.status, 'completed') <> 'cancelled' THEN 1 ELSE 0 END) AS active_count,
            SUM(CASE WHEN COALESCE(r.status, 'completed') = 'cancelled' THEN 1 ELSE 0 END) AS cancelled_count,
            COALESCE(SUM(CASE WHEN COALESCE(r.status, 'completed') <> 'cancelled' THEN r.amount ELSE 0 END), 0) AS active_amount,
            COALESCE(SUM(CASE WHEN COALESCE(r.status, 'completed') <> 'cancelled' THEN COALESCE(pending_physical.pending_physical_quantity, 0) ELSE 0 END), 0) AS pending_physical_quantity
     FROM returns r
     JOIN orders o ON o.id = r.order_id
     LEFT JOIN managers m ON m.id = COALESCE(r.manager_id, o.manager_id)
     LEFT JOIN customers c ON c.id = o.customer_id
     LEFT JOIN (
       SELECT return_id, SUM(quantity) AS pending_physical_quantity
       FROM return_items
       WHERE physical_tracking = 1 AND physical_received_at IS NULL
       GROUP BY return_id
     ) pending_physical ON pending_physical.return_id = r.id
     ${whereSql}`
  ).bind(...bindings).first<Record<string, unknown>>();

  const result = await db.prepare(
    `WITH selected_returns AS (
       SELECT r.id FROM returns r
       JOIN orders o ON o.id = r.order_id
       LEFT JOIN managers m ON m.id = COALESCE(r.manager_id, o.manager_id)
       LEFT JOIN customers c ON c.id = o.customer_id
       ${whereSql}
       ORDER BY ${pendingBarcode ? 'r.id ASC' : `r.return_date ${pendingOnly ? 'ASC' : 'DESC'}, r.id ${pendingOnly ? 'ASC' : 'DESC'}`} LIMIT ? OFFSET ?
     )
     SELECT r.id, r.order_id, o.external_id, o.order_date, o.sales_channel, r.return_date, r.amount, r.payment_method, r.status,
            COALESCE(r.comment, '') AS comment, r.cancelled_at, COALESCE(r.cancellation_comment, '') AS cancellation_comment,
            COALESCE(r.manager_id, o.manager_id) AS manager_id, COALESCE(m.name, o.manager_snapshot_name, 'Не указан') AS manager,
            COALESCE(m.color_key, '#475569') AS manager_color, COALESCE(c.display_name, c.phone_normalized, '—') AS customer,
            COALESCE(o.city, '') AS city, linked_exchange.id AS exchange_id,
            ri.id AS return_item_id, ri.order_item_id AS return_item_order_item_id,
            COALESCE(NULLIF(ri.product_name_snapshot,''),NULLIF(active_product.name,''),oi.product_name_snapshot)
              AS return_item_product_name, ri.quantity AS return_item_quantity,
            COALESCE(NULLIF(ri.gender_snapshot,''),NULLIF(active_variant.gender,''),oi.gender_snapshot)
              AS return_item_gender,
            COALESCE(NULLIF(ri.color_snapshot,''),
              CASE WHEN active_variant.id IS NOT NULL THEN COALESCE(NULLIF(active_variant.color,''),'БЕЗ ЦВЕТА') END,
              oi.color_snapshot) AS return_item_color,
            COALESCE(NULLIF(ri.material_snapshot,''),NULLIF(active_variant.material,''),oi.material_snapshot)
              AS return_item_material,
            COALESCE(NULLIF(ri.length_snapshot,''),NULLIF(active_variant.length,''),oi.length_snapshot)
              AS return_item_length,
            COALESCE(NULLIF(ri.size_snapshot,''),
              CASE WHEN active_variant.id IS NOT NULL THEN COALESCE(NULLIF(active_variant.size_label,''),'БЕЗ РАЗМЕРА') END,
              oi.size_snapshot) AS return_item_size,
            ri.inventory_source AS return_item_inventory_source,
            ri.restocked AS return_item_restocked,
            ri.physical_tracking AS return_item_physical_tracking,
            ri.physical_received_at AS return_item_physical_received_at,
            COALESCE((SELECT oi.is_workshop FROM order_items oi WHERE oi.id = ri.order_item_id), 0) AS return_item_is_workshop,
            COALESCE((SELECT oi.source_type FROM order_items oi WHERE oi.id = ri.order_item_id), 'warehouse') AS return_item_source_type,
            COALESCE((SELECT oi.variant_id FROM order_items oi WHERE oi.id = ri.order_item_id), 0) AS return_item_current_variant_id,
            lifecycle.id AS return_item_lifecycle_id,
            lifecycle.variant_id AS return_item_lifecycle_variant_id,
            lifecycle.status AS return_item_lifecycle_status,
            lifecycle.pending_reason AS return_item_pending_reason
     FROM selected_returns selected
     JOIN returns r ON r.id = selected.id JOIN orders o ON o.id = r.order_id
     LEFT JOIN managers m ON m.id = COALESCE(r.manager_id, o.manager_id)
     LEFT JOIN customers c ON c.id = o.customer_id
     LEFT JOIN exchanges linked_exchange ON linked_exchange.id = (SELECT e.id FROM exchanges e WHERE e.refund_return_id = r.id ORDER BY e.id DESC LIMIT 1)
     LEFT JOIN return_items ri ON ri.return_id = r.id
     LEFT JOIN order_items oi ON oi.id=ri.order_item_id AND oi.order_id=r.order_id
     LEFT JOIN catalog_products active_product ON active_product.id=oi.product_id AND active_product.is_active=1
     LEFT JOIN catalog_variants active_variant ON active_variant.id=oi.variant_id
       AND active_variant.product_id=active_product.id AND active_variant.is_active=1
     LEFT JOIN inventory_lifecycle_events lifecycle ON lifecycle.id = (
       SELECT e.id FROM inventory_lifecycle_events e WHERE e.operation_type = 'return' AND e.operation_id = r.id AND e.operation_item_id = ri.id ORDER BY e.id DESC LIMIT 1
     )
     ORDER BY r.return_date DESC, r.id DESC, ri.id ASC`
  ).bind(...bindings, limit, pendingBarcode ? 0 : offset).all<any>();

  const rowsById = new Map<number, any>();
  for (const row of mapSqlRows(result)) {
    const returnId = Number(row.id || 0);
    if (!rowsById.has(returnId)) {
      const exchangeId = row.exchange_id == null ? null : Number(row.exchange_id || 0) || null;
      rowsById.set(returnId, {
        id: returnId, orderId: Number(row.order_id || 0), salesChannel: row.sales_channel === 'wholesale' ? 'wholesale' : 'retail', externalId: cleanText(row.external_id), orderDate: cleanText(row.order_date),
        returnDate: cleanText(row.return_date), amount: Number(row.amount || 0), paymentMethod: cleanText(row.payment_method) || null,
        status: cleanText(row.status) || 'completed', comment: cleanText(row.comment), cancelledAt: cleanText(row.cancelled_at) || null,
        cancellationComment: cleanText(row.cancellation_comment), managerId: row.manager_id == null ? null : Number(row.manager_id),
        manager: cleanText(row.manager) || 'Не указан', managerColor: normalizeManagerColor(row.manager_color, toInt(row.manager_id, 1) - 1),
        customer: cleanText(row.customer) || '—', city: cleanText(row.city), operationType: exchangeId ? 'exchange_refund' : 'order_return', exchangeId, items: [],
      });
    }
    if (row.return_item_id != null) rowsById.get(returnId).items.push({
      id: Number(row.return_item_id || 0), orderItemId: row.return_item_order_item_id == null ? null : Number(row.return_item_order_item_id || 0) || null,
      productName: cleanText(row.return_item_product_name) || '—', quantity: Math.max(0, Number(row.return_item_quantity || 0)),
      gender: cleanText(row.return_item_gender) || null, color: cleanText(row.return_item_color) || null, material: cleanText(row.return_item_material) || null,
      length: cleanText(row.return_item_length) || null, size: cleanText(row.return_item_size) || null,
      inventorySource: cleanText(row.return_item_inventory_source) || null, restocked: Boolean(toInt(row.return_item_restocked, 0)),
      physicalTracking: Boolean(toInt(row.return_item_physical_tracking, 0)),
      physicalReceivedAt: cleanText(row.return_item_physical_received_at) || null,
      isWorkshop: Boolean(toInt(row.return_item_is_workshop, 0)),
      sourceType: cleanText(row.return_item_source_type) || 'warehouse',
      currentVariantId: toInt(row.return_item_current_variant_id, 0) || null,
      lifecycleId: toInt(row.return_item_lifecycle_id, 0) || null,
      lifecycleVariantId: toInt(row.return_item_lifecycle_variant_id, 0) || null,
      lifecycleStatus: cleanText(row.return_item_lifecycle_status) || null, pendingReason: cleanText(row.return_item_pending_reason) || null,
    });
  }
  const shownIds=Array.from(rowsById.keys());
  if(shownIds.length){
    const slots=shownIds.map(()=>'?').join(',');
    const contractRows=await db.prepare(`SELECT up.return_id,ul.id AS line_id,ul.order_item_id,
      COALESCE(ao.semantic_action,ul.action) AS contract_action,
      ul.contracted_quantity,oi.product_name_snapshot,oi.gender_snapshot,
      oi.color_snapshot,oi.material_snapshot,oi.length_snapshot,oi.size_snapshot,
      oi.source_type,oi.is_workshop,oi.variant_id
      FROM return_v2_unified_postings up
      JOIN return_v2_unified_lines ul ON ul.posting_id=up.id
      JOIN order_items oi ON oi.id=ul.order_item_id AND oi.order_id=up.order_id
      LEFT JOIN return_v2_unified_action_overrides ao
        ON ao.posting_id=up.id AND ao.order_item_id=ul.order_item_id
      WHERE up.return_id IN (${slots}) AND ul.action<>'physical_return_pending'
      ORDER BY up.return_id,ul.id`).bind(...shownIds).all<Record<string,unknown>>();
    for(const line of mapSqlRows(contractRows)){
      const record=rowsById.get(Number(line.return_id));
      if(!record)continue;
      const itemId=Number(line.order_item_id);
      if(record.items.some((item:any)=>item.orderItemId===itemId))continue;
      record.items.push({
        id:-Number(line.line_id),orderItemId:itemId,
        productName:cleanText(line.product_name_snapshot)||'Товар',
        quantity:Math.max(0,Number(line.contracted_quantity)||0),
        gender:cleanText(line.gender_snapshot)||null,color:cleanText(line.color_snapshot)||null,
        material:cleanText(line.material_snapshot)||null,length:cleanText(line.length_snapshot)||null,
        size:cleanText(line.size_snapshot)||null,
        inventorySource:null,restocked:false,physicalTracking:false,physicalReceivedAt:null,
        isWorkshop:toInt(line.is_workshop,0)===1,
        sourceType:cleanText(line.source_type)||'warehouse',
        currentVariantId:toInt(line.variant_id,0)||null,
        lifecycleId:null,lifecycleVariantId:null,lifecycleStatus:null,pendingReason:null,
        contractOnly:true,contractAction:cleanText(line.contract_action)
      });
    }
  }
  const rows = Array.from(rowsById.values());
  const totalCount = Math.max(0, toInt(summary?.total_count, 0));
  return {
    ok: true, count: totalCount, offset, limit, hasMore: (pendingBarcode ? 0 : offset) + rows.length < totalCount,
    summary: { activeCount: Math.max(0, toInt(summary?.active_count, 0)), cancelledCount: Math.max(0, toInt(summary?.cancelled_count, 0)), activeAmount: Number(summary?.active_amount || 0), pendingPhysicalQuantity: Math.max(0, toInt(summary?.pending_physical_quantity, 0)) },
    returns: rows,
  };
}



export const MANAGER_COLOR_PALETTE = [
  '#2563EB', '#7C3AED', '#DB2777', '#EA580C', '#CA8A04', '#16A34A',
  '#0D9488', '#0891B2', '#0284C7', '#4F46E5', '#9333EA', '#C026D3',
  '#E11D48', '#B45309', '#15803D', '#0F766E', '#0369A1', '#4338CA',
  '#A21CAF', '#BE123C', '#6D28D9', '#1D4ED8', '#047857', '#9A3412',
] as const;


export function normalizeManagerColor(value: unknown, fallbackIndex = 0) {
  const color = cleanText(value).toUpperCase();
  if (/^#[0-9A-F]{6}$/.test(color)) return color;
  return MANAGER_COLOR_PALETTE[Math.abs(fallbackIndex) % MANAGER_COLOR_PALETTE.length];
}


export async function resolveActiveManagerId(db: D1Database, managerId: unknown, managerName: unknown) {
  const id = toInt(managerId, 0);
  if (id > 0) {
    const row = await db.prepare('SELECT id FROM managers WHERE id = ? AND is_active = 1').bind(id).first<{ id: number }>();
    if (!row?.id) throw new Error('Выбранный сотрудник не найден или уже уволен.');
    return Number(row.id);
  }

  const name = upperText(managerName);
  if (!name) throw new Error('Выберите менеджера.');

  const matches = await db.prepare(
    'SELECT id FROM managers WHERE name = ? AND is_active = 1 ORDER BY id'
  ).bind(name).all<{ id: number }>();
  const ids = (matches.results || []).map((row) => Number(row.id || 0)).filter(Boolean);
  if (ids.length === 1) return ids[0];
  if (ids.length > 1) {
    throw new Error(`Есть несколько активных сотрудников с именем ${name}. Выберите сотрудника из цветного списка.`);
  }
  throw new Error('Выберите действующего менеджера из списка.');
}


export async function listOrdersFinanceSummary(db: D1Database, url: URL) {
  const { startDate, endDate } = parseReportDateRange(url);
  const channel=readFinanceChannel(url);
  const scope=channel==='all'?'':` AND sales_channel='${channel}'`;
  const joinedScope=scope.replace('sales_channel','o.sales_channel');
  const [ordersRow, paymentsRow, returnsRow, currentDebtRow] = await Promise.all([
    db.prepare(
      `SELECT COUNT(*) AS order_count,
              COALESCE(SUM(total_amount), 0) AS total_sales,
              COALESCE(AVG(NULLIF(total_amount, 0)), 0) AS avg_check
       FROM orders
       WHERE order_date BETWEEN ? AND ?
         AND order_status <> 'deleted'${scope}`
    ).bind(startDate, endDate).first<any>(),
    db.prepare(
      `SELECT COALESCE(SUM(p.amount), 0) AS gross_received
       FROM payments p
       JOIN orders o ON o.id = p.order_id
       WHERE p.payment_date BETWEEN ? AND ?
         AND o.order_status <> 'deleted'${joinedScope}`
    ).bind(startDate, endDate).first<any>(),
    db.prepare(
      `SELECT COALESCE(SUM(r.amount), 0) AS total_returned
       FROM returns r
       JOIN orders o ON o.id = r.order_id
       WHERE r.return_date BETWEEN ? AND ?
         AND COALESCE(r.status, 'completed') <> 'cancelled'
         AND o.order_status <> 'deleted'${joinedScope}`
    ).bind(startDate, endDate).first<any>(),
    db.prepare(
      `SELECT COUNT(*) AS current_debt_orders,
              COALESCE(SUM(debt_amount), 0) AS current_debt
       FROM orders
       WHERE debt_amount > 0
         AND order_status <> 'deleted'${scope}`
    ).first<any>(),
  ]);

  return {
    ok: true,
    startDate,
    endDate,
    generatedAt: new Date().toISOString(),
    overview: {
      orderCount: Number(ordersRow?.order_count || 0),
      totalSales: Number(ordersRow?.total_sales || 0),
      avgCheck: Math.round(Number(ordersRow?.avg_check || 0)),
      grossReceived: Number(paymentsRow?.gross_received || 0),
      totalReturned: Number(returnsRow?.total_returned || 0),
      currentDebt: Number(currentDebtRow?.current_debt || 0),
      currentDebtOrders: Number(currentDebtRow?.current_debt_orders || 0),
    },
  };
}
