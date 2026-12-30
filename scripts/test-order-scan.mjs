import assert from 'node:assert/strict'
import {saleScan,appendScannedLine} from '../src/features/orders/saleScan.ts'
import {skuBarcodeForVariantId} from '../shared/barcode-sku.ts'
import {emptyPromotionFilters} from '../shared/promotions.ts'
const code=skuBarcodeForVariantId(42)
const choice={variantId:42,productId:6,productName:'Камзол',color:'Красный',size:'46',salePrice:8000,
  warehouse:{free:4,listed:true},boutique:{free:0,listed:true}}
const promos=[{productId:6,price:5000,filters:emptyPromotionFilters(),archived:false}]
const read=(items=[],source='warehouse',row=choice,wholesale=false,status='ready',raw=code)=>
  saleScan(raw,[row],source,items,promos,wholesale,status)
assert.equal(read().price,5000)
assert.equal(read([], 'warehouse',{...choice,salePrice:3600},true).price,3600)
assert.equal(read([], 'warehouse',{...choice,salePrice:null},true).kind,'review')
assert.equal(read([], 'warehouse',choice,false,'loading').kind,'error')
assert.equal(read([], 'warehouse',choice,false,'failed').kind,'review')
assert.equal(read([], 'boutique').kind,'review')
assert.equal(read([], 'warehouse',choice,false,'ready',code+'X').kind,'error')
assert.equal(read([], 'warehouse',choice,false,'ready',skuBarcodeForVariantId(43)).kind,'error')
assert.equal(saleScan(code,[choice,choice],'warehouse',[],[],false,'ready').kind,'error')
const item={catalogVariantId:42,sourceType:'warehouse',quantity:1,unitPrice:4200}
const other={...item,sourceType:'boutique'},workshop={...item,sourceType:'workshop'}
assert.equal(read([item]).price,4200)
assert.equal(read([item,item]).kind,'error')
assert.equal(read([{...item,quantity:4}]).kind,'review')
const lines=appendScannedLine([item,other,workshop],{...item,unitPrice:5000})
assert.equal(lines[0].unitPrice,4200)
assert.equal(lines[0].quantity,2)
assert.equal(item.quantity,1)
assert.deepEqual(lines.slice(1),[other,workshop])
assert.equal(appendScannedLine([other],item).length,2)
console.log('ORDER_SCAN_PASS')
