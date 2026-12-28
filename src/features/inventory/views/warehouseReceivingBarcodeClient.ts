import { normalizeWarehouseBarcodeInput } from '../../../../shared/barcode-hid.ts'
import { identifyReceivingBarcode, matchingReceivingItems, pendingReturnPhysicalItems, pendingExchangePhysicalItems, type PendingPhysicalItem, type ReceivingKind, type ReceivingBarcodeIdentity, type ReceivingBarcodeLookup } from './warehouseReceivingModel.ts'

export async function lookupReceivingBarcode(codeInput: string, signal?:AbortSignal): Promise<ReceivingBarcodeIdentity> {
  const code=normalizeWarehouseBarcodeInput(codeInput)
  if (!code) throw new Error('Штрихкод не распознан. Повторите скан.')
  const response=await fetch('/api/barcodes/lookup?code='+encodeURIComponent(code),{
    method:'GET',credentials:'same-origin',cache:'no-store',signal,
  })
  const result=await response.json() as ReceivingBarcodeLookup
  if (!response.ok) throw new Error(result.message || 'Не удалось проверить штрихкод.')
  return identifyReceivingBarcode(code,result)
}

export type ReceivingBarcodePage={items:PendingPhysicalItem[];after:number;hasMore:boolean;error:string}
export const emptyReceivingBarcodePage=():ReceivingBarcodePage=>({items:[],after:0,hasMore:false,error:''})

/** The API filters pending operation identities BEFORE pagination. Keep the
 * stricter catalog snapshot verification on the returned pending lines. */
export async function loadReceivingBarcodePage(
  kind:ReceivingKind,barcode:ReceivingBarcodeIdentity,after=0,signal?:AbortSignal,
):Promise<ReceivingBarcodePage>{
  const params=new URLSearchParams({pendingOnly:'1',pendingVariantId:String(barcode.variantId),pendingAfterId:String(after),limit:'50'})
  const response=await fetch('/api/'+(kind==='return'?'returns':'exchanges')+'?'+params.toString(),{
    method:'GET',credentials:'same-origin',cache:'no-store',signal,
  })
  const data=await response.json()
  const rows=kind==='return'?data?.returns:data?.exchanges
  if(!response.ok||!data?.ok||!Array.isArray(rows))
    throw new Error(data?.message||'Не удалось проверить очередь приёмки.')
  // A stable parent-ID cursor avoids skipping a later order when an earlier
  // receipt disappears between pages. Reject malformed/non-advancing pages.
  const ids=rows.map(row=>Number(row.id))
  if(ids.some(id=>!Number.isSafeInteger(id)||id<=after)||(!ids.length&&data.hasMore))
    throw new Error('Очередь изменилась. Повторите поиск.')
  const next=ids.length?Math.max(...ids):after
  const items=matchingReceivingItems(kind==='return'?pendingReturnPhysicalItems(rows):pendingExchangePhysicalItems(rows),barcode)
  return {items,after:next,hasMore:Boolean(data.hasMore),error:''}
}

export function appendReceivingBarcodePage(previous:ReceivingBarcodePage,next:ReceivingBarcodePage):ReceivingBarcodePage {
  const byKey=new Map(previous.items.map(item=>[item.key,item]))
  for(const item of next.items)byKey.set(item.key,item)
  return {...next,items:[...byKey.values()]}
}
