// Step 190.6A: structural module extracted from worker/index.ts.
// Business behavior is intentionally unchanged.
import { setAppSetting } from '../core/settings.ts'
import { dashboardPaceDates, calculateDashboardPace, dashboardPaceCashSql } from './dashboard-pace.ts'
import { readTableColumnSet } from '../core/sql.ts'
import { canonicalStockPositionValue, cleanText, normalizeExchangeReturnSource, normalizeReturnRestockSource, normalizeSourceType, toInt, upperText, workshopOnlyComment } from '../core/text.ts'
import { isHumanInventoryModelEnabled } from './catalog.ts'
import { isReversibleInventoryMovementReference } from './inventory-reservations.ts'
import { enrichWorkshopTaskRowsFromOrderItems, workshopStandaloneReturnOrdersCte } from './workshop.ts'

export async function listInventory(db: D1Database, url: URL) {
  const source = normalizeSourceType(url.searchParams.get('source'));
  const q = cleanText(url.searchParams.get('q'));
  // Exact barcode lookup must not search by model name or read the entire point.
  const variantParam = url.searchParams.get('variantId');
  const variantNumber = Number(variantParam);
  const exactVariant = variantParam === null ? null :
    /^\d+$/.test(variantParam) && Number.isSafeInteger(variantNumber) && variantNumber > 0 ? variantNumber : -1;
  const qTokens = q.split(/\s+/).map(token => token.trim()).filter(Boolean).slice(0, 8);
  const limit = Math.min(1000, Math.max(50, toInt(url.searchParams.get('limit'), 300)));
  // Explicit cursor opts into full inventory paging ordered by stable stock ID.
  // Historical single-page calls keep their existing alphabetic ordering.
  const cursorParam = url.searchParams.get('cursor');
  const paginated = cursorParam !== null;
  const cursor = paginated ? Math.max(0, toInt(cursorParam, 0)) : 0;
  const includeMovements = !['0', 'false', 'no'].includes(cleanText(url.searchParams.get('includeMovements')).toLowerCase());

  // Stage01 R16: inventory_stock is live physical state, so its working label follows
  // the current catalog link. Snapshot text remains searchable as historical/fallback evidence.
  const searchableSql = `LOWER(
    COALESCE(active_product.name, '') || ' ' ||
    COALESCE(active_variant.gender, '') || ' ' ||
    COALESCE(active_variant.color, '') || ' ' ||
    COALESCE(active_variant.material, '') || ' ' ||
    COALESCE(active_variant.length, '') || ' ' ||
    COALESCE(active_variant.size_label, '') || ' ' ||
    COALESCE(s.product_name_snapshot, '') || ' ' ||
    COALESCE(s.gender_snapshot, '') || ' ' ||
    COALESCE(s.color_snapshot, '') || ' ' ||
    COALESCE(s.material_snapshot, '') || ' ' ||
    COALESCE(s.length_snapshot, '') || ' ' ||
    COALESCE(s.size_snapshot, '') || ' ' ||
    COALESCE(s.last_action, '') || ' ' ||
    COALESCE(s.last_source_ref, '')
  )`;
  const searchClauses = qTokens.map(() => `(
    INSTR(${searchableSql}, ?) > 0 OR INSTR(${searchableSql}, ?) > 0 OR INSTR(${searchableSql}, ?) > 0
  )`).join(' AND ');
  const stockSql = `SELECT
      s.id, s.inventory_source, s.product_id, s.variant_id, s.product_name_snapshot, s.gender_snapshot, s.color_snapshot,
      s.material_snapshot, s.length_snapshot, s.size_snapshot, s.quantity, s.reserved_quantity,
      s.last_action, s.last_source_ref, s.updated_at, s.created_at,
      active_variant.is_active AS catalog_variant_active, active_product.is_active AS catalog_product_active,
      COALESCE(NULLIF(active_product.name, ''), s.product_name_snapshot) AS working_product_name,
      CASE WHEN active_variant.id IS NOT NULL THEN COALESCE(NULLIF(active_variant.gender, ''), s.gender_snapshot) ELSE s.gender_snapshot END AS working_gender,
      CASE WHEN active_variant.id IS NOT NULL THEN COALESCE(NULLIF(active_variant.color, ''), s.color_snapshot) ELSE s.color_snapshot END AS working_color,
      CASE WHEN active_variant.id IS NOT NULL THEN COALESCE(NULLIF(active_variant.material, ''), s.material_snapshot) ELSE s.material_snapshot END AS working_material,
      CASE WHEN active_variant.id IS NOT NULL THEN COALESCE(NULLIF(active_variant.length, ''), s.length_snapshot) ELSE s.length_snapshot END AS working_length,
      CASE WHEN active_variant.id IS NOT NULL THEN COALESCE(NULLIF(active_variant.size_label, ''), s.size_snapshot) ELSE s.size_snapshot END AS working_size
     FROM inventory_stock s
     LEFT JOIN catalog_variants active_variant ON active_variant.id = s.variant_id
     LEFT JOIN catalog_products active_product ON active_product.id = COALESCE(active_variant.product_id, s.product_id)
     WHERE s.inventory_source = ?
       AND (
         s.variant_id IS NULL
         OR (active_variant.is_active = 1 AND active_product.is_active = 1)
         OR COALESCE(s.quantity, 0) <> 0
         OR COALESCE(s.reserved_quantity, 0) <> 0
       )${searchClauses ? ` AND ${searchClauses}` : ''}${exactVariant === -1 ? ' AND 0=1' : exactVariant !== null ? ' AND s.variant_id = ?' : ''}${paginated ? ' AND s.id > ?' : ''}
     ORDER BY ${paginated ? "s.id ASC" : "working_product_name, COALESCE(working_gender, ''), COALESCE(working_color, ''), COALESCE(working_material, ''), COALESCE(working_length, ''), COALESCE(working_size, ''), s.id"}
     LIMIT ?`;

  const inventorySearchBindings = qTokens.flatMap(token => [token, token.toUpperCase(), token.toLowerCase()]);
  const rows = await db.prepare(stockSql)
    .bind(source, ...inventorySearchBindings, ...(exactVariant !== null && exactVariant > 0 ? [exactVariant] : []), ...(paginated ? [cursor] : []), paginated ? limit + 1 : limit)
    .all<Record<string, unknown>>();

  const fetchedItems = rows.results || [];
  const hasMore = paginated && fetchedItems.length > limit;
  const items = hasMore ? fetchedItems.slice(0, limit) : fetchedItems;
  const nextCursor = hasMore ? toInt(items[items.length - 1]?.id, 0) : null;
  const humanInventoryModelEnabled = await isHumanInventoryModelEnabled(db);

  const movements = includeMovements
    ? await db.prepare(
      `SELECT
        m.id, m.inventory_source, m.movement_type, m.product_id, m.variant_id, m.product_name_snapshot, m.gender_snapshot, m.color_snapshot,
        m.material_snapshot, m.length_snapshot, m.size_snapshot, m.quantity_delta, m.quantity_after,
        m.reference_type, m.reference_id, m.comment, m.created_at,
        r.reversed_at, r.reversal_movement_id,
        CASE WHEN rr.original_movement_id IS NOT NULL THEN 1 ELSE 0 END AS is_reversal
       FROM inventory_movements m
       LEFT JOIN inventory_movement_reversals r ON r.original_movement_id = m.id
       LEFT JOIN inventory_movement_reversals rr ON rr.reversal_movement_id = m.id
       WHERE m.inventory_source = ?
       ORDER BY m.id DESC
       LIMIT 120`
    ).bind(source).all<Record<string, unknown>>()
    : { results: [] as Record<string, unknown>[] };

  const total = items.reduce((sum, row) => sum + Math.max(0, toInt(row.quantity, 0)), 0);
  const reservedTotal = humanInventoryModelEnabled
    ? items.reduce((sum, row) => sum + Math.max(0, toInt(row.reserved_quantity, 0)), 0)
    : 0;
  const availableTotal = humanInventoryModelEnabled
    ? items.reduce((sum, row) => sum + (toInt(row.quantity, 0) - Math.max(0, toInt(row.reserved_quantity, 0))), 0)
    : items.reduce((sum, row) => sum + toInt(row.quantity, 0), 0);
  const zeroCount = items.filter(row => {
    const available = humanInventoryModelEnabled ? toInt(row.quantity, 0) - Math.max(0, toInt(row.reserved_quantity, 0)) : toInt(row.quantity, 0);
    return available === 0;
  }).length;

  return {
    ok: true,
    source,
    inventoryModelVersion: humanInventoryModelEnabled ? 2 : 1,
    count: items.length,
    ...(paginated ? { pageInfo: { cursor, hasMore, nextCursor } } : {}),
    total,
    reservedTotal,
    availableTotal,
    zeroCount,
    items: items.map(row => ({
      id: toInt(row.id, 0),
      inventorySource: cleanText(row.inventory_source),
      productId: toInt(row.product_id, 0),
      variantId: toInt(row.variant_id, 0),
      productName: cleanText(row.working_product_name) || cleanText(row.product_name_snapshot),
      gender: cleanText(row.working_gender) || cleanText(row.gender_snapshot),
      color: cleanText(row.working_color) || cleanText(row.color_snapshot),
      material: canonicalStockPositionValue(row.working_material ?? row.material_snapshot),
      length: canonicalStockPositionValue(row.working_length ?? row.length_snapshot),
      size: cleanText(row.working_size) || cleanText(row.size_snapshot),
      quantity: toInt(row.quantity, 0),
      reservedQuantity: humanInventoryModelEnabled ? Math.max(0, toInt(row.reserved_quantity, 0)) : 0,
      availableQuantity: humanInventoryModelEnabled
        ? toInt(row.quantity, 0) - Math.max(0, toInt(row.reserved_quantity, 0))
        : toInt(row.quantity, 0),
      lastAction: cleanText(row.last_action),
      lastSourceRef: cleanText(row.last_source_ref),
      updatedAt: cleanText(row.updated_at),
      createdAt: cleanText(row.created_at),
      catalogVariantActive: row.catalog_variant_active == null ? null : toInt(row.catalog_variant_active, 0) === 1,
      catalogProductActive: row.catalog_product_active == null ? null : toInt(row.catalog_product_active, 0) === 1,
      catalogArchived: Boolean(row.variant_id) && (toInt(row.catalog_variant_active, 0) !== 1 || toInt(row.catalog_product_active, 0) !== 1),
    })),
    movementsIncluded: includeMovements,
    movements: (movements.results || []).map(row => ({
      id: toInt(row.id, 0),
      inventorySource: cleanText(row.inventory_source),
      movementType: cleanText(row.movement_type),
      productId: toInt(row.product_id, 0),
      variantId: toInt(row.variant_id, 0),
      productName: cleanText(row.product_name_snapshot),
      gender: cleanText(row.gender_snapshot),
      color: cleanText(row.color_snapshot),
      material: cleanText(row.material_snapshot),
      length: cleanText(row.length_snapshot),
      size: cleanText(row.size_snapshot),
      quantityDelta: toInt(row.quantity_delta, 0),
      quantityAfter: toInt(row.quantity_after, 0),
      referenceType: cleanText(row.reference_type),
      referenceId: cleanText(row.reference_id),
      comment: cleanText(row.comment),
      createdAt: cleanText(row.created_at),
      reversedAt: cleanText(row.reversed_at),
      reversalMovementId: toInt(row.reversal_movement_id, 0),
      isReversal: toInt(row.is_reversal, 0) === 1,
      canReverse: !cleanText(row.reversed_at)
        && toInt(row.is_reversal, 0) !== 1
        && toInt(row.quantity_delta, 0) !== 0
        && isReversibleInventoryMovementReference(row.reference_type),
    })),
  };
}



