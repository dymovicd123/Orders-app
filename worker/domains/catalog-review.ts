import { explicitNoGender, requireCustomCharacteristics } from '../core/custom-characteristics.ts'
// Step 190.6A: structural module extracted from worker/index.ts.
// Business behavior is intentionally unchanged.
import type { CatalogReferenceOptions, CatalogResolutionContext, CatalogResolutionResponse } from '../../shared/api-contracts.ts'
import { canonicalStockPositionValue, cleanText, normalizeAudienceCategory, normalizeOrderStatus, normalizeShippingStatus, normalizeSourceType, toInt, upperText } from '../core/text.ts'
import type { ReferenceKind } from '../core/types.ts'
import { assertCatalogGenderAllowedForScope, assertCatalogProductAliasTargetAvailable, catalogGenderForProductScope, catalogReferenceDbValueExists, createCatalogCombinationV3, createCatalogProduct, ensureCatalogExecutionV3, findCatalogCombinationV3, findCatalogExecutionV3, findCatalogProductByIdentity, getCatalogProductGenderScope, makeVariantExternalId, normalizeCatalogCombinationColor, normalizeCatalogCombinationGender, normalizeCatalogCombinationSize, normalizeCatalogProductGenderScope, rememberCatalogProductAlias, rememberCatalogValueAlias, resolveCatalogValueAlias } from './catalog.ts'
import { normalizeOrderItems } from './order-core.ts'
import { releaseOrderReservationV2, reserveOrderItemV2, resolveCatalogProductAndVariantV2, resolveWorkshopCatalogProductOnly } from './order-reservations.ts'
import { upsertReferenceValue } from './references.ts'
import { writeActivityLog } from './activity.ts'

export function orderItemWasPhysicallyIssued(row: Record<string, unknown>) {
  const status = cleanText(row.stock_writeoff_status);
  return status === 'fulfilled' || status === 'written_off' || status === 'negative' || status === 'retired_physically_issued';
}


export function normalizedCatalogReviewKey(row: Record<string, unknown>) {
  const category = normalizeAudienceCategory(row.audience_type, row.size_snapshot);
  return [
    upperText(row.product_name_snapshot),
    cleanText(category).toLowerCase(),
    upperText(row.gender_snapshot),
    upperText(row.color_snapshot),
    canonicalStockPositionValue(row.material_snapshot) || '',
    canonicalStockPositionValue(row.length_snapshot) || '',
    upperText(row.size_snapshot),
  ].join('¦');
}

// A human-confirmed mapping is reusable only when the raw row already identifies one exact
// physical SKU. Incomplete rows (blank gender/color/size, Workshop product-only tasks) remain
// intentionally scoped to the one row so a confirmation cannot leak across genuinely different items.
export function catalogReviewInputCanLearnExact(row: Record<string, unknown>) {
  if (toInt(row.is_workshop, 0)) return false;
  const gender = normalizeCatalogCombinationGender(row.gender_snapshot);
  return Boolean(
    cleanText(row.product_name_snapshot)
    && (gender === 'ЖЕН' || gender === 'МУЖ')
    && cleanText(row.color_snapshot)
    && cleanText(row.material_snapshot)
    && cleanText(row.length_snapshot)
    && cleanText(row.size_snapshot)
  );
}



export const CATALOG_REVIEW_RECENT_DAYS = 30;


export function catalogReviewBasePredicate(oi = 'oi', o = 'o') {
  return `${oi}.quantity > 0
    AND (${oi}.product_id IS NULL OR ${oi}.variant_id IS NULL OR COALESCE(${oi}.stock_writeoff_status, '') IN ('catalog_unresolved', 'catalog_retired'))
    AND COALESCE(${oi}.stock_writeoff_status, '') NOT IN ('catalog_excluded', 'catalog_excluded_history', 'workshop_no_catalog', 'legacy_unknown_gender')
    AND COALESCE(${o}.order_status, 'active') NOT IN ('deleted', 'archived')
    AND COALESCE(${o}.archived_at, '') = ''
    AND COALESCE((
      SELECT SUM(ri.quantity)
      FROM return_items ri
      JOIN returns r ON r.id = ri.return_id
      WHERE ri.order_item_id = ${oi}.id
        AND COALESCE(r.status, 'completed') <> 'cancelled'
    ), 0) < ${oi}.quantity`;
}


// A confirmed SKU may already be recorded on an unsent order while its stock reservation
// was never committed (legacy interrupted order creation/edit). This is NOT a missing SKU.
// Only offer exact order-scoped recovery of a still-pending, never-reserved line.
// Never resurrect fulfilled/released reservations or create new stock on a returned item.
export function catalogReviewPendingKnownReservationPredicate(oi = 'oi', o = 'o') {
  return `${oi}.quantity > 0
    AND COALESCE(${oi}.is_workshop, 0) = 0
    AND ${oi}.product_id IS NOT NULL AND ${oi}.variant_id IS NOT NULL
    AND COALESCE(${oi}.stock_writeoff_status, '') = 'pending_reservation'
    AND COALESCE(${o}.shipping_status, 'not_sent') <> 'sent'
    AND COALESCE(${o}.order_status, 'active') = 'active'
    AND COALESCE(${o}.archived_at, '') = ''
    AND NOT EXISTS (SELECT 1 FROM inventory_reservations pending_reservation
      WHERE pending_reservation.order_item_id = ${oi}.id)
    AND NOT EXISTS (
      SELECT 1 FROM return_items ri JOIN returns ret ON ret.id = ri.return_id
      WHERE ri.order_item_id = ${oi}.id
        AND COALESCE(ret.status, 'completed') <> 'cancelled'
    )`;
}

export function catalogReviewRecentEntryPredicate(oi = 'oi', o = 'o') {
  return `datetime(COALESCE(NULLIF(${oi}.created_at, ''), NULLIF(${o}.created_at, ''), ${o}.order_date || 'T00:00:00Z')) >= datetime('now', '-${CATALOG_REVIEW_RECENT_DAYS} days')`;
}


export function catalogReviewOperationalPredicate(oi = 'oi', o = 'o') {
  const recent = catalogReviewRecentEntryPredicate(oi, o);
  // An active, unshipped order with an unresolved catalogue identity remains
  // actionable even after the normal recent-order window has expired.
  // Only existing unresolved reservation rows can bypass that date window:
  // no archival resurrection, fabricated SKU or stock write is permitted.
  const historicalUnresolved = `(
    COALESCE(${oi}.is_workshop, 0) = 0
    AND COALESCE(${o}.order_status, 'active') = 'active'
    AND COALESCE(${o}.archived_at, '') = ''
    AND COALESCE(${o}.shipping_status, 'not_sent') <> 'sent'
    AND EXISTS (
      SELECT 1 FROM inventory_reservations historic_unresolved
      WHERE historic_unresolved.order_item_id = ${oi}.id
        AND historic_unresolved.order_id = ${oi}.order_id
        AND historic_unresolved.status = 'unresolved'
        AND historic_unresolved.unresolved_reason IN ('product', 'variant')
    )
  )`;
  return `(
    (${recent} OR ${historicalUnresolved})
    AND (
      (COALESCE(${oi}.is_workshop, 0) = 1
        AND ${oi}.product_id IS NULL
        AND EXISTS (
          SELECT 1 FROM workshop_tasks wt
          WHERE wt.order_item_id = ${oi}.id
            AND wt.quantity > 0
            AND wt.status IN ('active', 'ready')
        )
      )
      OR (
        COALESCE(${oi}.is_workshop, 0) = 0
        AND COALESCE(${o}.shipping_status, 'not_sent') <> 'sent'
      )
    )
  )`;
}


export function catalogReviewOrderScopePredicate(oi = 'oi', o = 'o') {
  // A pending Workshop replacement has not been produced yet. It must stay
  // visible as "Ещё не готов" in shipping, not summon a Resolver for an active
  // workshop task with no stock SKU. Resolver is only relevant once ready.
  return `(
    (COALESCE(${oi}.is_workshop, 0) = 1
      AND ${oi}.product_id IS NULL
      AND EXISTS (
        SELECT 1 FROM workshop_tasks wt
        WHERE wt.order_item_id = ${oi}.id AND wt.quantity > 0 AND wt.status IN ('ready', 'done')
      )
    )
    OR (COALESCE(${oi}.is_workshop, 0) = 0 AND COALESCE(${o}.shipping_status, 'not_sent') <> 'sent')
  )`;
}


export async function fetchCatalogReviewRows(db: D1Database, limit: number, orderId = 0) {
  const catalogBase = catalogReviewBasePredicate('oi', 'o');
  const base = orderId > 0
    ? `(${catalogBase} OR (${catalogReviewPendingKnownReservationPredicate('oi', 'o')}))`
    : catalogBase;
  const scope = orderId > 0 ? `${catalogReviewOrderScopePredicate('oi', 'o')} AND oi.order_id = ?` : catalogReviewOperationalPredicate('oi', 'o');
  const statement = db.prepare(
    `SELECT oi.id AS order_item_id, oi.id, oi.order_id, o.external_id, o.order_date, o.shipping_status, o.shipping_date,
            o.order_status, o.archived_at, oi.product_id, oi.variant_id, oi.product_name_snapshot, oi.audience_type,
            oi.gender_snapshot, oi.color_snapshot, oi.material_snapshot, oi.length_snapshot, oi.size_snapshot,
            oi.quantity, oi.source_type, oi.is_workshop, oi.stock_writeoff_status, oi.created_at
     FROM order_items oi
     JOIN orders o ON o.id = oi.order_id
     WHERE ${base}
       AND ${scope}
     ORDER BY oi.id DESC LIMIT ?`
  );
  return orderId > 0 ? await statement.bind(orderId, limit).all<Record<string, unknown>>() : await statement.bind(limit).all<Record<string, unknown>>();
}


