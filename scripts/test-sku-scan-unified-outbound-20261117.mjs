import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolveOperationBarcode } from '../src/features/inventory/operationBarcodeSelection.ts'
import { skuBarcodeForVariantId } from '../shared/barcode-sku.ts'
import { unitBarcodeFromEntropy } from '../shared/barcode-unit.ts'

const code = skuBarcodeForVariantId(218)
const sku = {
  ok:true, active:true, barcodeType:'sku', barcode:code,
  physicalUnit:false, variantId:218, productName:'ШАПАН',
}
assert.deepEqual(resolveOperationBarcode(code.toLowerCase(),sku,'warehouse'),{
  kind:'sku', variantId:218,productName:'ШАПАН',
})
assert.deepEqual(resolveOperationBarcode(code,sku,'boutique'),{
  kind:'sku', variantId:218,productName:'ШАПАН',
},'Shared SKU identifies one variant at any location, not individual physical stock')
for (const payload of [
  {...sku,active:false},
  {...sku,ok:false},
  {...sku,barcode:skuBarcodeForVariantId(219)},
  {...sku,variantId:219},
  {...sku,physicalUnit:true},
  {...sku,barcodeType:'unknown'},
  {...sku,variantId:0},
]) assert.throws(()=>resolveOperationBarcode(code,payload,'warehouse'),
  'Retired/corrupt/mismatched/common variant codes must be refused')
const individual = unitBarcodeFromEntropy(new Uint8Array([1,2,3,4,5,6,7,8]))
const unit = {ok:true,active:true,barcodeType:'unit',variantId:218,unitId:'uuid-218',
  source:'warehouse',status:'on_hand',productName:'ШАПАН'}
assert.deepEqual(resolveOperationBarcode(individual,unit,'warehouse'),{
  kind:'unit',variantId:218,unitId:'uuid-218',productName:'ШАПАН'
})
for(const invalid of [
  {...unit,source:'boutique'},
  {...unit,status:'not_stock'},
  {...unit,status:'revoked'},
  {...unit,active:false},
  {...unit,unitId:''},
]) assert.throws(()=>resolveOperationBarcode(individual,invalid,'warehouse'))
assert.throws(()=>resolveOperationBarcode('NOT_A_BARCODE',unit,'warehouse'))

const ui=readFileSync('src/features/inventory/views/InventoryUnifiedQuantityWorkspace.tsx','utf8')
const panel=readFileSync('src/features/inventory/views/renderInventoryMovementPanel.tsx','utf8')
const css=readFileSync('src/styles/193-unified-inventory-operations.css','utf8')
const domain=readFileSync('worker/domains/inventory-outbound-barcode.ts','utf8')
const actions=readFileSync('src/features/inventory/inventoryMovementActions.ts','utf8')

const scan=ui.slice(ui.indexOf('function capture('),ui.indexOf('function submitScanInput('))
const local=readFileSync('src/features/inventory/localMovementScan.ts','utf8')
assert(scan.includes('localMovementScan(raw,mode,index,draftMap)')&&!scan.includes('fetch('))
assert(local.includes('variantIdFromSkuBarcode(code)')&&local.includes('index.get(id)'))
assert(local.includes('nextSharedSkuDraftQuantity(')&&local.includes('nextCountedOperationQuantity(mode,prior)'))
assert(scan.includes('p.onQuantity(row,String(quantity))')&&scan.includes("setStage('quantities')"))
assert(!scan.includes('p.onSave(')&&ui.includes('p.onSave()')&&!ui.includes('setScannedUnits('))
assert(ui.includes('useWarehouseScanner(scanArea')&&ui.includes('undoScan')&&ui.includes('last.row.size'))
assert(ui.includes('stocktake-selective-picker') &&
  ui.includes('stocktake-selective-list') &&
  ui.includes('onChange={raw=>') &&
  ui.includes('StocktakeSizeCountCell'),
  'Full manual product chooser and original quantity input must remain usable without labels')
const scanCss=readFileSync('src/features/inventory/views/warehouseScan.css','utf8')
assert(scanCss.includes('.wh-entry')&&scanCss.includes('@media(max-width:820px)'))
assert(ui.indexOf('className="w7-operation-location"') < ui.indexOf('className="wh-scan"'))
assert(panel.includes('onSave={codes=>ctx.saveInventoryMovement(codes)}') &&
  actions.includes('unitBarcodes,') &&
  domain.includes('normalizeOutboundUnitBarcodes'),
  'Existing source-sensitive stock accounting and individual-unit server checks must be preserved')
console.log('SKU_SCAN_OUTBOUND_PASS: approved outbound +1 draft behavior, correction/arrival selection only, existing physical evidence, manual fallback')