export type InventoryAuditExpected = {
  checkType: string;
  source: string;
  movementType: string;
  referenceType: string;
  referenceId: string;
  referenceTypes?: string[];
  referenceIds?: string[];
  externalOrderId?: string;
  productName: string;
  gender?: string | null;
  color?: string | null;
  material?: string | null;
  length?: string | null;
  size?: string | null;
  variantId?: number | null;
  quantityDelta: number;
  status: 'ok' | 'missing' | 'resolved';
  note: string;
  issueKey: string;
  resolvedAt?: string;
  resolutionComment?: string;
};


export async function findInventoryMovementMatch(
  db: D1Database,
  expected: {
    source: string; movementType: string; referenceType: string; referenceId: string;
    referenceTypes?: string[]; referenceIds?: string[]; productName: string; gender?: string | null;
    color?: string | null; material?: string | null; length?: string | null; size?: string | null;
    variantId?: number | null; quantityDelta: number;
  },
) {
  const referenceTypes = expected.referenceTypes?.length ? expected.referenceTypes : [expected.referenceType];
  const referenceIds = expected.referenceIds?.length ? expected.referenceIds : [expected.referenceId];
  const typePlaceholders = referenceTypes.map(() => '?').join(', ');
  const idPlaceholders = referenceIds.map(() => '?').join(', ');
  const byVariant = expected.variantId
    ? 'AND variant_id = ?'
    : `AND product_name_snapshot = ?
       AND COALESCE(gender_snapshot, '') = COALESCE(?, '')
       AND COALESCE(color_snapshot, '') = COALESCE(?, '')
       AND COALESCE(NULLIF(UPPER(TRIM(material_snapshot)), ''), 'СТАНДАРТ') = COALESCE(NULLIF(UPPER(TRIM(?)), ''), 'СТАНДАРТ')
       AND COALESCE(NULLIF(UPPER(TRIM(length_snapshot)), ''), 'СТАНДАРТ') = COALESCE(NULLIF(UPPER(TRIM(?)), ''), 'СТАНДАРТ')
       AND COALESCE(size_snapshot, '') = COALESCE(?, '')`;
  const bindings: Array<string | number | null> = [
    expected.source,
    expected.movementType,
    ...referenceTypes,
    ...referenceIds,
    expected.quantityDelta,
  ];
  if (expected.variantId) {
    bindings.push(expected.variantId);
  } else {
    bindings.push(
      expected.productName,
      expected.gender || null,
      expected.color || null,
      expected.material || null,
      expected.length || null,
      expected.size || null,
    );
  }
  return await db.prepare(
    `SELECT id, quantity_after AS quantityAfter FROM inventory_movements
     WHERE inventory_source = ?
       AND movement_type = ?
       AND reference_type IN (${typePlaceholders})
       AND reference_id IN (${idPlaceholders})
       AND quantity_delta = ?
       ${byVariant}
     ORDER BY id DESC LIMIT 1`
  ).bind(...bindings).first<{ id: number; quantityAfter: number }>();
}


