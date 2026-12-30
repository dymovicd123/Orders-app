import { variantIdFromSkuBarcode } from '../../../shared/barcode-sku.ts'
import { normalizeWarehouseBarcodeInput } from '../../../shared/barcode-hid.ts'
import { nextCountedOperationQuantity, nextSharedSkuDraftQuantity } from './operationBarcodeSelection.ts'

type Row={variantId:string|number}
type Mode='arrival'|'manual_set'|'writeoff'|'transfer'

export function localSkuIndex<T extends Row>(groups:readonly {key:string;rows:T[]}[]) {
  const index=new Map<number,{row:T;key:string}|null>()
  for(const group of groups)for(const row of group.rows){
    const id=Number(row.variantId)
    if(Number.isSafeInteger(id)&&id>0)index.set(id,index.has(id)?null:{row,key:group.key})
  }
  return index
}

// Resolve only exact, checksummed variant IDs present at the selected location.
// The Worker independently checks the identity and stock when saving.
export function localMovementScan<T extends Row>(raw:string,mode:Mode,
  index:ReadonlyMap<number,{row:T;key:string}|null>,
  draft:ReadonlyMap<string,{quantity?:number;touched?:boolean}>){
  const code=normalizeWarehouseBarcodeInput(raw)
  if(!code)throw Error('Проверьте штрихкод.')
  const id=variantIdFromSkuBarcode(code)
  if(!id)throw Error('Старая этикетка. Выберите товар вручную.')
  const item=index.get(id)
  if(!item)throw Error('Проверьте точку и обновите остатки. Вариант не найден однозначно.')
  const prior=draft.get(String(id))
  const quantity=mode==='transfer'||mode==='writeoff'
    ?nextSharedSkuDraftQuantity(mode,prior?.quantity??0)
    :nextCountedOperationQuantity(mode,prior)
  if(quantity===null)throw Error('Проверьте количество.')
  return {...item,quantity}
}
