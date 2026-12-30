import { normalizeWarehouseBarcodeInput } from '../../../shared/barcode-hid.ts'
import { variantIdFromSkuBarcode } from '../../../shared/barcode-sku.ts'
import { resolvePromotion, type Promotion } from '../../../shared/promotions.ts'
import type { OrderPickerChoice, SourceKey } from './MainOrderSourcePicker'

export type BasketLine = {
  catalogVariantId?:number|string|null
  sourceType?:string
  quantity?:number
  unitPrice?:number|string|null
}
export type ScanResult =
  | {kind:'error';message:string}
  | {kind:'review';choice:OrderPickerChoice;message:string}
  | {kind:'add';choice:OrderPickerChoice;price:number;promotionPrice:number|null;quantity:number}

export function saleScan(raw:string, variants:readonly OrderPickerChoice[], source:SourceKey,
  items:readonly BasketLine[], promotions:readonly Promotion[], wholesale:boolean,
  prices:'loading'|'ready'|'failed'):ScanResult {
  const code=normalizeWarehouseBarcodeInput(raw)
  const id=code && variantIdFromSkuBarcode(code)
  if(!id)return {kind:'error',message:code?'Старая этикетка. Выберите товар вручную.':'Проверьте штрихкод.'}
  const matches=variants.filter(v=>v.variantId===id)
  if(matches.length!==1)return {kind:'error',message:'Товар не найден однозначно. Обновите каталог или выберите вручную.'}
  const choice=matches[0]
  const existing=items.filter(i=>Number(i.catalogVariantId)===id && i.sourceType===source)
  if(existing.length>1)return {kind:'error',message:'В заказе несколько строк этого товара. Измените количество в нужной строке.'}
  const prior=existing[0]
  const quantity=prior?Number(prior.quantity):0
  if(!Number.isSafeInteger(quantity)||quantity<0||quantity>=1000||prior&&quantity===0)
    return {kind:'error',message:'Проверьте количество товара в заказе.'}
  if(!wholesale && prices==='loading')return {kind:'error',message:'Загружаются цены. Повторите скан.'}
  const promo=wholesale?null:resolvePromotion(promotions,choice)
  // A deliberate price edit, including zero, belongs to this exact basket line.
  const price=prior ? prior.unitPrice : promo?.price??choice.salePrice
  if(price==null||String(price).trim()===''||!Number.isSafeInteger(Number(price))||Number(price)<0||(!wholesale&&prices==='failed'))
    return {kind:'review',choice,message:'Проверьте цену перед добавлением.'}
  const stock=choice[source]
  if(!stock||stock.listed===false||!Number.isFinite(stock.free)||stock.free<=quantity)
    return {kind:'review',choice,message:'Не хватает свободного остатка. Проверьте точку и количество.'}
  return {kind:'add',choice,quantity:quantity+1,price:Number(price),promotionPrice:promo?.price??null}
}

export function appendScannedLine<T extends BasketLine>(items:T[],line:T) {
  const index=items.findIndex(i=>i.sourceType===line.sourceType&&Number(i.catalogVariantId)===Number(line.catalogVariantId))
  if(index<0)return [...items,line]
  return items.map((i,n)=>n===index?{...i,quantity:Number(i.quantity)+1,shortageAcknowledged:false,serverShortage:undefined}:i)
}