export function movementSnapshotFromRow(row: Record<string, unknown>) {
  return {
    productName: cleanText(row.product_name_snapshot),
    gender: cleanText(row.gender_snapshot) || null,
    color: cleanText(row.color_snapshot) || null,
    material: cleanText(row.material_snapshot) || null,
    length: cleanText(row.length_snapshot) || null,
    size: cleanText(row.size_snapshot) || null,
    variantId: toInt(row.variant_id, 0) || null,
  };
}


export const INVENTORY_AUDIT_RESOLUTION_PREFIX = 'inventory_audit_resolution_';


export function inventoryAuditSignature(expected: Omit<InventoryAuditExpected, 'status' | 'note' | 'issueKey' | 'resolvedAt' | 'resolutionComment'>) {
  const referenceTypes = (expected.referenceTypes?.length ? expected.referenceTypes : [expected.referenceType]).map(value => cleanText(value).toLowerCase()).sort();
  const referenceIds = (expected.referenceIds?.length ? expected.referenceIds : [expected.referenceId]).map(value => cleanText(value)).sort();
  return [
    cleanText(expected.source).toLowerCase(),
    cleanText(expected.movementType).toLowerCase(),
    referenceTypes.join(','),
    referenceIds.join(','),
    String(toInt(expected.variantId, 0)),
    upperText(expected.productName),
    upperText(expected.gender),
    upperText(expected.color),
    canonicalStockPositionValue(expected.material),
    canonicalStockPositionValue(expected.length),
    upperText(expected.size),
    String(toInt(expected.quantityDelta, 0)),
  ].join('|');
}


export function inventoryAuditIssueKeyFromSignature(signature: string) {
  let first = 0x811c9dc5;
  let second = 0x9e3779b9;
  for (let index = 0; index < signature.length; index += 1) {
    const code = signature.charCodeAt(index);
    first = Math.imul(first ^ code, 0x01000193) >>> 0;
    second = Math.imul(second ^ code, 0x85ebca6b) >>> 0;
  }
  return `${INVENTORY_AUDIT_RESOLUTION_PREFIX}${first.toString(16).padStart(8, '0')}${second.toString(16).padStart(8, '0')}`;
}


export function inventoryAuditMovementMatches(row: Record<string, unknown>, expected: InventoryAuditExpected) {
  const referenceTypes = expected.referenceTypes?.length ? expected.referenceTypes : [expected.referenceType];
  const referenceIds = expected.referenceIds?.length ? expected.referenceIds : [expected.referenceId];
  if (cleanText(row.inventory_source) !== cleanText(expected.source)) return false;
  if (cleanText(row.movement_type) !== cleanText(expected.movementType)) return false;
  if (!referenceTypes.includes(cleanText(row.reference_type))) return false;
  if (!referenceIds.includes(cleanText(row.reference_id))) return false;
  if (toInt(row.quantity_delta, 0) !== toInt(expected.quantityDelta, 0)) return false;
  if (expected.variantId) return toInt(row.variant_id, 0) === toInt(expected.variantId, 0);
  return cleanText(row.product_name_snapshot) === cleanText(expected.productName)
    && cleanText(row.gender_snapshot) === cleanText(expected.gender)
    && cleanText(row.color_snapshot) === cleanText(expected.color)
    && canonicalStockPositionValue(row.material_snapshot) === canonicalStockPositionValue(expected.material)
    && canonicalStockPositionValue(row.length_snapshot) === canonicalStockPositionValue(expected.length)
    && cleanText(row.size_snapshot) === cleanText(expected.size);
}


