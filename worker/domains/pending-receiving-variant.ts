// Only a barcode search of the pending physical inbox may use this filter.
// Keep the ordinary history and manual pending inbox contracts unchanged.
export function pendingReceivingVariantFilter(kind:'return'|'exchange',url:URL) {
  const raw=url.searchParams.get('pendingVariantId')
  if(raw===null)return null
  const variant=Number(raw),after=Number(url.searchParams.get('pendingAfterId')||0)
  const parent=kind==='return'?'r':'e'
  if(url.searchParams.get('pendingOnly')!=='1'||!/^\d+$/.test(raw)||!Number.isSafeInteger(variant)||variant<=0||
     !Number.isSafeInteger(after)||after<0)return {sql:'0=1',bindings:[] as number[]}
  const table=kind==='return'?'return_items':'exchange_items'
  const parentKey=kind==='return'?'return_id':'exchange_id'
  // Only the OLD exchange item is eligible; never match new replacements or
  // received, financial-only or workshop items. Latest lifecycle identity and
  // current order-item identity must agree when both are known.
  return {
    sql:`${parent}.id>?
      AND EXISTS (
        SELECT 1 FROM ${table} br
        LEFT JOIN order_items bo ON bo.id=br.order_item_id
        LEFT JOIN inventory_lifecycle_events bl ON bl.id=(
          SELECT child.id FROM inventory_lifecycle_events child
          WHERE child.operation_type='${kind}' AND child.operation_id=${parent}.id
            AND child.operation_item_id=br.id ORDER BY child.id DESC LIMIT 1
        )
        WHERE br.${parentKey}=${parent}.id ${kind==='exchange'?"AND br.role='old'":''}
          AND br.physical_tracking=1 AND br.physical_received_at IS NULL
          AND COALESCE(bo.is_workshop,0)=0 AND COALESCE(bo.source_type,'')<>'workshop'
          AND (COALESCE(bo.variant_id,0)<=0 OR bo.variant_id=?)
          AND (COALESCE(bl.variant_id,0)<=0 OR bl.variant_id=?)
          AND (bo.variant_id=? OR bl.variant_id=?)
      )`,
    bindings:[after,variant,variant,variant,variant],
  }
}