export async function fetchCatalogReviewResolutionCandidates(db: D1Database, anchorOrderId: number) {
  const base = catalogReviewBasePredicate('oi', 'o');
  const operational = catalogReviewOperationalPredicate('oi', 'o');
  const orderScope = catalogReviewOrderScopePredicate('oi', 'o');
  return await db.prepare(
    `SELECT oi.*, o.external_id, o.shipping_status, o.shipping_date, o.order_status, o.archived_at
     FROM order_items oi JOIN orders o ON o.id = oi.order_id
     WHERE ${base}
       AND (${operational} OR (oi.order_id = ? AND ${orderScope}))
     ORDER BY oi.id ASC LIMIT 2000`
  ).bind(anchorOrderId).all<Record<string, unknown>>();
}


export type CatalogReviewSelectedVariant = {
  variant_id: number;
  product_id: number;
  product_name?: string;
  category?: string;
  gender?: string | null;
  color?: string | null;
  material?: string | null;
  length?: string | null;
  size_label?: string | null;
};


export function catalogReviewRowToOrderItem(row: Record<string, unknown>) {
  return {
    productName: cleanText(row.product_name_snapshot),
    audienceType: normalizeAudienceCategory(row.audience_type, row.size_snapshot) === 'child' ? 'ДЕТСКИЙ' : 'ВЗРОСЛЫЙ',
    category: normalizeAudienceCategory(row.audience_type, row.size_snapshot),
    gender: cleanText(row.gender_snapshot),
    color: cleanText(row.color_snapshot),
    material: canonicalStockPositionValue(row.material_snapshot) || '',
    length: canonicalStockPositionValue(row.length_snapshot) || '',
    size: cleanText(row.size_snapshot),
    quantity: Math.max(1, toInt(row.quantity, 1)),
    unitPrice: 0,
    lineTotal: 0,
    isWorkshop: false,
    inventorySource: normalizeSourceType(row.source_type),
    sourceType: normalizeSourceType(row.source_type),
    workshopComment: '',
    workshopUrgent: false,
    workshopDueDate: '',
    observedPhysicalQuantity: null,
    shortageAcknowledged: false,
  } as ReturnType<typeof normalizeOrderItems>[number];
}


export type CatalogReviewFactsInput = {
  productId?: unknown;
  createProduct?: unknown;
  productName?: unknown;
  genderScope?: unknown;
  material?: unknown;
  length?: unknown;
  category?: unknown;
  gender?: unknown;
  color?: unknown;
  size?: unknown;
  createFields?: unknown;
  legacyUnknownGender?: unknown;
};


// Product gender_scope describes a catalogue default, not the gender of an
// unknown physical item. Only a single *active exact SKU* is safe evidence.
export async function inferUnambiguousCatalogReviewGender(
  db: D1Database,
  input: {productId:number; category:string; material:string; length:string; color:string; size:string},
) {
  if (!input.productId || !cleanText(input.color) || !cleanText(input.size)) return '';
  const candidate = await db.prepare(
    `SELECT v.gender
     FROM catalog_variants v
     JOIN catalog_products p ON p.id = v.product_id
     WHERE v.product_id = ? AND v.is_active = 1 AND p.is_active = 1
       AND COALESCE(v.category, p.category, 'adult') = ?
       AND COALESCE(NULLIF(UPPER(TRIM(v.material)), ''), 'СТАНДАРТ') = ?
       AND COALESCE(NULLIF(UPPER(TRIM(v.length)), ''), 'СТАНДАРТ') = ?
       AND UPPER(TRIM(COALESCE(v.color, ''))) = ?
       AND UPPER(TRIM(COALESCE(v.size_label, ''))) = ?
     LIMIT 2`
  ).bind(input.productId, input.category, canonicalStockPositionValue(input.material),
    canonicalStockPositionValue(input.length), upperText(input.color), upperText(input.size)).all<{gender:string}>();
  const rows = candidate.results || [];
  if (rows.length !== 1) return '';
  const gender = normalizeCatalogCombinationGender(rows[0].gender);
  return gender === 'ЖЕН' || gender === 'МУЖ' ? gender : '';
}

export async function catalogReviewAlternativeLengths(
  db: D1Database, productId: number,
  facts: {category:string;gender:string;material:string;length:string;color:string;size:string},
): Promise<string[]> {
  if (!productId || canonicalStockPositionValue(facts.length) !== 'СТАНДАРТ'
    || !['ЖЕН','МУЖ'].includes(normalizeCatalogCombinationGender(facts.gender))) return [];
  const rows = await db.prepare(
    `SELECT DISTINCT UPPER(TRIM(sp.length)) AS value
     FROM catalog_stock_positions sp
     JOIN catalog_variants v ON v.stock_position_id=sp.id AND v.is_active=1
     WHERE sp.product_id=? AND sp.is_active=1
       AND UPPER(TRIM(sp.material))=?
       AND COALESCE(v.category,'adult')=?
       AND CASE WHEN UPPER(TRIM(COALESCE(v.gender,''))) LIKE '%ЖЕН%' THEN 'ЖЕН'
         WHEN UPPER(TRIM(COALESCE(v.gender,''))) LIKE '%МУЖ%' THEN 'МУЖ'
         ELSE UPPER(TRIM(COALESCE(v.gender,''))) END=?
       AND COALESCE(NULLIF(UPPER(TRIM(v.color)),''),'БЕЗ ЦВЕТА')=?
       AND CASE WHEN UPPER(TRIM(COALESCE(v.size_label,''))) IN ('','БЕЗ РАЗМЕРА','БЕЗРАЗМЕРА','Б/Р') THEN ''
         ELSE UPPER(TRIM(v.size_label)) END=?
       AND UPPER(TRIM(sp.length)) <> 'СТАНДАРТ'
     ORDER BY value LIMIT 8`
  ).bind(productId,canonicalStockPositionValue(facts.material),
    normalizeAudienceCategory(facts.category,facts.size),
    normalizeCatalogCombinationGender(facts.gender),normalizeCatalogCombinationColor(facts.color),
    normalizeCatalogCombinationSize(facts.size)).all<{value:string}>();
  return (rows.results||[]).map(row=>cleanText(row.value)).filter(Boolean);
}

async function catalogReviewReferenceExists(db:D1Database, kind:string, value:string) {
  if (await catalogReferenceDbValueExists(db,kind,value)) return true;
  const queries: Record<string,string> = {
    material: 'SELECT id FROM catalog_stock_positions WHERE is_active=1 AND UPPER(TRIM(material))=? LIMIT 1',
    length: 'SELECT id FROM catalog_stock_positions WHERE is_active=1 AND UPPER(TRIM(length))=? LIMIT 1',
    color: 'SELECT id FROM catalog_variants WHERE is_active=1 AND UPPER(TRIM(color))=? LIMIT 1',
    size: "SELECT id FROM catalog_variants WHERE is_active=1 AND COALESCE(category,'adult') <> 'child' AND UPPER(TRIM(size_label))=? LIMIT 1",
    child_age: "SELECT id FROM catalog_variants WHERE is_active=1 AND COALESCE(category,'adult') = 'child' AND UPPER(TRIM(size_label))=? LIMIT 1",
  };
  const query = queries[kind];
  if (!query) return false;
  return Boolean((await db.prepare(query).bind(upperText(value)).first<{id:number}>())?.id);
}