export async function resolveInventoryAuditMovementStatuses(db: D1Database, rows: InventoryAuditExpected[]) {
  const chunkSize = 120;
  let lookupBatches = 0;
  for (let offset = 0; offset < rows.length; offset += chunkSize) {
    const chunk = rows.slice(offset, offset + chunkSize);
    const referenceTypes = Array.from(new Set(chunk.flatMap(row => row.referenceTypes?.length ? row.referenceTypes : [row.referenceType]).map(cleanText).filter(Boolean)));
    const referenceIds = Array.from(new Set(chunk.flatMap(row => row.referenceIds?.length ? row.referenceIds : [row.referenceId]).map(cleanText).filter(Boolean)));
    const movementTypes = Array.from(new Set(chunk.map(row => cleanText(row.movementType)).filter(Boolean)));
    const sources = Array.from(new Set(chunk.map(row => cleanText(row.source)).filter(Boolean)));
    if (!referenceTypes.length || !referenceIds.length || !movementTypes.length || !sources.length) continue;

    const typePlaceholders = referenceTypes.map(() => '?').join(', ');
    const idPlaceholders = referenceIds.map(() => '?').join(', ');
    const movementPlaceholders = movementTypes.map(() => '?').join(', ');
    const sourcePlaceholders = sources.map(() => '?').join(', ');
    const candidates = await db.prepare(
      `SELECT inventory_source, movement_type, variant_id, product_name_snapshot, gender_snapshot, color_snapshot,
              material_snapshot, length_snapshot, size_snapshot, quantity_delta, reference_type, reference_id
       FROM inventory_movements
       WHERE reference_type IN (${typePlaceholders})
         AND reference_id IN (${idPlaceholders})
         AND movement_type IN (${movementPlaceholders})
         AND inventory_source IN (${sourcePlaceholders})`
    ).bind(...referenceTypes, ...referenceIds, ...movementTypes, ...sources).all<Record<string, unknown>>();
    lookupBatches += 1;
    const movementRows = candidates.results || [];
    for (const expected of chunk) {
      if (movementRows.some(row => inventoryAuditMovementMatches(row, expected))) expected.status = 'ok';
    }
  }
  return lookupBatches;
}


export async function applyInventoryAuditResolutions(db: D1Database, rows: InventoryAuditExpected[]) {
  const result = await db.prepare(
    `SELECT key, value FROM app_settings WHERE key LIKE ? ORDER BY updated_at DESC`
  ).bind(`${INVENTORY_AUDIT_RESOLUTION_PREFIX}%`).all<{ key: string; value: string }>();
  const stored = new Map((result.results || []).map(row => [cleanText(row.key), cleanText(row.value)]));
  for (const row of rows) {
    if (row.status !== 'missing') continue;
    const raw = stored.get(row.issueKey);
    if (!raw) continue;
    try {
      const parsed = JSON.parse(raw) as { signature?: string; resolvedAt?: string; comment?: string };
      if (cleanText(parsed.signature) !== inventoryAuditSignature(row)) continue;
      row.status = 'resolved';
      row.resolvedAt = cleanText(parsed.resolvedAt);
      row.resolutionComment = cleanText(parsed.comment);
    } catch {
      // Broken support metadata must never hide a real inventory warning.
    }
  }
}


export async function pushInventoryAuditExpectation(
  _db: D1Database,
  rows: InventoryAuditExpected[],
  expected: Omit<InventoryAuditExpected, 'status' | 'note' | 'issueKey' | 'resolvedAt' | 'resolutionComment'> & { note?: string },
) {
  const signature = inventoryAuditSignature(expected);
  rows.push({
    ...expected,
    status: 'missing',
    note: expected.note || '',
    issueKey: inventoryAuditIssueKeyFromSignature(signature),
  });
}


