import { normalizeWarehouseBarcodeInput } from '../../../../shared/barcode-hid.ts'
import { variantIdFromSkuBarcode } from '../../../../shared/barcode-sku.ts'

export type StockBarcodeSource = 'warehouse' | 'boutique'
type Lookup = {
  ok?: boolean; active?: boolean; barcode?: string; barcodeType?: 'sku' | 'unit'
  physicalUnit?: boolean; variantId?: number; productId?: number; productName?: string
  category?: string; gender?: string; color?: string; material?: string; length?: string; size?: string
  source?: string; status?: string; verified?: boolean; message?: string
}
type InventoryRow = {
  variantId: number; productId: number; inventorySource: string
  quantity: number; reservedQuantity: number; availableQuantity: number
}
export type StockBarcodeResult = {
  source: StockBarcodeSource
  variantId: number; productId: number; productName: string; category: string
  gender: string; color: string; material: string; length: string; size: string
  physical: number; reserved: number; free: number
  barcodeType: 'sku' | 'unit'; unitSource?: string; status?: string; verified: boolean
}
function positiveId(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
}
async function getJson(url: string, signal: AbortSignal) {
  let response: Response
  try {
    response=await fetch(url, { method:'GET', credentials:'same-origin', cache:'no-store', signal })
  } catch (cause) {
    if(signal.aborted)throw cause
    throw new Error('Нет связи с системой. Повторите поиск.')
  }
  let data
  try { data=await response.json() } catch {
    throw new Error('Не удалось получить данные. Повторите поиск.')
  }
  if (!response.ok || data?.ok !== true) throw new Error(typeof data?.message==='string' && data.message
    ? data.message : 'Не удалось проверить остаток. Повторите поиск.')
  return data
}

export async function loadStockBarcode(raw: string, source: StockBarcodeSource, signal: AbortSignal): Promise<StockBarcodeResult> {
  const code = normalizeWarehouseBarcodeInput(raw)
  if (!code) throw new Error('Штрихкод не распознан. Повторите сканирование или введите код.')
  const record: Lookup = await getJson('/api/barcodes/lookup?code=' + encodeURIComponent(code), signal)
  const skuId = variantIdFromSkuBarcode(code)
  if (!record.active) throw new Error(record.message || 'Метка или вариант больше неактивны.')
  if (record.barcode !== code || !positiveId(record.variantId) || !positiveId(record.productId) || !record.productName ||
      (skuId !== null ? record.barcodeType !== 'sku' || record.physicalUnit !== false || record.variantId !== skuId
        : record.barcodeType !== 'unit' || record.physicalUnit !== true)) {
    throw new Error('Не удалось подтвердить вариант по этому коду.')
  }
  const params = new URLSearchParams({source, variantId:String(record.variantId), cursor:'0', limit:'50', includeMovements:'0'})
  const stock = await getJson('/api/inventory?' + params.toString(), signal)
  const rows: InventoryRow[] = stock.items
  // Never present zeros for a failed/partial response, or combine another variant/source.
  if (stock.source !== source || !Array.isArray(rows) || stock.pageInfo?.cursor !== 0 ||
      stock.pageInfo?.hasMore !== false || stock.count !== rows.length ||
      rows.some(row => row.variantId !== record.variantId || row.productId !== record.productId ||
        row.inventorySource !== source || !Number.isSafeInteger(row.quantity) ||
        !Number.isSafeInteger(row.reservedQuantity) || row.reservedQuantity < 0 ||
        !Number.isSafeInteger(row.availableQuantity) || row.availableQuantity !== row.quantity-row.reservedQuantity)) {
    throw new Error('Остаток не удалось подтвердить. Обновите данные и повторите поиск.')
  }
  const physical=rows.reduce((sum,row)=>sum+row.quantity,0)
  const reserved=rows.reduce((sum,row)=>sum+row.reservedQuantity,0)
  const free=physical-reserved
  if (![physical,reserved,free].every(Number.isSafeInteger)) throw new Error('Не удалось подтвердить количество.')
  return {
    source, variantId:record.variantId, productId:record.productId, productName:record.productName,
    category:record.category||'', gender:record.gender||'', color:record.color||'',
    material:record.material||'', length:record.length||'', size:record.size||'',
    physical,reserved,free,barcodeType:skuId!==null?'sku':'unit',unitSource:record.source,
    status:record.status,verified:record.verified===true,
  }
}