export async function getCatalogReviewContext(db: D1Database, orderItemId: number, preview: CatalogReviewFactsInput = {}): Promise<CatalogResolutionContext> {
  let anchor = await db.prepare(
    `SELECT oi.*, o.external_id, o.shipping_status, o.shipping_date, o.order_status, o.archived_at
     FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE oi.id = ? LIMIT 1`
  ).bind(orderItemId).first<Record<string, unknown>>();
  if (!anchor?.id) throw new Error('Позиция заказа для разбора не найдена.');

  // An already-linked active SKU is stronger current identity than old manager-entered
  // snapshots. On the initial resolver load, hydrate facts from that canonical variant so
  // the form never asks again for a gender/color/size that the Orders table already knows.
  if (!Object.keys(preview).length && toInt(anchor.variant_id, 0)) {
    const linked = await db.prepare(
      `SELECT v.id AS variant_id, v.product_id, p.name AS product_name,
              COALESCE(v.category, p.category, 'adult') AS category,
              v.gender, v.color, v.material, v.length, v.size_label
       FROM catalog_variants v
       JOIN catalog_products p ON p.id = v.product_id
       WHERE v.id = ? AND v.is_active = 1 AND p.is_active = 1
       LIMIT 1`
    ).bind(toInt(anchor.variant_id, 0)).first<CatalogReviewSelectedVariant>();
    if (linked?.variant_id && linked.product_id) {
      anchor = {
        ...anchor,
        product_id: linked.product_id,
        product_name_snapshot: cleanText(linked.product_name) || anchor.product_name_snapshot,
        audience_type: cleanText(linked.category) || anchor.audience_type,
        gender_snapshot: cleanText(linked.gender),
        color_snapshot: cleanText(linked.color),
        material_snapshot: canonicalStockPositionValue(linked.material),
        length_snapshot: canonicalStockPositionValue(linked.length),
        size_snapshot: cleanText(linked.size_label),
      };
    }
  }

  const category = normalizeAudienceCategory(preview.category ?? anchor.audience_type, preview.size ?? anchor.size_snapshot);
  const facts = {
    productName: cleanText(anchor.product_name_snapshot),
    material: await resolveCatalogValueAlias(db, 'material', canonicalStockPositionValue(preview.material ?? anchor.material_snapshot)),
    length: await resolveCatalogValueAlias(db, 'length', canonicalStockPositionValue(preview.length ?? anchor.length_snapshot)),
    category,
    gender: normalizeCatalogCombinationGender(preview.gender ?? anchor.gender_snapshot),
    color: await resolveCatalogValueAlias(db, 'color', normalizeCatalogCombinationColor(preview.color ?? anchor.color_snapshot)),
    size: await resolveCatalogValueAlias(db, category === 'child' ? 'child_age' : 'size', normalizeCatalogCombinationSize(preview.size ?? anchor.size_snapshot)),
  };
  const product = toInt(preview.productId ?? anchor.product_id, 0)
    ? await db.prepare(`SELECT id, name, category FROM catalog_products WHERE id = ? AND is_active = 1 LIMIT 1`).bind(toInt(preview.productId ?? anchor.product_id, 0)).first<{ id: number; name: string; category: string }>()
    : preview.productId !== undefined ? null : await findCatalogProductByIdentity(db, facts.productName, 0, { activeOnly: true }) as { id: number; name: string; category: string } | null;
  const productGenderScope = product?.id ? await getCatalogProductGenderScope(db, product.id) : 'unisex';
  if (product?.id && !facts.gender && cleanText(preview.color ?? anchor.color_snapshot)
      && cleanText(preview.size ?? anchor.size_snapshot)) {
    facts.gender = await inferUnambiguousCatalogReviewGender(db, {
      productId: product.id, category, material: facts.material, length: facts.length,
      color: facts.color, size: facts.size,
    });
  }

  const referencesResult = await db.prepare(
    `SELECT kind, value FROM reference_values WHERE is_active = 1 AND kind IN ('material','length','color','size','child_age') ORDER BY sort_order, value`
  ).all<{ kind: string; value: string }>();
  const catalogReferenceResult = await db.prepare(
    `SELECT 'material' AS kind, material AS value FROM catalog_stock_positions WHERE is_active = 1 AND TRIM(COALESCE(material, '')) <> ''
     UNION
     SELECT 'length' AS kind, length AS value FROM catalog_stock_positions WHERE is_active = 1 AND TRIM(COALESCE(length, '')) <> ''
     UNION
     SELECT 'color' AS kind, color AS value FROM catalog_variants WHERE is_active = 1 AND TRIM(COALESCE(color, '')) <> ''
     UNION
     SELECT CASE WHEN COALESCE(category, 'adult') = 'child' THEN 'child_age' ELSE 'size' END AS kind, size_label AS value
     FROM catalog_variants
     WHERE is_active = 1 AND TRIM(COALESCE(size_label, '')) <> ''`
  ).all<{ kind: string; value: string }>();
  // Loading hundreds of products is only necessary when the base product itself is unknown.
  // Known-product issues stay focused on the one missing fact and keep the page lightweight.
  const productsResult = product?.id
    ? { results: [] as Array<{ id: number; name: string; category: string }> }
    : await db.prepare(
        `SELECT id, name, category FROM catalog_products WHERE is_active = 1 ORDER BY name COLLATE NOCASE, id LIMIT 300`
      ).all<{ id: number; name: string; category: string }>();

  const executions = product?.id
    ? (await db.prepare(`SELECT id, material, length FROM catalog_stock_positions WHERE product_id = ? AND is_active = 1 ORDER BY material, length, id`).bind(product.id).all<{ id: number; material: string; length: string }>()).results || []
    : [];
  const references: CatalogReferenceOptions = { materials: ['СТАНДАРТ'], lengths: ['СТАНДАРТ'], colors: [], sizes: [], childAges: [] };
  const referenceIdentity = (value: unknown) => upperText(value)
    .replace(/[‐‑‒–—-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const addReference = (target: string[], value: unknown) => {
    const normalized = upperText(value);
    const identity = referenceIdentity(normalized);
    if (normalized && identity && !target.some((entry) => referenceIdentity(entry) === identity)) target.push(normalized);
  };
  const absorbReference = (row: { kind: string; value: string }) => {
    if (row.kind === 'material') addReference(references.materials, row.value);
    else if (row.kind === 'length') addReference(references.lengths, row.value);
    else if (row.kind === 'color') addReference(references.colors, row.value);
    else if (row.kind === 'size') addReference(references.sizes, row.value);
    else if (row.kind === 'child_age') addReference(references.childAges, row.value);
  };
  for (const row of referencesResult.results || []) absorbReference(row);
  // Any value already used by an active Catalog SKU is a known business fact even if the
  // auxiliary reference list is incomplete.
  for (const row of catalogReferenceResult.results || []) absorbReference(row);

  const canonicalKnownValue = (values: string[], value: unknown) => {
    const identity = referenceIdentity(value);
    if (!identity) return '';
    return values.find((entry) => referenceIdentity(entry) === identity) || '';
  };
  const knownMaterial = canonicalKnownValue(references.materials, facts.material);
  const knownLength = canonicalKnownValue(references.lengths, facts.length);
  // Only an explicit chosen value (or an existing order snapshot) proves that a
  // dimension truly does not apply. A blank snapshot is not such confirmation.
  const confirmedNoColor = upperText(preview.color ?? anchor.color_snapshot) === 'БЕЗ ЦВЕТА';
  const confirmedNoSize = ['БЕЗ РАЗМЕРА', 'БЕЗРАЗМЕРА', 'Б/Р']
    .includes(upperText(preview.size ?? anchor.size_snapshot));
  const knownColor = canonicalKnownValue(references.colors, facts.color)
    || (confirmedNoColor ? 'БЕЗ ЦВЕТА' : '');
  const knownSize = canonicalKnownValue(facts.category === 'child' ? references.childAges : references.sizes, facts.size)
    || (confirmedNoSize ? 'БЕЗ РАЗМЕРА' : '');
  if (knownMaterial) facts.material = canonicalStockPositionValue(knownMaterial);
  if (knownLength) facts.length = canonicalStockPositionValue(knownLength);
  if (knownColor) facts.color = normalizeCatalogCombinationColor(knownColor);
  if (knownSize) facts.size = normalizeCatalogCombinationSize(knownSize);

  let execution: { id: number; product_id: number; material: string; length: string; is_active: number } | null = null;
  let existingVariant: { id: number } | null = null;
  let lengthAlternatives: string[] = [];
  const unknownFields: string[] = [];
  let issueType = 'unknown_product';

  if (toInt(anchor.is_workshop, 0)) {
    issueType = 'workshop_product';
  } else {
    if (product?.id) {
      execution = await findCatalogExecutionV3(db, product.id, facts.material, facts.length);
      if (execution?.id) {
        existingVariant = await findCatalogCombinationV3(db, execution.id, facts.category, explicitNoGender(facts.gender) ? '' : facts.gender, facts.color, facts.size);
      }
    }

    if (!existingVariant?.id && product?.id) {
      lengthAlternatives = await catalogReviewAlternativeLengths(db, product.id, facts);
    }
    if (!existingVariant?.id) {
      // Resolver is an anomaly guard, not a compatibility questionnaire.
      // Human-entered facts are accepted independently once the system recognizes them
      // in the reference lists or anywhere in the active Catalog. A missing exact SKU
      // combination is allowed to proceed without asking the manager to reconfirm facts.
      if (!knownMaterial) unknownFields.push('material');
      if (!knownLength) unknownFields.push('length');
      else if (lengthAlternatives.length > 0) unknownFields.push('length');
      if (!['ЖЕН','МУЖ','БЕЗ ПОЛА'].includes(facts.gender)) unknownFields.push('gender');
      if (!knownColor) unknownFields.push('color');
      if (!knownSize) unknownFields.push('size');
    }

    if (!product?.id) issueType = 'unknown_product';
    else if (existingVariant?.id) issueType = 'exact_existing';
    else if (unknownFields.length) issueType = 'unknown_attribute';
    else if (!execution?.id) issueType = 'new_execution';
    else issueType = 'missing_combination';
  }

  return {
    ok: true,
    orderItemId,
    issueType: cleanText(anchor.stock_writeoff_status) === 'catalog_retired'
      ? (existingVariant?.id ? 'retired_demand_ready' : 'retired_demand_waiting_restore')
      : issueType,
    unknownFields,
    lengthAlternatives,
    retiredRecovery: cleanText(anchor.stock_writeoff_status) === 'catalog_retired',
    historicalVariantId: cleanText(anchor.stock_writeoff_status) === 'catalog_retired' ? (toInt(anchor.variant_id, 0) || null) : null,
    isWorkshop: Boolean(toInt(anchor.is_workshop, 0)),
    shippingStatus: cleanText(anchor.shipping_status),
    facts,
    product: product ? { id: product.id, name: cleanText(product.name), category: cleanText(product.category), genderScope: productGenderScope } : null,
    execution: execution ? { id: execution.id, material: execution.material, length: execution.length } : null,
    existingVariantId: toInt(existingVariant?.id, 0) || null,
    exactVariant: existingVariant?.id && product ? { id: existingVariant.id, productId: product.id, productName: cleanText(product.name), facts: { ...facts } } : null,
    canLeaveGenderUnknown: Boolean(product?.id && productGenderScope === 'unisex' && !facts.gender && !toInt(anchor.is_workshop, 0)),
    products: (productsResult.results || []).map((row) => ({ id: toInt(row.id, 0), name: cleanText(row.name), category: cleanText(row.category) })),
    executions: executions.map((row) => ({ id: toInt(row.id, 0), material: canonicalStockPositionValue(row.material), length: canonicalStockPositionValue(row.length) })),
    references,
  };
}


export async function resolveCatalogReviewFacts(
  db: D1Database,
  orderItemId: number,
  input: CatalogReviewFactsInput,
  options: { singleItem?: boolean } = {},
): Promise<CatalogResolutionResponse> {
  const anchor = await db.prepare(
    `SELECT oi.*, o.external_id, o.shipping_status, o.shipping_date, o.order_status, o.archived_at
     FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE oi.id = ? LIMIT 1`
  ).bind(orderItemId).first<Record<string, unknown>>();
  if (!anchor?.id) throw new Error('Позиция заказа для разбора не найдена.');
  if (cleanText(anchor.stock_writeoff_status) === 'pending_reservation'
      && toInt(anchor.product_id, 0) > 0 && toInt(anchor.variant_id, 0) > 0) {
    throw new Error('Товар уже распознан, но резерв ожидает поступления. Проверьте приход либо измените количество/источник заказа. Не нужно повторно выбирать SKU в каталоге.');
  }
  if (cleanText(anchor.stock_writeoff_status) === 'catalog_retired') {
    throw new Error('Эта позиция заказа относится к удалённой исторической SKU. Сначала восстановите или заново создайте точную рабочую комбинацию в Каталоге, затем повторите проверку заказа.');
  }
  const inputKey = normalizedCatalogReviewKey(anchor);
  const candidates = await fetchCatalogReviewResolutionCandidates(db, toInt(anchor.order_id, 0));
  const matching = options.singleItem
    ? (candidates.results || []).filter((row) => toInt(row.id ?? row.order_item_id, 0) === orderItemId)
    : (candidates.results || []).filter((row) => normalizedCatalogReviewKey(row) === inputKey);
  if (!matching.length) throw new Error('Эта задача уже разобрана. Обновите список.');

  const workshopRows = matching.filter((row) => toInt(row.is_workshop, 0) === 1);
  const normalRows = matching.filter((row) => toInt(row.is_workshop, 0) !== 1);
  const category = normalizeAudienceCategory(input.category ?? anchor.audience_type, input.size ?? anchor.size_snapshot);
  const createProduct = Boolean(input.createProduct);
  const legacyUnknownGender = Boolean(input.legacyUnknownGender);
  let productId = Math.max(0, toInt(input.productId, 0));
  const requestedProductName = cleanText(input.productName) || cleanText(anchor.product_name_snapshot);

  let product: { id: number; name: string } | null = null;
  if (productId) {
    product = await db.prepare(`SELECT id, name FROM catalog_products WHERE id = ? AND is_active = 1 LIMIT 1`).bind(productId).first<{ id: number; name: string }>();
    if (!product?.id) throw new Error('Выбранный товар не найден или отключён.');
  } else if (!createProduct) {
    throw new Error('Выберите существующий товар или явно подтвердите создание нового базового товара.');
  } else {
    if (!requestedProductName) throw new Error('Введите название нового товара для каталога.');
    const duplicate = await findCatalogProductByIdentity(db, requestedProductName);
    if (duplicate?.id) throw new Error(`Такой базовый товар уже существует: ${cleanText(duplicate.name)}. Выберите его вместо создания дубля.`);
  }

  if (legacyUnknownGender && (!product?.id || createProduct)) {
    throw new Error('Историческое исключение можно применить только к уже существующему базовому товару.');
  }

  // Validate the learned raw spelling before creating any product/reference/execution. An alias
  // conflict must never leave half-created master data behind.
  await assertCatalogProductAliasTargetAvailable(db, anchor.product_name_snapshot, product?.id || 0);

  const createFields = new Set(Array.isArray(input.createFields) ? (input.createFields as unknown[]).map(cleanText) : []);
  const material = await resolveCatalogValueAlias(db, 'material', canonicalStockPositionValue(input.material ?? anchor.material_snapshot));
  const length = await resolveCatalogValueAlias(db, 'length', canonicalStockPositionValue(input.length ?? anchor.length_snapshot));
  const requestedGenderScope = product?.id ? await getCatalogProductGenderScope(db, product.id) : (cleanText(input.genderScope) ? normalizeCatalogProductGenderScope(input.genderScope) : null);
  if (!product?.id && !requestedGenderScope) throw new Error('Для нового товара выберите назначение по полу: Женский, Мужской или Унисекс.');
  const color = await resolveCatalogValueAlias(db, 'color', normalizeCatalogCombinationColor(input.color ?? anchor.color_snapshot));
  const size = await resolveCatalogValueAlias(db, category === 'child' ? 'child_age' : 'size', normalizeCatalogCombinationSize(input.size ?? anchor.size_snapshot));
  const noGender = explicitNoGender(input.gender ?? anchor.gender_snapshot);
  let gender = noGender ? '' : normalizeCatalogCombinationGender(input.gender ?? anchor.gender_snapshot);
  if (!noGender && !gender && product?.id && normalRows.length
      && cleanText(input.color ?? anchor.color_snapshot)
      && cleanText(input.size ?? anchor.size_snapshot)) {
    gender = await inferUnambiguousCatalogReviewGender(db, {
      productId: product.id, category, material, length, color, size,
    });
  }
  if (!noGender && !gender && !product?.id) gender = catalogGenderForProductScope(requestedGenderScope || 'unisex');

  // Pure workshop tasks intentionally stop at the base product and never validate/create a warehouse SKU.
  if (!normalRows.length) {
    if (!product?.id) {
      const created = await createCatalogProduct(db, { name: requestedProductName, category, genderScope: requestedGenderScope });
      productId = toInt(created.id, 0);
      product = { id: productId, name: cleanText(created.name) };
    }
    if (!product?.id) throw new Error('Не удалось определить базовый товар.');
    const timestamp = new Date().toISOString();
    await rememberCatalogProductAlias(db, anchor.product_name_snapshot, product.id, timestamp);
    let workshopLinked = 0;
    for (const row of workshopRows) {
      const id = toInt(row.id ?? row.order_item_id, 0);
      if (!id) continue;
      await db.prepare(`UPDATE order_items SET product_id = ?, variant_id = NULL, stock_writeoff_status = 'workshop' WHERE id = ?`).bind(product.id, id).run();
      await db.prepare(`UPDATE workshop_tasks SET product_id = ?, variant_id = NULL, updated_at = ? WHERE order_item_id = ?`).bind(product.id, timestamp, id).run();
      workshopLinked += 1;
    }
    return { ok: true, linked: workshopLinked, workshopLinked, message: `Цеховая позиция связана с товаром «${cleanText(product.name)}». Складская комбинация для неё не требуется.` };
  }

  assertCatalogGenderAllowedForScope(requestedGenderScope || 'unisex', gender, product?.name || requestedProductName);

  const legacyGenderException = Boolean(legacyUnknownGender && product?.id && requestedGenderScope === 'unisex' && !gender && !noGender);
  if (legacyUnknownGender && !legacyGenderException) {
    throw new Error('«Не удалось выяснить пол» доступно только когда существующий товар действительно требует выбора пола, а данных нет.');
  }
  if (!legacyGenderException && !noGender && gender !== 'ЖЕН' && gender !== 'МУЖ') throw new Error('Укажите пол конкретной вещи: Женский, Мужской или Без пола. Пол базового товара не заменяет эту характеристику.');
  if (!legacyGenderException) requireCustomCharacteristics({
    category: input.category ?? anchor.audience_type,
    gender: noGender ? 'БЕЗ ПОЛА' : gender,
    material: input.material ?? anchor.material_snapshot, length: input.length ?? anchor.length_snapshot,
    color: input.color ?? anchor.color_snapshot, size: input.size ?? anchor.size_snapshot,
  }, 'Уточнение товара');

  // A default length in a legacy order is not sufficient proof of a new execution.
  // Require a human choice when another active SKU matches all other characteristics.
  const alternativeLengths = !legacyGenderException && product?.id
    ? await catalogReviewAlternativeLengths(db, product.id, {category,gender,material,length,color,size}) : [];
  if (alternativeLengths.length) {
    throw Object.assign(new Error(
      'В каталоге уже есть подходящий вариант с длиной: ' + alternativeLengths.join(', ')
      + '. Уточните длину перед сохранением. Значение «СТАНДАРТ» из заказа не подтверждает создание новой складской комбинации.'
    ), {status:409,code:'catalog_length_confirmation_required'});
  }

  // Read-only preflight first. A missing checkbox must fail before creating a product,
  // reference value, execution, alias or touching any order/workshop row.
  const referencePlan: Array<{ field: string; dbKind: string; apiKind: ReferenceKind; value: string }> = [
    { field: 'material', dbKind: 'material', apiKind: 'materials', value: material },
    { field: 'length', dbKind: 'length', apiKind: 'lengths', value: length },
    { field: 'color', dbKind: 'color', apiKind: 'colors', value: color },
    { field: 'size', dbKind: category === 'child' ? 'child_age' : 'size', apiKind: category === 'child' ? 'childAges' : 'sizes', value: size },
  ];
  const missingReferences: typeof referencePlan = [];
  for (const entry of referencePlan) {
    if (!entry.value
      || (entry.dbKind === 'color' && entry.value === 'БЕЗ ЦВЕТА')
      || ((entry.dbKind === 'material' || entry.dbKind === 'length') && entry.value === 'СТАНДАРТ')) continue;
    if (!await catalogReviewReferenceExists(db, entry.dbKind, entry.value)) missingReferences.push(entry);
  }
  const unconfirmed = missingReferences.find((entry) => !createFields.has(entry.field));
  if (unconfirmed) throw new Error(`Значение «${unconfirmed.value}» ещё не существует. Выберите существующее или явно добавьте его как новое.`);

  if (!product?.id) {
    const created = await createCatalogProduct(db, { name: requestedProductName, category, genderScope: requestedGenderScope });
    productId = toInt(created.id, 0);
    product = { id: productId, name: cleanText(created.name) };
  }
  if (!product?.id) throw new Error('Не удалось определить базовый товар.');

  for (const entry of missingReferences) {
    await upsertReferenceValue(db, { kind: entry.apiKind, value: entry.value, isActive: 1, sortOrder: 0 });
  }

  const timestamp = new Date().toISOString();

  if (legacyGenderException) {
    let linked = 0;
    let workshopLinked = 0;
    let releasedReservations = 0;
    const audienceType = category === 'child' ? 'ДЕТСКИЙ' : 'ВЗРОСЛЫЙ';
    const explicitSize = cleanText(input.size) || cleanText(anchor.size_snapshot) || 'БЕЗ РАЗМЕРА';
    const explicitColor = cleanText(input.color) || color || 'БЕЗ ЦВЕТА';

    for (const row of matching) {
      const id = toInt(row.id ?? row.order_item_id, 0);
      if (!id) continue;
      if (toInt(row.is_workshop, 0) === 1) {
        await db.prepare(`UPDATE order_items SET product_id = ?, variant_id = NULL, stock_writeoff_status = 'workshop' WHERE id = ?`).bind(product.id, id).run();
        await db.prepare(`UPDATE workshop_tasks SET product_id = ?, variant_id = NULL, updated_at = ? WHERE order_item_id = ?`).bind(product.id, timestamp, id).run();
        workshopLinked += 1;
        linked += 1;
        continue;
      }

      const reservation = await db.prepare(`SELECT id, status FROM inventory_reservations WHERE order_item_id = ? LIMIT 1`).bind(id).first<Record<string, unknown>>();
      const reservationStatus = cleanText(reservation?.status);
      if (reservation?.id && reservationStatus === 'active') {
        if (await releaseOrderReservationV2(db, id, timestamp, 'Пол исторической позиции не удалось установить')) releasedReservations += 1;
      } else if (reservation?.id && reservationStatus === 'unresolved') {
        await db.prepare(
          `UPDATE inventory_reservations
           SET status = 'released', unresolved_reason = 'legacy_unknown_gender', released_at = ?, updated_at = ?
           WHERE id = ? AND status = 'unresolved'`
        ).bind(timestamp, timestamp, toInt(reservation.id, 0)).run();
        releasedReservations += 1;
      }

      await db.prepare(
        `UPDATE order_items
         SET product_id = ?, variant_id = NULL, audience_type = ?, gender_snapshot = NULL,
             color_snapshot = ?, material_snapshot = ?, length_snapshot = ?, size_snapshot = ?,
             stock_writeoff_status = 'legacy_unknown_gender', stock_quantity_before = NULL, stock_quantity_after = NULL
         WHERE id = ?`
      ).bind(product.id, audienceType, explicitColor, material, length, explicitSize, id).run();
      linked += 1;
    }

    try {
      await writeActivityLog(db, {
        eventType: 'catalog_legacy_unknown_gender', entityType: 'order', entityId: toInt(anchor.order_id, 0),
        orderId: toInt(anchor.order_id, 0), externalOrderId: cleanText(anchor.external_id),
        title: `Пол позиции не удалось установить: ${cleanText(product.name)}`,
        details: `Позиция сохранена как историческое исключение без точного складского SKU и без физического списания по варианту. Материал: ${material}; цвет: ${explicitColor}; размер: ${explicitSize}.`,
        createdAt: timestamp,
      });
    } catch (error) {
      console.warn('Legacy unknown-gender activity log failed after committed resolution', error);
    }

    return {
      ok: true,
      linked,
      workshopLinked,
      releasedReservations,
      legacyUnknownGender: true,
      message: 'Пол не удалось установить. Позиция сохранена как историческое исключение без бесполого SKU и без точного физического списания по варианту.',
    };
  }

  const execution = await ensureCatalogExecutionV3(db, product.id, material, length, timestamp);
  const combination = await createCatalogCombinationV3(db, {
    productId: product.id,
    executionId: execution.id,
    category,
    gender: noGender ? 'БЕЗ ПОЛА' : gender,
    color,
    material: execution.material,
    length: execution.length,
    sizeLabel: size,
    externalId: makeVariantExternalId(product.name, category, gender, color, execution.material, execution.length, size),
  }, timestamp);
  const selected = await db.prepare(
    `SELECT v.id AS variant_id, v.product_id, p.name AS product_name, COALESCE(v.category, p.category, 'adult') AS category,
            v.gender, v.color, v.material, v.length, v.size_label
     FROM catalog_variants v JOIN catalog_products p ON p.id = v.product_id
     WHERE v.id = ? AND v.is_active = 1 AND p.is_active = 1 LIMIT 1`
  ).bind(combination.id).first<CatalogReviewSelectedVariant>();
  if (!selected?.variant_id) throw new Error('Не удалось получить созданную комбинацию товара.');

  // Alias is written only after every normal-item fact has passed validation and a canonical
  // target exists. Mixed workshop rows are handled by resolveCatalogReviewRows afterwards,
  // so a validation error cannot partially remove them from the review queue.
  await rememberCatalogProductAlias(db, anchor.product_name_snapshot, product.id, timestamp);
  await rememberCatalogValueAlias(db, 'material', anchor.material_snapshot, material, timestamp);
  await rememberCatalogValueAlias(db, 'length', anchor.length_snapshot, length, timestamp);
  await rememberCatalogValueAlias(db, 'color', anchor.color_snapshot, color, timestamp);
  await rememberCatalogValueAlias(db, category === 'child' ? 'child_age' : 'size', anchor.size_snapshot, size, timestamp);
  const reusableExactInput = Boolean(options.singleItem && catalogReviewInputCanLearnExact(anchor));
  let resolutionRows = matching;
  if (reusableExactInput) {
    const fanoutCandidates = await fetchCatalogReviewResolutionCandidates(db, toInt(anchor.order_id, 0));
    const identicalOpenRows = (fanoutCandidates.results || []).filter((row) => normalizedCatalogReviewKey(row) === inputKey);
    if (identicalOpenRows.length) resolutionRows = identicalOpenRows;
  }
  const result = await resolveCatalogReviewRows(db, resolutionRows, selected, inputKey, timestamp, { writeAlias: reusableExactInput });
  const workshopLinked = resolutionRows.filter((row) => toInt(row.is_workshop, 0) === 1 && toInt(row.id ?? row.order_item_id, 0) > 0 && toInt(row.order_id, 0) > 0).length;
  return {
    ...result,
    workshopLinked,
    createdCombination: Boolean(combination.created),
    message: combination.created
      ? `Создана точная комбинация и связаны позиции: ${result.linked}.`
      : `Позиции связаны с существующей комбинацией: ${result.linked}.`,
  };
}



export async function excludeCatalogReviewQueueItem(db: D1Database, orderItemId: number) {
  const anchor = await db.prepare(
    `SELECT oi.*, o.external_id, o.shipping_status, o.shipping_date, o.order_status, o.archived_at
     FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE oi.id = ? LIMIT 1`
  ).bind(orderItemId).first<Record<string, unknown>>();
  if (!anchor?.id) throw new Error('Позиция заказа для разбора не найдена.');

  const inputKey = normalizedCatalogReviewKey(anchor);
  const candidates = await fetchCatalogReviewResolutionCandidates(db, toInt(anchor.order_id, 0));
  const matching = (candidates.results || []).filter((row) => normalizedCatalogReviewKey(row) === inputKey);
  if (!matching.length) throw new Error('Эта задача уже разобрана. Обновите список.');

  const timestamp = new Date().toISOString();
  let excluded = 0;
  let releasedReservations = 0;
  for (const row of matching) {
    const id = toInt(row.id ?? row.order_item_id, 0);
    if (!id) continue;
    const isWorkshop = toInt(row.is_workshop, 0) === 1;
    if (isWorkshop) {
      await db.batch([
        db.prepare(`UPDATE order_items SET product_id = NULL, variant_id = NULL, stock_writeoff_status = 'workshop_no_catalog' WHERE id = ?`).bind(id),
        db.prepare(`UPDATE workshop_tasks SET product_id = NULL, variant_id = NULL, updated_at = ? WHERE order_item_id = ?`).bind(timestamp, id),
      ]);
      excluded += 1;
      continue;
    }

    const reservation = await db.prepare(`SELECT id, status FROM inventory_reservations WHERE order_item_id = ? LIMIT 1`).bind(id).first<Record<string, unknown>>();
    const reservationStatus = cleanText(reservation?.status);
    if (reservation?.id && reservationStatus === 'active') {
      if (await releaseOrderReservationV2(db, id, timestamp, 'Администратор оставил позицию вне каталога')) releasedReservations += 1;
    } else if (reservation?.id && reservationStatus === 'unresolved') {
      await db.prepare(
        `UPDATE inventory_reservations
         SET status = 'released', unresolved_reason = 'catalog_excluded_by_admin', released_at = ?, updated_at = ?
         WHERE id = ? AND status = 'unresolved'`
      ).bind(timestamp, timestamp, toInt(reservation.id, 0)).run();
      releasedReservations += 1;
    }

    const historical = normalizeShippingStatus(row.shipping_status) === 'sent' || normalizeOrderStatus(row.order_status) !== 'active' || Boolean(cleanText(row.archived_at));
    await db.prepare(
      `UPDATE order_items
       SET product_id = NULL, variant_id = NULL, stock_writeoff_status = ?, stock_quantity_before = NULL, stock_quantity_after = NULL
       WHERE id = ?`
    ).bind(historical ? 'catalog_excluded_history' : 'catalog_excluded', id).run();
    excluded += 1;
  }

  return {
    ok: true,
    excluded,
    releasedReservations,
    message: excluded === 1
      ? 'Позиция оставлена только в заказе. В каталог и складской учёт она не добавлена.'
      : `Позиции оставлены только в заказах: ${excluded}. В каталог и складской учёт они не добавлены.`,
  };
}


export async function resolveCatalogReviewRows(
  db: D1Database,
  matching: Record<string, unknown>[],
  selected: CatalogReviewSelectedVariant,
  inputKey: string,
  timestamp = new Date().toISOString(),
  options: { writeAlias?: boolean } = {},
) {
  const variantId = toInt(selected.variant_id, 0);
  const productId = toInt(selected.product_id, 0);
  if (!variantId || !productId) throw new Error('Выбранная комбинация каталога не найдена или отключена.');

  if (options.writeAlias !== false) {
    await db.prepare(
      `INSERT INTO catalog_input_aliases (input_key, variant_id, created_at, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(input_key) DO UPDATE SET variant_id = excluded.variant_id, updated_at = excluded.updated_at`
    ).bind(inputKey, variantId, timestamp, timestamp).run();
  }

  let linked = 0;
  let reserved = 0;
  let historicalLinked = 0;
  let retiredRecovered = 0;
  let skipped = 0;

  for (const row of matching) {
    const id = toInt(row.id ?? row.order_item_id, 0);
    const orderId = toInt(row.order_id, 0);
    if (!id || !orderId) continue;
    const retiredDemand = cleanText(row.stock_writeoff_status) === 'catalog_retired';

    // Workshop identity stops at the base product. Even legacy/manual review endpoints
    // must not attach or create an ordinary warehouse SKU for a custom workshop piece.
    if (toInt(row.is_workshop, 0)) {
      await db.prepare(`UPDATE order_items SET product_id = ?, variant_id = NULL, stock_writeoff_status = 'workshop' WHERE id = ?`).bind(productId, id).run();
      await db.prepare(`UPDATE workshop_tasks SET product_id = ?, variant_id = NULL, updated_at = ? WHERE order_item_id = ?`).bind(productId, timestamp, id).run();
      linked += 1;
      continue;
    }

    const orderStatus = normalizeOrderStatus(row.order_status);
    if (orderStatus === 'deleted' || orderStatus === 'archived' || cleanText(row.archived_at)) {
      await db.prepare(`UPDATE order_items SET product_id = ?, variant_id = ? WHERE id = ?`).bind(productId, variantId, id).run();
      await db.prepare(`UPDATE workshop_tasks SET product_id = ?, variant_id = ?, updated_at = ? WHERE order_item_id = ?`).bind(productId, variantId, timestamp, id).run();
      linked += 1;
      skipped += 1;
      continue;
    }

    // Historical sent orders are identity repair only. Never manufacture a new present-day
    // stock movement because an old catalog link was corrected later.
    if (normalizeShippingStatus(row.shipping_status) === 'sent') {
      await db.prepare(`UPDATE order_items SET product_id = ?, variant_id = ? WHERE id = ?`).bind(productId, variantId, id).run();
      await db.prepare(`UPDATE workshop_tasks SET product_id = ?, variant_id = ?, updated_at = ? WHERE order_item_id = ?`).bind(productId, variantId, timestamp, id).run();
      linked += 1;
      const existingReservation = await db.prepare(`SELECT id, status FROM inventory_reservations WHERE order_item_id = ? LIMIT 1`).bind(id).first<Record<string, unknown>>();
      if (existingReservation?.id && cleanText(existingReservation.status) === 'unresolved') {
        await db.prepare(
          `UPDATE inventory_reservations SET product_id = ?, variant_id = ?, status = 'released', unresolved_reason = 'historical_identity_link', released_at = ?, updated_at = ? WHERE id = ?`
        ).bind(productId, variantId, timestamp, timestamp, toInt(existingReservation.id, 0)).run();
      }
      await db.prepare(`UPDATE order_items SET stock_writeoff_status = 'catalog_linked_history' WHERE id = ?`).bind(id).run();
      historicalLinked += 1;
      continue;
    }

    const item = catalogReviewRowToOrderItem(row);
    const targetSource = normalizeSourceType(item.inventorySource);
    let existingReservation = await db.prepare(
      `SELECT id, status, quantity, inventory_source, product_id, variant_id
       FROM inventory_reservations
       WHERE order_item_id = ?
       LIMIT 1`
    ).bind(id).first<Record<string, unknown>>();
    const existingStatus = cleanText(existingReservation?.status);

    // A line that was already physically issued must remain historical physical truth.
    // Resolver may repair its catalog identity, but must never manufacture a new reservation.
    if (orderItemWasPhysicallyIssued(row) || existingStatus === 'fulfilled') {
      await db.prepare(`UPDATE order_items SET product_id = ?, variant_id = ? WHERE id = ?`).bind(productId, variantId, id).run();
      await db.prepare(`UPDATE workshop_tasks SET product_id = ?, variant_id = ?, updated_at = ? WHERE order_item_id = ?`).bind(productId, variantId, timestamp, id).run();
      linked += 1;
      reserved += 1;
      continue;
    }

    if (existingReservation?.id && existingStatus === 'active') {
      const currentSource = normalizeSourceType(existingReservation.inventory_source);
      const currentVariantId = toInt(existingReservation.variant_id, 0);
      const currentQuantity = Math.max(0, toInt(existingReservation.quantity, 0));
      const reservationMatchesTarget = currentSource === targetSource
        && currentVariantId === variantId
        && currentQuantity === Math.max(1, toInt(item.quantity, 1));

      if (reservationMatchesTarget) {
        // Variant is the physical identity. Keep the reservation id/lineage and only refresh
        // its redundant product FK if an older row was incomplete.
        await db.prepare(
          `UPDATE inventory_reservations SET product_id = ?, updated_at = ? WHERE id = ? AND status = 'active'`
        ).bind(productId, timestamp, toInt(existingReservation.id, 0)).run();
      } else {
        // Resolver is changing the physical identity of work that has not been issued yet.
        // Release the old reservation first so the old SKU's reserved_quantity is corrected.
        await releaseOrderReservationV2(db, id, timestamp, 'Исправлена canonical identity позиции заказа');
        await db.batch([
          db.prepare(`DELETE FROM inventory_reservations WHERE id = ? AND status = 'released'`).bind(toInt(existingReservation.id, 0)),
          // If creating the replacement reservation fails, keep this row in Resolver instead
          // of silently losing it from the review queue.
          db.prepare(
            `UPDATE order_items
             SET stock_writeoff_status = ?, stock_quantity_before = NULL, stock_quantity_after = NULL
             WHERE id = ?`
          ).bind(retiredDemand ? 'catalog_retired' : 'catalog_unresolved', id),
        ]);
        existingReservation = null;
      }
    } else if (existingReservation?.id && existingStatus !== 'fulfilled') {
      // Unresolved/released legacy reservation rows are current-state placeholders, not audit
      // history. Remove them before creating the exact active reservation.
      await db.batch([
        db.prepare(`DELETE FROM inventory_reservations WHERE id = ? AND status <> 'fulfilled'`).bind(toInt(existingReservation.id, 0)),
        db.prepare(
          `UPDATE order_items
           SET stock_writeoff_status = ?, stock_quantity_before = NULL, stock_quantity_after = NULL
           WHERE id = ?`
        ).bind(retiredDemand ? 'catalog_retired' : 'catalog_unresolved', id),
      ]);
      existingReservation = null;
    }

    await reserveOrderItemV2(
      db,
      orderId,
      cleanText(row.external_id),
      item,
      productId,
      variantId,
      timestamp,
      id,
      'order',
      cleanText(row.external_id),
    );

    // reserveOrderItemV2 is deliberately retry-safe and may return an existing row. Prove that
    // the committed reservation now matches the Resolver decision before exposing that decision
    // as current order truth. This also closes a concurrent conflicting Resolver race safely.
    const committedReservation = await db.prepare(
      `SELECT id, status, quantity, inventory_source, product_id, variant_id, unresolved_reason
       FROM inventory_reservations
       WHERE order_item_id = ?
       LIMIT 1`
    ).bind(id).first<Record<string, unknown>>();
    // A proven SKU with no free stock is still a resolved catalog identity.
    // Atomic admission records an unresolved concurrent_shortage and a
    // pending_reservation order line; do not turn that legitimate outcome into
    // a false resolver failure or demand a second SKU selection.
    const committedStatus = cleanText(committedReservation?.status);
    const committedMatchesTarget = (committedStatus === 'active'
      || (committedStatus === 'unresolved' && cleanText(committedReservation?.unresolved_reason) === 'concurrent_shortage'))
      && normalizeSourceType(committedReservation?.inventory_source) === targetSource
      && toInt(committedReservation?.variant_id, 0) === variantId
      && toInt(committedReservation?.product_id, 0) === productId
      && Math.max(0, toInt(committedReservation?.quantity, 0)) === Math.max(1, toInt(item.quantity, 1));
    if (!committedMatchesTarget) {
      throw new Error('Резерв позиции изменился одновременно с исправлением каталога. Обновите заказ и повторите действие.');
    }

    // A catalog-retired open order keeps its historical sold/demand SKU on order_items forever.
    // The fresh active reservation is the current operational identity used by shipping/handover.
    // This lets the order continue without rewriting historical evidence to the new generation.
    if (!retiredDemand) {
      await db.prepare(`UPDATE order_items SET product_id = ?, variant_id = ? WHERE id = ?`).bind(productId, variantId, id).run();
      await db.prepare(`UPDATE workshop_tasks SET product_id = ?, variant_id = ?, updated_at = ? WHERE order_item_id = ?`).bind(productId, variantId, timestamp, id).run();
    }
    linked += 1;
    reserved += 1;
    if (retiredDemand) retiredRecovered += 1;
  }

  return { ok: true, linked, reserved, historicalLinked, retiredRecovered, fulfilled: 0, skipped };
}

export async function reconcileCatalogReviewQueue(db: D1Database, url: URL) {
  const groupLimit = Math.min(20, Math.max(1, toInt(url.searchParams.get('limit'), 10)));
  const rowsResult = await fetchCatalogReviewRows(db, 160);
  const rows = (rowsResult.results || []).filter((row) => cleanText(row.stock_writeoff_status) !== 'catalog_retired');
  const groups = new Map<string, Record<string, unknown>[]>();
  for (const row of rows) {
    const key = normalizedCatalogReviewKey(row);
    const list = groups.get(key) || [];
    list.push(row);
    groups.set(key, list);
  }

  let resolvedGroups = 0;
  let linkedItems = 0;
  let reserved = 0;
  let historicalLinked = 0;
  let touchedGroups = 0;

  for (const [inputKey, matching] of groups) {
    if (resolvedGroups >= groupLimit) break;
    touchedGroups += 1;
    const normalSample = matching.find((row) => toInt(row.is_workshop, 0) !== 1) || null;
    if (!normalSample) {
      // Pure workshop groups may learn/resolve only the base product. Reconciliation must
      // never create a warehouse execution/variant just because workshop characteristics are known.
      const workshopItem = catalogReviewRowToOrderItem(matching[0]);
      const workshopResolved = await resolveWorkshopCatalogProductOnly(db, workshopItem);
      if (!workshopResolved.productId) continue;
      const timestamp = new Date().toISOString();
      let workshopLinked = 0;
      for (const row of matching) {
        const rowId = toInt(row.id ?? row.order_item_id, 0);
        if (!rowId) continue;
        await db.prepare(`UPDATE order_items SET product_id = ?, variant_id = NULL, stock_writeoff_status = 'workshop' WHERE id = ?`).bind(workshopResolved.productId, rowId).run();
        await db.prepare(`UPDATE workshop_tasks SET product_id = ?, variant_id = NULL, updated_at = ? WHERE order_item_id = ?`).bind(workshopResolved.productId, timestamp, rowId).run();
        workshopLinked += 1;
      }
      resolvedGroups += 1;
      linkedItems += workshopLinked;
      continue;
    }

    const item = catalogReviewRowToOrderItem(normalSample);
    const resolved = await resolveCatalogProductAndVariantV2(db, item, { createMissing: false });

    // Even when the exact combination still needs a human decision, remembering a safely
    // recognized base product reduces the next task to the actual missing detail.
    if (resolved.productId) {
      for (const row of matching) {
        const rowId = toInt(row.id ?? row.order_item_id, 0);
        if (rowId && !toInt(row.product_id, 0)) {
          await db.prepare(`UPDATE order_items SET product_id = ? WHERE id = ?`).bind(resolved.productId, rowId).run();
          await db.prepare(`UPDATE workshop_tasks SET product_id = ?, updated_at = ? WHERE order_item_id = ?`).bind(resolved.productId, new Date().toISOString(), rowId).run();
        }
      }
    }

    if (!resolved.productId || !resolved.variantId) continue;
    const selected = await db.prepare(
      `SELECT v.id AS variant_id, v.product_id, p.name AS product_name, COALESCE(v.category, p.category, 'adult') AS category,
              v.gender, v.color, v.material, v.length, v.size_label
       FROM catalog_variants v JOIN catalog_products p ON p.id = v.product_id
       WHERE v.id = ? AND v.is_active = 1 AND p.is_active = 1 LIMIT 1`
    ).bind(resolved.variantId).first<CatalogReviewSelectedVariant>();
    if (!selected?.variant_id) continue;
    const result = await resolveCatalogReviewRows(db, matching, selected, inputKey, new Date().toISOString(), { writeAlias: false });
    resolvedGroups += 1;
    linkedItems += result.linked;
    reserved += result.reserved;
    historicalLinked += result.historicalLinked;
  }

  return { ok: true, resolvedGroups, linkedItems, reserved, historicalLinked, scannedGroups: touchedGroups };
}


export async function reconcileCatalogReviewOrder(db: D1Database, orderId: number) {
  if (!orderId) return { ok: true, resolvedGroups: 0, linkedItems: 0, reserved: 0 };
  const rowsResult = await fetchCatalogReviewRows(db, 160, orderId);
  const rows = (rowsResult.results || []).filter((row) => cleanText(row.stock_writeoff_status) !== 'catalog_retired');
  const groups = new Map<string, Record<string, unknown>[]>();
  for (const row of rows) {
    const key = normalizedCatalogReviewKey(row);
    const list = groups.get(key) || [];
    list.push(row);
    groups.set(key, list);
  }

  let resolvedGroups = 0;
  let linkedItems = 0;
  let reserved = 0;

  // Repair rows that already carry an exact SKU one-by-one before grouping any unresolved
  // snapshots. This is intentionally per-row: two blank-gender snapshots may legitimately
  // point to different male/female variants, so a known variant must never be propagated
  // from one order line to another merely because their raw snapshots look the same.
  const remainingRows: Record<string, unknown>[] = [];
  for (const row of rows) {
    if (toInt(row.is_workshop, 0) === 1 || !toInt(row.variant_id, 0)) {
      remainingRows.push(row);
      continue;
    }
    // A known SKU with an identical unresolved shortage must keep its reservation
    // identity through retries; it is a physical shortage, not a catalog error.
    // This is important when OTHER items on the same order need real resolver work.
    if (cleanText(row.stock_writeoff_status) === 'pending_reservation'
        && toInt(row.product_id, 0) > 0) {
      const pending = await db.prepare(
        `SELECT status, unresolved_reason, inventory_source, product_id, variant_id, quantity
         FROM inventory_reservations WHERE order_item_id = ? LIMIT 1`
      ).bind(toInt(row.id ?? row.order_item_id, 0)).first<Record<string, unknown>>();
      if (cleanText(pending?.status) === 'unresolved'
          && cleanText(pending?.unresolved_reason) === 'concurrent_shortage'
          && toInt(pending?.product_id, 0) === toInt(row.product_id, 0)
          && normalizeSourceType(pending?.inventory_source) === normalizeSourceType(row.source_type)
          && toInt(pending?.variant_id, 0) === toInt(row.variant_id, 0)
          && toInt(pending?.quantity, 0) === toInt(row.quantity, 0)) {
        continue;
      }
    }
    try {
      const selected = await db.prepare(
        `SELECT v.id AS variant_id, v.product_id, p.name AS product_name, COALESCE(v.category, p.category, 'adult') AS category,
                v.gender, v.color, v.material, v.length, v.size_label
         FROM catalog_variants v JOIN catalog_products p ON p.id = v.product_id
         WHERE v.id = ? AND v.is_active = 1 AND p.is_active = 1 LIMIT 1`
      ).bind(toInt(row.variant_id, 0)).first<CatalogReviewSelectedVariant>();
      if (!selected?.variant_id || !selected.product_id) {
        remainingRows.push(row);
        continue;
      }
      const result = await resolveCatalogReviewRows(db, [row], selected, normalizedCatalogReviewKey(row), new Date().toISOString(), { writeAlias: false });
      resolvedGroups += 1;
      linkedItems += result.linked;
      reserved += result.reserved;
    } catch (error) {
      console.warn('Order-scoped canonical variant repair skipped one row', error);
      remainingRows.push(row);
    }
  }

  const unresolvedGroups = new Map<string, Record<string, unknown>[]>();
  for (const row of remainingRows) {
    const key = normalizedCatalogReviewKey(row);
    const list = unresolvedGroups.get(key) || [];
    list.push(row);
    unresolvedGroups.set(key, list);
  }

  for (const [inputKey, matching] of unresolvedGroups) {
    const sample = matching.find((row) => toInt(row.is_workshop, 0) !== 1) || null;
    if (!sample) continue;
    try {
      const item = catalogReviewRowToOrderItem(sample);
      const resolved = await resolveCatalogProductAndVariantV2(db, item, { createMissing: false });
      if (resolved.productId) {
        const timestamp = new Date().toISOString();
        for (const row of matching) {
          const rowId = toInt(row.id ?? row.order_item_id, 0);
          if (rowId && !toInt(row.product_id, 0)) {
            await db.prepare(`UPDATE order_items SET product_id = ? WHERE id = ?`).bind(resolved.productId, rowId).run();
            await db.prepare(`UPDATE workshop_tasks SET product_id = ?, updated_at = ? WHERE order_item_id = ?`).bind(resolved.productId, timestamp, rowId).run();
          }
        }
      }
      if (!resolved.productId || !resolved.variantId) continue;
      const selected = await db.prepare(
        `SELECT v.id AS variant_id, v.product_id, p.name AS product_name, COALESCE(v.category, p.category, 'adult') AS category,
                v.gender, v.color, v.material, v.length, v.size_label
         FROM catalog_variants v JOIN catalog_products p ON p.id = v.product_id
         WHERE v.id = ? AND v.is_active = 1 AND p.is_active = 1 LIMIT 1`
      ).bind(resolved.variantId).first<CatalogReviewSelectedVariant>();
      if (!selected?.variant_id) continue;
      const result = await resolveCatalogReviewRows(db, matching, selected, inputKey, new Date().toISOString(), { writeAlias: false });
      resolvedGroups += 1;
      linkedItems += result.linked;
      reserved += result.reserved;
    } catch (error) {
      console.warn('Order-scoped catalog auto-reconciliation skipped one ambiguous group', error);
    }
  }
  return { ok: true, resolvedGroups, linkedItems, reserved };
}


export async function resolveOrderCatalogReviewExistingVariant(db: D1Database, orderId: number, orderItemId: number, variantId: number) {
  if (!orderId || !orderItemId || !variantId) throw new Error('Выберите проблемную позицию и существующий вариант каталога.');
  const anchor = await db.prepare(
    `SELECT oi.*, o.external_id, o.shipping_status, o.shipping_date, o.order_status, o.archived_at
     FROM order_items oi JOIN orders o ON o.id = oi.order_id
     WHERE oi.id = ? AND oi.order_id = ? LIMIT 1`
  ).bind(orderItemId, orderId).first<Record<string, unknown>>();
  if (!anchor?.id) throw new Error('Позиция не найдена в этом заказе.');
  if (cleanText(anchor.stock_writeoff_status) === 'pending_reservation'
      && toInt(anchor.product_id, 0) > 0 && toInt(anchor.variant_id, 0) > 0) {
    throw new Error('Товар уже распознан, но резерв ожидает поступления. Проверьте приход либо измените количество/источник заказа. Не нужно повторно выбирать SKU в каталоге.');
  }
  if (normalizeShippingStatus(anchor.shipping_status) === 'sent') throw new Error('Заказ уже отправлен. Складскую привязку здесь менять нельзя.');
  if (normalizeOrderStatus(anchor.order_status) !== 'active' || cleanText(anchor.archived_at)) throw new Error('Этот заказ уже не активен.');

  const selected = await db.prepare(
    `SELECT v.id AS variant_id, v.product_id, p.name AS product_name, COALESCE(v.category, p.category, 'adult') AS category,
            v.gender, v.color, v.material, v.length, v.size_label
     FROM catalog_variants v JOIN catalog_products p ON p.id = v.product_id
     WHERE v.id = ? AND v.is_active = 1 AND p.is_active = 1 LIMIT 1`
  ).bind(variantId).first<CatalogReviewSelectedVariant>();
  if (!selected?.variant_id || !selected.product_id) throw new Error('Выбранный вариант каталога не найден или отключён.');
  const knownProductId = toInt(anchor.product_id, 0);
  if (knownProductId && knownProductId !== toInt(selected.product_id, 0)) {
    throw new Error('Для этой позиции базовый товар уже известен. Выберите вариант именно этого товара.');
  }
  const retiredRecovery = cleanText(anchor.stock_writeoff_status) === 'catalog_retired';
  if (retiredRecovery) {
    const expectedCategory = normalizeAudienceCategory(anchor.audience_type, anchor.size_snapshot);
    const expectedGender = normalizeCatalogCombinationGender(anchor.gender_snapshot);
    const expectedColor = normalizeCatalogCombinationColor(anchor.color_snapshot);
    const expectedMaterial = canonicalStockPositionValue(anchor.material_snapshot);
    const expectedLength = canonicalStockPositionValue(anchor.length_snapshot);
    const expectedSize = normalizeCatalogCombinationSize(anchor.size_snapshot);
    const selectedCategory = normalizeAudienceCategory(selected.category, selected.size_label);
    const exactFreshIdentity = selectedCategory === expectedCategory
      && normalizeCatalogCombinationGender(selected.gender) === expectedGender
      && normalizeCatalogCombinationColor(selected.color) === expectedColor
      && canonicalStockPositionValue(selected.material) === expectedMaterial
      && canonicalStockPositionValue(selected.length) === expectedLength
      && normalizeCatalogCombinationSize(selected.size_label) === expectedSize;
    if (!exactFreshIdentity) {
      throw new Error('Для удалённой позиции заказа можно привязать только свежую рабочую версию той же точной комбинации. Исторические характеристики заказа менять нельзя.');
    }
  }

  const inputKey = normalizedCatalogReviewKey(anchor);
  const reusableExactInput = !retiredRecovery && catalogReviewInputCanLearnExact(anchor);
  const rowsResult = reusableExactInput
    ? await fetchCatalogReviewResolutionCandidates(db, orderId)
    : await fetchCatalogReviewRows(db, 160, orderId);
  const matching = reusableExactInput
    ? (rowsResult.results || []).filter((row) => normalizedCatalogReviewKey(row) === inputKey)
    : (rowsResult.results || []).filter((row) => toInt(row.id ?? row.order_item_id, 0) === orderItemId);
  if (!matching.length) throw new Error('Эта позиция уже разобрана. Обновите заказ.');
  // Complete exact raw facts are reusable evidence: remember the full input signature and
  // resolve already-open identical rows now. Incomplete rows stay strictly row-scoped.
  return await resolveCatalogReviewRows(db, matching, selected, inputKey, new Date().toISOString(), { writeAlias: reusableExactInput });
}


export async function listCatalogReviewQueue(db: D1Database, url: URL) {
  const limit = Math.min(50, Math.max(10, toInt(url.searchParams.get('limit'), 24)));
  const orderId = Math.max(0, toInt(url.searchParams.get('orderId'), 0));
  const catalogBase = catalogReviewBasePredicate('oi', 'o');
  const base = orderId > 0
    ? `(${catalogBase} OR (${catalogReviewPendingKnownReservationPredicate('oi', 'o')}))`
    : catalogBase;
  const scope = orderId > 0
    ? `${catalogReviewOrderScopePredicate('oi', 'o')} AND oi.order_id = ${orderId}`
    : catalogReviewOperationalPredicate('oi', 'o');
  const unresolvedCte = `
    WITH unresolved AS (
      SELECT oi.id AS order_item_id, oi.order_id, o.external_id, o.order_date, o.shipping_status, o.shipping_date,
             o.order_status, o.archived_at, oi.product_id, oi.variant_id, oi.product_name_snapshot, oi.audience_type,
             oi.gender_snapshot, oi.color_snapshot, oi.material_snapshot, oi.length_snapshot, oi.size_snapshot,
             oi.quantity, oi.source_type, oi.is_workshop, oi.stock_writeoff_status, oi.created_at,
             UPPER(TRIM(COALESCE(oi.product_name_snapshot, ''))) AS n_product,
             CASE WHEN UPPER(TRIM(COALESCE(oi.audience_type, ''))) LIKE '%ДЕТ%' OR LOWER(TRIM(COALESCE(oi.audience_type, ''))) = 'child' THEN 'child' ELSE 'adult' END AS n_category,
             UPPER(TRIM(COALESCE(oi.gender_snapshot, ''))) AS n_gender,
             UPPER(TRIM(COALESCE(oi.color_snapshot, ''))) AS n_color,
             CASE WHEN TRIM(COALESCE(oi.material_snapshot, '')) = '' THEN 'СТАНДАРТ' ELSE UPPER(TRIM(oi.material_snapshot)) END AS n_material,
             CASE WHEN TRIM(COALESCE(oi.length_snapshot, '')) = '' THEN 'СТАНДАРТ' ELSE UPPER(TRIM(oi.length_snapshot)) END AS n_length,
             UPPER(TRIM(COALESCE(oi.size_snapshot, ''))) AS n_size
      FROM order_items oi
      JOIN orders o ON o.id = oi.order_id
      WHERE ${base}
        AND ${scope}
    )`;

  const stats = await db.prepare(`${unresolvedCte}, grouped AS (
      SELECT 1 FROM unresolved
      GROUP BY n_product, n_category, n_gender, n_color, n_material, n_length, n_size
    )
    SELECT (SELECT COUNT(*) FROM unresolved) AS affected_items,
           (SELECT COUNT(*) FROM grouped) AS group_count;`).first<{ affected_items: number; group_count: number }>();

  const rows = await db.prepare(`${unresolvedCte}, grouped AS (
      SELECT MAX(order_item_id) AS sample_id, COUNT(*) AS affected_count
      FROM unresolved
      GROUP BY n_product, n_category, n_gender, n_color, n_material, n_length, n_size
      ORDER BY sample_id DESC
      LIMIT ?
    )
    SELECT u.*, g.affected_count
    FROM grouped g
    JOIN unresolved u ON u.order_item_id = g.sample_id
    ORDER BY g.sample_id DESC;`).bind(limit).all<Record<string, unknown>>();


  const count = Math.max(0, toInt(stats?.group_count, 0));
  const affectedItems = Math.max(0, toInt(stats?.affected_items, 0));
  return {
    ok: true,
    mode: orderId > 0 ? 'order' : 'current',
    orderId: orderId || null,
    recentDays: CATALOG_REVIEW_RECENT_DAYS,
    count,
    affectedItems,
    truncated: count > limit,
    autoResolved: 0,
    items: (rows.results || []).map((row) => ({
      orderItemId: toInt(row.order_item_id, 0),
      orderId: toInt(row.order_id, 0),
      externalId: cleanText(row.external_id),
      orderDate: cleanText(row.order_date),
      shippingStatus: cleanText(row.shipping_status),
      shippingDate: cleanText(row.shipping_date),
      productId: toInt(row.product_id, 0) || null,
      variantId: toInt(row.variant_id, 0) || null,
      productName: cleanText(row.product_name_snapshot),
      category: normalizeAudienceCategory(row.audience_type, row.size_snapshot),
      gender: cleanText(row.gender_snapshot),
      color: cleanText(row.color_snapshot),
      material: canonicalStockPositionValue(row.material_snapshot),
      length: canonicalStockPositionValue(row.length_snapshot),
      size: cleanText(row.size_snapshot),
      quantity: Math.max(1, toInt(row.quantity, 1)),
      sourceType: cleanText(row.is_workshop) === '1' || toInt(row.is_workshop, 0) ? 'workshop' : normalizeSourceType(row.source_type),
      stockWriteoffStatus: cleanText(row.stock_writeoff_status),
      retiredRecovery: cleanText(row.stock_writeoff_status) === 'catalog_retired',
      inputKey: normalizedCatalogReviewKey(row),
      affectedCount: Math.max(1, toInt(row.affected_count, 1)),
    })),
  };
}


export async function resolveCatalogReviewQueueItem(db: D1Database, orderItemId: number, variantId: number) {
  if (!orderItemId || !variantId) throw new Error('Выберите позицию заказа и существующий вариант каталога.');
  const selected = await db.prepare(
    `SELECT v.id AS variant_id, v.product_id, p.name AS product_name, COALESCE(v.category, p.category, 'adult') AS category,
            v.gender, v.color, v.material, v.length, v.size_label
     FROM catalog_variants v JOIN catalog_products p ON p.id = v.product_id
     WHERE v.id = ? AND v.is_active = 1 AND p.is_active = 1 LIMIT 1`
  ).bind(variantId).first<CatalogReviewSelectedVariant>();
  if (!selected?.variant_id) throw new Error('Выбранный вариант каталога не найден или отключён.');

  const anchor = await db.prepare(
    `SELECT oi.*, o.external_id, o.shipping_status, o.shipping_date, o.order_status, o.archived_at
     FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE oi.id = ? LIMIT 1`
  ).bind(orderItemId).first<Record<string, unknown>>();
  if (!anchor?.id) throw new Error('Позиция заказа для разбора не найдена.');
  const inputKey = normalizedCatalogReviewKey(anchor);
  const candidates = await fetchCatalogReviewResolutionCandidates(db, toInt(anchor.order_id, 0));
  const matching = (candidates.results || []).filter((row) => normalizedCatalogReviewKey(row) === inputKey);
  return await resolveCatalogReviewRows(db, matching, selected, inputKey);
}