export async function getInventoryHardAudit(db: D1Database) {
  const expectedRows: InventoryAuditExpected[] = [];

  const orderItems = await db.prepare(
    `SELECT
       oi.*, o.external_id, ei.id AS exchange_item_id
     FROM order_items oi
     JOIN orders o ON o.id = oi.order_id
     LEFT JOIN exchange_items ei ON ei.role = 'new' AND ei.order_item_id = oi.id
     WHERE oi.is_workshop = 0
       AND oi.quantity > 0
       AND COALESCE(oi.stock_writeoff_status, '') IN ('written_off', 'negative', 'pending_writeoff', 'fulfilled')
       AND ei.id IS NULL
     ORDER BY oi.id DESC
     LIMIT 700`
  ).all<Record<string, unknown>>();

  for (const row of orderItems.results || []) {
    const source = normalizeSourceType(row.source_type);
    const snapshot = movementSnapshotFromRow(row);
    await pushInventoryAuditExpectation(db, expectedRows, {
      checkType: 'Заказ / редактирование заказа',
      source,
      movementType: 'sale',
      referenceType: 'order',
      referenceTypes: ['order', 'order_edit_new'],
      referenceId: cleanText(row.external_id),
      referenceIds: [cleanText(row.external_id)],
      externalOrderId: cleanText(row.external_id),
      ...snapshot,
      quantityDelta: -Math.max(1, toInt(row.quantity, 1)),
      note: 'Активная нецеховая позиция заказа должна иметь списание склада/бутика.',
    });
  }

  const returnRows = await db.prepare(
    `SELECT ri.*, r.status, r.order_id, o.external_id,
            oi.product_id, oi.variant_id AS order_variant_id,
            lifecycle.status AS lifecycle_status,
            lifecycle.applied_at AS lifecycle_applied_at,
            lifecycle.variant_id AS lifecycle_variant_id,
            lifecycle.inventory_source AS lifecycle_inventory_source
     FROM return_items ri
     JOIN returns r ON r.id = ri.return_id
     JOIN orders o ON o.id = r.order_id
     LEFT JOIN order_items oi ON oi.id = ri.order_item_id
     LEFT JOIN inventory_lifecycle_events lifecycle
       ON lifecycle.operation_type = 'return'
      AND lifecycle.operation_item_id = ri.id
      AND lifecycle.event_type = 'return_in'
     WHERE (ri.restocked = 1 OR lifecycle.applied_at IS NOT NULL)
       AND COALESCE(lifecycle.inventory_source, ri.inventory_source) IN ('warehouse', 'boutique')
     ORDER BY ri.id DESC
     LIMIT 500`
  ).all<Record<string, unknown>>();

  for (const row of returnRows.results || []) {
    const source = normalizeReturnRestockSource(row.lifecycle_inventory_source || row.inventory_source);
    if (source === 'none') continue;
    const lifecycleStatus = cleanText(row.lifecycle_status);
    const lifecycleWasApplied = Boolean(cleanText(row.lifecycle_applied_at));
    const shouldAuditMovement = !lifecycleStatus || lifecycleStatus === 'applied' || lifecycleWasApplied;
    if (!shouldAuditMovement) continue;
    const snapshot = movementSnapshotFromRow({
      ...row,
      variant_id: toInt(row.lifecycle_variant_id, 0) || toInt(row.order_variant_id, 0) || null,
    });
    const qty = Math.max(1, toInt(row.quantity, 1));
    await pushInventoryAuditExpectation(db, expectedRows, {
      checkType: 'Возврат',
      source,
      movementType: 'return',
      referenceType: 'return',
      referenceId: `return:${toInt(row.return_id, 0)}`,
      externalOrderId: cleanText(row.external_id),
      ...snapshot,
      quantityDelta: qty,
      note: 'Возврат в остатки должен создать плюсовое движение.',
    });
    if (cleanText(row.status) === 'cancelled' && (!lifecycleStatus || lifecycleWasApplied)) {
      await pushInventoryAuditExpectation(db, expectedRows, {
        checkType: 'Отмена возврата',
        source,
        movementType: 'revision',
        referenceType: 'return_cancel',
        referenceId: String(toInt(row.return_id, 0)),
        externalOrderId: cleanText(row.external_id),
        ...snapshot,
        quantityDelta: -qty,
        note: 'Отмена возврата должна убрать ранее возвращённое количество из остатков.',
      });
    }
  }

  const exchangeRows = await db.prepare(
    `SELECT e.*, o.external_id,
            old_item.product_name_snapshot AS old_product_name_snapshot,
            old_item.gender_snapshot AS old_gender_snapshot,
            old_item.color_snapshot AS old_color_snapshot,
            old_item.material_snapshot AS old_material_snapshot,
            old_item.length_snapshot AS old_length_snapshot,
            old_item.size_snapshot AS old_size_snapshot,
            old_item.variant_id AS old_variant_id,
            old_item.is_workshop AS old_is_workshop,
            new_item.product_name_snapshot AS new_product_name_snapshot,
            new_item.gender_snapshot AS new_gender_snapshot,
            new_item.color_snapshot AS new_color_snapshot,
            new_item.material_snapshot AS new_material_snapshot,
            new_item.length_snapshot AS new_length_snapshot,
            new_item.size_snapshot AS new_size_snapshot,
            new_item.variant_id AS new_variant_id,
            new_item.quantity AS new_quantity,
            new_item.source_type AS new_source_type,
            new_item.is_workshop AS new_is_workshop,
            new_item.stock_writeoff_status AS new_stock_writeoff_status,
            old_lifecycle.status AS old_lifecycle_status,
            old_lifecycle.applied_at AS old_lifecycle_applied_at,
            new_lifecycle.status AS new_lifecycle_status,
            new_lifecycle.applied_at AS new_lifecycle_applied_at
     FROM exchanges e
     JOIN orders o ON o.id = e.order_id
     LEFT JOIN order_items old_item ON old_item.id = e.old_order_item_id
     LEFT JOIN order_items new_item ON new_item.id = e.new_order_item_id
     LEFT JOIN inventory_lifecycle_events old_lifecycle
       ON old_lifecycle.operation_type = 'exchange' AND old_lifecycle.operation_id = e.id AND old_lifecycle.event_type = 'exchange_old_in'
     LEFT JOIN inventory_lifecycle_events new_lifecycle
       ON new_lifecycle.operation_type = 'exchange' AND new_lifecycle.operation_id = e.id AND new_lifecycle.event_type = 'exchange_new_out'
     ORDER BY e.id DESC
     LIMIT 500`
  ).all<Record<string, unknown>>();

  for (const row of exchangeRows.results || []) {
    const exchangeId = toInt(row.id, 0);
    const oldSource = normalizeExchangeReturnSource(row.old_return_source);
    const oldQty = Math.max(1, toInt(row.old_quantity, 1));
    const status = cleanText(row.status) || 'completed';

    const oldLifecycleStatus = cleanText(row.old_lifecycle_status);
    const oldLifecycleWasApplied = Boolean(cleanText(row.old_lifecycle_applied_at));
    const shouldAuditOldMovement = !oldLifecycleStatus || oldLifecycleStatus === 'applied' || oldLifecycleWasApplied;

    if (oldSource !== 'none' && !Boolean(toInt(row.old_is_workshop, 0)) && shouldAuditOldMovement) {
      const oldSnapshot = movementSnapshotFromRow({
        product_name_snapshot: row.old_product_name_snapshot,
        gender_snapshot: row.old_gender_snapshot,
        color_snapshot: row.old_color_snapshot,
        material_snapshot: row.old_material_snapshot,
        length_snapshot: row.old_length_snapshot,
        size_snapshot: row.old_size_snapshot,
        variant_id: row.old_variant_id,
      });
      await pushInventoryAuditExpectation(db, expectedRows, {
        checkType: 'Обмен: возврат старого товара',
        source: oldSource,
        movementType: 'return',
        referenceType: 'exchange',
        referenceId: `exchange:${exchangeId}`,
        externalOrderId: cleanText(row.external_id),
        ...oldSnapshot,
        quantityDelta: oldQty,
        note: 'Старая позиция обмена должна вернуться в выбранный источник.',
      });
      if (status === 'cancelled' && (!oldLifecycleStatus || oldLifecycleWasApplied)) {
        await pushInventoryAuditExpectation(db, expectedRows, {
          checkType: 'Отмена обмена: откат старого товара',
          source: oldSource,
          movementType: 'revision',
          referenceType: 'exchange_cancel',
          referenceId: String(exchangeId),
          externalOrderId: cleanText(row.external_id),
          ...oldSnapshot,
          quantityDelta: -oldQty,
          note: 'Отмена обмена должна убрать старый товар, который вернули в остатки.',
        });
      }
    }

    const newLifecycleStatus = cleanText(row.new_lifecycle_status);
    const newLifecycleWasApplied = Boolean(cleanText(row.new_lifecycle_applied_at));
    const shouldAuditNewMovement = !newLifecycleStatus || newLifecycleStatus === 'applied' || newLifecycleWasApplied;

    if (!Boolean(toInt(row.new_is_workshop, 0)) && toInt(row.new_order_item_id, 0) && toInt(row.new_quantity, 0) > 0 && shouldAuditNewMovement) {
      const newSource = normalizeSourceType(row.new_source_type);
      const newSnapshot = movementSnapshotFromRow({
        product_name_snapshot: row.new_product_name_snapshot,
        gender_snapshot: row.new_gender_snapshot,
        color_snapshot: row.new_color_snapshot,
        material_snapshot: row.new_material_snapshot,
        length_snapshot: row.new_length_snapshot,
        size_snapshot: row.new_size_snapshot,
        variant_id: row.new_variant_id,
      });
      const newQty = Math.max(1, toInt(row.new_quantity, 1));
      await pushInventoryAuditExpectation(db, expectedRows, {
        checkType: 'Обмен: списание нового товара',
        source: newSource,
        movementType: 'sale',
        referenceType: 'exchange_new',
        referenceTypes: ['exchange_new', 'order'],
        referenceId: String(exchangeId),
        referenceIds: [String(exchangeId), cleanText(row.external_id)],
        externalOrderId: cleanText(row.external_id),
        ...newSnapshot,
        quantityDelta: -newQty,
        note: 'Новая нецеховая позиция обмена должна списаться со склада/бутика.',
      });
      if (status === 'cancelled' && (!newLifecycleStatus || newLifecycleWasApplied)) {
        await pushInventoryAuditExpectation(db, expectedRows, {
          checkType: 'Отмена обмена: откат нового товара',
          source: newSource,
          movementType: 'revision',
          referenceType: 'exchange_cancel',
          referenceId: String(exchangeId),
          externalOrderId: cleanText(row.external_id),
          ...newSnapshot,
          quantityDelta: newQty,
          note: 'Отмена обмена должна вернуть списанную новую позицию.',
        });
      }
    }
  }

  const lookupBatches = await resolveInventoryAuditMovementStatuses(db, expectedRows);
  await applyInventoryAuditResolutions(db, expectedRows);

  const missing = expectedRows.filter(row => row.status === 'missing');
  const resolved = expectedRows.filter(row => row.status === 'resolved');
  const ok = expectedRows.filter(row => row.status === 'ok');
  const byType = expectedRows.reduce<Record<string, { total: number; missing: number; resolved: number }>>((acc, row) => {
    if (!acc[row.checkType]) acc[row.checkType] = { total: 0, missing: 0, resolved: 0 };
    acc[row.checkType].total += 1;
    if (row.status === 'missing') acc[row.checkType].missing += 1;
    if (row.status === 'resolved') acc[row.checkType].resolved += 1;
    return acc;
  }, {});

  return {
    ok: true,
    checkedAt: new Date().toISOString(),
    summary: {
      totalExpectedMovements: expectedRows.length,
      okMovements: ok.length,
      resolvedMovements: resolved.length,
      missingMovements: missing.length,
      lookupBatches,
    },
    byType: Object.entries(byType).map(([checkType, value]) => ({ checkType, ...value })),
    rows: expectedRows.slice(0, 1000),
    missing: missing.slice(0, 300),
    resolved: resolved.slice(0, 300),
  };
}


export async function setInventoryAuditResolution(
  db: D1Database,
  issueKey: string,
  resolved: boolean,
  actor: string,
  comment: string,
) {
  const normalizedKey = cleanText(issueKey);
  if (!normalizedKey.startsWith(INVENTORY_AUDIT_RESOLUTION_PREFIX)) throw new Error('Некорректный идентификатор проверки.');

  if (!resolved) {
    await db.prepare('DELETE FROM app_settings WHERE key = ?').bind(normalizedKey).run();
    return await getInventoryHardAudit(db);
  }

  const audit = await getInventoryHardAudit(db);
  const target = audit.missing.find((row: InventoryAuditExpected) => row.issueKey === normalizedKey);
  if (!target) return audit;
  const now = new Date().toISOString();
  await setAppSetting(db, normalizedKey, JSON.stringify({
    signature: inventoryAuditSignature(target),
    resolvedAt: now,
    actor: cleanText(actor),
    comment: cleanText(comment) || 'Фактический остаток проверен сотрудником.',
  }));
  return await getInventoryHardAudit(db);
}



export function dashboardItemKey(row: Record<string, unknown>) {
  return [
    row.product_name_snapshot,
    row.gender_snapshot,
    row.color_snapshot,
    row.material_snapshot,
    row.length_snapshot,
    row.size_snapshot,
  ].map(part => cleanText(part).toUpperCase()).join('|');
}


export function dashboardProductKey(row: Record<string, unknown>) {
  return cleanText(row.product_name_snapshot).toUpperCase();
}


export function daysBetweenDates(fromDate: string, toDate: string) {
  const from = Date.parse(`${fromDate}T00:00:00.000Z`);
  const to = Date.parse(`${toDate}T00:00:00.000Z`);
  if (!Number.isFinite(from) || !Number.isFinite(to)) return 0;
  return Math.max(0, Math.floor((to - from) / 86400000));
}


export async function getDashboardInsights(db: D1Database,retailOnly=false) {
  const scope=retailOnly?" AND sales_channel='retail'":'';
  const joinedScope=scope.replace('sales_channel','o.sales_channel');
  const todayParts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Almaty',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date()).map(({ type, value }) => [type, value]));
  const today = `${todayParts.year}-${todayParts.month}-${todayParts.day}`;
  const yesterdayDate = new Date(`${today}T00:00:00.000Z`);
  yesterdayDate.setUTCDate(yesterdayDate.getUTCDate() - 1);
  const yesterday = yesterdayDate.toISOString().slice(0, 10);
  const monthStart = `${today.slice(0, 7)}-01`;
  const paceDates = dashboardPaceDates(today);
  const lowStockLimit = 5;
  const workshopAgeLimit = 7;

  const [monthRow, monthClientRow, monthPlanRow, monthCashRow, retailPaceCash, previousPaceCash, currentComparableCash, currentDebtRow] = await Promise.all([
    db.prepare(
      `SELECT
         COUNT(*) AS order_count,
         COALESCE(SUM(total_amount), 0) AS total_sales,
         COALESCE(SUM(received_amount), 0) AS total_received,
         COALESCE(SUM(return_amount), 0) AS total_returns,
         COALESCE(SUM(debt_amount), 0) AS total_debt,
         COALESCE(AVG(NULLIF(total_amount, 0)), 0) AS avg_check,
         SUM(CASE WHEN shipping_status = 'sent' THEN 1 ELSE 0 END) AS sent_orders,
         SUM(CASE WHEN COALESCE(shipping_status, 'not_sent') <> 'sent' THEN 1 ELSE 0 END) AS not_sent_orders
       FROM orders
       WHERE order_date BETWEEN ? AND ?
         AND order_status <> 'deleted'${scope}`
    ).bind(monthStart, today).first<any>(),
    db.prepare(
      `SELECT
         SUM(CASE WHEN SUBSTR(first_order_at,1,10) BETWEEN ?1 AND ?2 THEN 1 ELSE 0 END) AS new_clients,
         SUM(CASE WHEN COALESCE(orders_count, 0) > 1 THEN 1 ELSE 0 END) AS repeat_clients
       FROM customers c WHERE EXISTS(SELECT 1 FROM orders o WHERE o.customer_id=c.id AND o.order_date BETWEEN ?1 AND ?2 AND o.order_status<>'deleted'${joinedScope})`
    ).bind(monthStart, today).first<any>(),
    db.prepare(
      `SELECT COALESCE(planned_amount, 0) AS plan_amount
       FROM department_plans
       WHERE period_start <= ? AND period_end >= ?
       ORDER BY
         CASE
           WHEN period_start = ? AND period_end >= ? THEN 0
           WHEN period_start <= ? AND period_end >= ? THEN 1
           ELSE 2
         END ASC,
         (julianday(period_end) - julianday(period_start)) DESC,
         updated_at DESC,
         id DESC
       LIMIT 1`
    ).bind(today, today, monthStart, today, today, today).first<any>(),
    db.prepare(
      `SELECT
         COALESCE((SELECT SUM(p.amount) FROM payments p JOIN orders o ON o.id = p.order_id WHERE p.payment_date BETWEEN ? AND ? AND o.order_status <> 'deleted'${joinedScope}), 0) AS total_received,
         COALESCE((SELECT SUM(r.amount) FROM returns r JOIN orders o ON o.id = r.order_id WHERE r.return_date BETWEEN ? AND ? AND COALESCE(r.status, 'completed') <> 'cancelled' AND o.order_status <> 'deleted'${joinedScope}), 0) AS total_returns`
    ).bind(monthStart, today, monthStart, today).first<any>(),
    db.prepare(dashboardPaceCashSql).bind(monthStart,today,monthStart,today).first<{net_cash:number}>(),
    db.prepare(dashboardPaceCashSql).bind(
      paceDates.previousStart, paceDates.previousEnd, paceDates.previousStart, paceDates.previousEnd
    ).first<{ net_cash: number }>(),
    paceDates.currentComparisonEnd === today ? Promise.resolve(null) :
      db.prepare(dashboardPaceCashSql).bind(
        monthStart, paceDates.currentComparisonEnd, monthStart, paceDates.currentComparisonEnd
      ).first<{ net_cash: number }>(),
    db.prepare(`SELECT COALESCE(SUM(debt_amount),0) AS total_debt FROM orders WHERE debt_amount>0 AND order_status<>'deleted'${scope}`).first<{total_debt:number}>(),
  ]);
  const monthNetCash = toInt(retailPaceCash?.net_cash, 0);
  const pace = calculateDashboardPace(
    paceDates, monthNetCash, toInt(monthPlanRow?.plan_amount, 0),
    currentComparableCash ? toInt(currentComparableCash.net_cash, 0) : monthNetCash,
    toInt(previousPaceCash?.net_cash, 0),
  );

  const dailyResult = await db.prepare(
    `SELECT d.business_date AS date,
            COALESCE((SELECT COUNT(*) FROM orders o WHERE o.order_date = d.business_date AND o.order_status <> 'deleted'${joinedScope}), 0) AS order_count,
            COALESCE((SELECT SUM(o.total_amount) FROM orders o WHERE o.order_date = d.business_date AND o.order_status <> 'deleted'${joinedScope}), 0) AS total_sales,
            COALESCE((SELECT SUM(p.amount) FROM payments p JOIN orders o ON o.id = p.order_id WHERE p.payment_date = d.business_date AND o.order_status <> 'deleted'${joinedScope}), 0) AS total_received,
            COALESCE((SELECT SUM(r.amount) FROM returns r JOIN orders o ON o.id = r.order_id WHERE r.return_date = d.business_date AND COALESCE(r.status, 'completed') <> 'cancelled' AND o.order_status <> 'deleted'${joinedScope}), 0) AS total_returns
     FROM (SELECT ? AS business_date UNION ALL SELECT ?) d`
  ).bind(today, yesterday).all<any>();
  const dailyRows = new Map((dailyResult.results || []).map((row: any) => [cleanText(row.date), row]));
  const mapDaily = (date: string) => {
    const row: any = dailyRows.get(date) || {};
    const totalReceived = toInt(row.total_received, 0);
    const totalReturns = toInt(row.total_returns, 0);
    return {
      date,
      orderCount: toInt(row.order_count, 0),
      totalSales: toInt(row.total_sales, 0),
      totalReceived,
      totalReturns,
      netCash: totalReceived - totalReturns,
    };
  };

  const workshopColumns = await readTableColumnSet(db, 'workshop_tasks');
  const wtColumn = (name: string) => workshopColumns.has(name.toLowerCase()) ? `wt.${name}` : 'NULL';
  const workshopResult = await db.prepare(
    `WITH ${workshopStandaloneReturnOrdersCte}
     SELECT
       wt.id,
       wt.order_id,
       ${wtColumn('order_item_id')} AS order_item_id,
       wt.external_order_id,
       ${wtColumn('product_id')} AS product_id,
       wt.product_name_snapshot,
       ${wtColumn('gender_snapshot')} AS gender_snapshot,
       ${wtColumn('color_snapshot')} AS color_snapshot,
       ${wtColumn('material_snapshot')} AS material_snapshot,
       ${wtColumn('length_snapshot')} AS length_snapshot,
       ${wtColumn('size_snapshot')} AS size_snapshot,
       wt.quantity,
       wt.comment,
       wt.urgent,
       wt.due_date,
       wt.status,
       wt.created_at,
       wt.updated_at,
       o.order_date,
       CASE WHEN m.id IS NOT NULL THEN m.name
            WHEN NULLIF(TRIM(COALESCE(o.manager_snapshot_name, '')), '') IS NOT NULL THEN o.manager_snapshot_name || ' · исторический менеджер'
            ELSE 'Менеджер требует уточнения'
       END AS manager_name,
       c.phone_normalized AS customer_phone,
       c.display_name AS customer_name,
       o.city,
       o.delivery_type
     FROM workshop_tasks wt
     JOIN orders o ON o.id = wt.order_id
     LEFT JOIN managers m ON m.id = o.manager_id
     LEFT JOIN customers c ON c.id = o.customer_id
     LEFT JOIN hidden_return_workshop_tasks returned ON returned.workshop_task_id = wt.id
     WHERE wt.status = 'active'
       AND o.order_status NOT IN ('deleted', 'archived')${joinedScope}
       AND returned.workshop_task_id IS NULL
     ORDER BY wt.urgent DESC, o.order_date ASC, wt.id ASC
     LIMIT 1000`
  ).all<Record<string, unknown>>();

  const allWorkshop = await enrichWorkshopTaskRowsFromOrderItems(db, workshopResult.results || [], workshopColumns);
  const allWorkshopWarningRows = allWorkshop.map(row => {
    const orderDate = cleanText(row.order_date) || cleanText(row.created_at).slice(0, 10);
    const waitingDays = daysBetweenDates(orderDate, today);
    const dueDate = cleanText(row.due_date);
    const overdueDays = dueDate ? daysBetweenDates(dueDate, today) : 0;
    const dueInDays = dueDate && dueDate >= today ? daysBetweenDates(today, dueDate) : null;
    const urgent = Boolean(toInt(row.urgent, 0));
    const attentionTier = overdueDays > 0
      ? 0
      : dueDate && dueInDays !== null && dueInDays <= 2
        ? 1
        : urgent
          ? 2
          : dueDate
            ? 3
            : 4;
    const score = (5 - attentionTier) * 10000 + overdueDays * 100 + waitingDays * 10 + (urgent ? 50 : 0);
    const reason = overdueDays > 0
      ? `Просрочено на ${overdueDays} дн. · ждёт ${waitingDays} дн.`
      : dueDate === today
        ? `Дедлайн сегодня · ждёт ${waitingDays} дн.`
        : dueInDays !== null
          ? `Дедлайн через ${dueInDays} дн. · ждёт ${waitingDays} дн.`
          : urgent
            ? `Срочно · ждёт ${waitingDays} дн.`
            : `Ждёт ${waitingDays} дн.`;
    return {
      id: toInt(row.id, 0),
      orderId: toInt(row.order_id, 0),
      orderItemId: toInt(row.resolved_order_item_id, 0) || toInt(row.order_item_id, 0) || null,
      externalOrderId: cleanText(row.external_order_id),
      productId: toInt(row.product_id, 0),
      variantId: toInt(row.variant_id, 0),
      productName: cleanText(row.product_name_snapshot),
      gender: cleanText(row.resolved_gender),
      color: cleanText(row.resolved_color),
      material: cleanText(row.resolved_material),
      length: cleanText(row.resolved_length),
      size: cleanText(row.resolved_size),
      audienceType: cleanText(row.resolved_audience_type) || 'ВЗРОСЛЫЙ',
      quantity: toInt(row.quantity, 1),
      comment: workshopOnlyComment(row.comment),
      urgent,
      dueDate,
      status: cleanText(row.status),
      orderDate,
      waitingDays,
      overdueDays,
      managerName: cleanText(row.manager_name),
      customerPhone: cleanText(row.customer_phone),
      customerName: cleanText(row.customer_name),
      city: cleanText(row.city),
      deliveryType: cleanText(row.delivery_type),
      priorityScore: score,
      reason,
    };
  });
  const sortedWorkshopWarnings = allWorkshopWarningRows
    .filter(row => row.waitingDays >= workshopAgeLimit || row.overdueDays > 0 || row.urgent || Boolean(row.dueDate))
    .sort((a, b) => {
      const tier = (row: typeof a) => row.overdueDays > 0
        ? 0
        : row.dueDate && row.dueDate >= today && daysBetweenDates(today, row.dueDate) <= 2
          ? 1
          : row.urgent
            ? 2
            : row.dueDate
              ? 3
              : 4;
      const byTier = tier(a) - tier(b);
      if (byTier) return byTier;
      if (a.overdueDays !== b.overdueDays) return b.overdueDays - a.overdueDays;
      if (a.dueDate && b.dueDate && a.dueDate !== b.dueDate) return a.dueDate.localeCompare(b.dueDate);
      if (a.waitingDays !== b.waitingDays) return b.waitingDays - a.waitingDays;
      const byOrder = a.externalOrderId.localeCompare(b.externalOrderId, 'ru');
      if (byOrder) return byOrder;
      return a.productName.localeCompare(b.productName, 'ru');
    });

  // The UI groups Workshop attention by order. Limit the number of orders, not
  // the number of task rows, so one large order cannot crowd out unrelated ORD
  // cards and a selected order never arrives with only part of its visible lines.
  const selectedWorkshopOrderKeys = new Set<string>();
  for (const row of sortedWorkshopWarnings) {
    const orderKey = row.orderId > 0 ? `id:${row.orderId}` : `ref:${row.externalOrderId || row.id}`;
    if (selectedWorkshopOrderKeys.has(orderKey)) continue;
    if (selectedWorkshopOrderKeys.size >= 80) break;
    selectedWorkshopOrderKeys.add(orderKey);
  }
  const workshopWarnings = allWorkshopWarningRows.filter(row => {
    const orderKey = row.orderId > 0 ? `id:${row.orderId}` : `ref:${row.externalOrderId || row.id}`;
    return selectedWorkshopOrderKeys.has(orderKey);
  });



  return {
    ok: true,
    generatedAt: new Date().toISOString(),
    thresholds: {
      lowStockLimit,
      workshopAgeLimit,
    },
    summary: {
      monthPlan: toInt(monthPlanRow?.plan_amount, 0),
      monthPlanCompletion: toInt(monthPlanRow?.plan_amount, 0) ? Math.max(0, monthNetCash) / Math.max(1, toInt(monthPlanRow?.plan_amount, 0)) : 0,
      monthOrderCount: toInt(monthRow?.order_count, 0),
      monthTotalSales: toInt(monthRow?.total_sales, 0),
      monthTotalReceived: toInt(monthCashRow?.total_received, 0),
      monthTotalReturns: toInt(monthCashRow?.total_returns, 0),
      monthCurrentDebt: toInt(currentDebtRow?.total_debt, 0),
      monthAvgCheck: Math.round(Number(monthRow?.avg_check || 0)),
      monthSentOrders: toInt(monthRow?.sent_orders, 0),
      monthNotSentOrders: toInt(monthRow?.not_sent_orders, 0),
      monthNewClients: toInt(monthClientRow?.new_clients, 0),
      monthRepeatClients: toInt(monthClientRow?.repeat_clients, 0),
      criticalStockCount: 0,
      negativeStockCount: 0,
      zeroStockCount: 0,
      popularLowStockCount: 0,
      workshopWarningCount: workshopWarnings.length,
      workshopActiveTotal: allWorkshop.length,
      warehouseWarnings: 0,
      boutiqueWarnings: 0,
    },
    pace,
    daily: {
      today: mapDaily(today),
      yesterday: mapDaily(yesterday),
    },
    lowStock: [],
    workshopWarnings,
  };
}
