import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { skuBarcodeForVariantId, variantIdFromSkuBarcode } from '../shared/barcode-sku.ts'
import { encodeCode128B } from '../shared/barcode-code128.ts'
import { RGBLuminanceSource, HybridBinarizer, BinaryBitmap, Code128Reader } from '@zxing/library'

const photographed='OCS1-0001JD-Q4'
assert.equal(variantIdFromSkuBarcode(photographed),Number.parseInt('1JD',36),
  'The photographed OCS1 label checksum must be accepted by canonical SKU parser')
const examples=[photographed,skuBarcodeForVariantId(101),skuBarcodeForVariantId(999999)]
for (const code of examples) {
  const encoded=encodeCode128B(code)
  const scale=4,height=100,width=encoded.width*scale
  const luminance=new Uint8ClampedArray(width*height).fill(255)
  for (const bar of encoded.bars) {
    for (let x=bar.x*scale;x<(bar.x+bar.width)*scale;x++) {
      for (let y=0;y<height;y++) {
        luminance[y*width+x]=0
      }
    }
  }
  const reader=new Code128Reader()
  const image=new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(luminance,width,height)))
  assert.equal(reader.decode(image).getText(),code,'Actual ZXing must decode the label we print: '+code)
}
const scanner=readFileSync('src/features/inventory/views/StocktakeBarcodeScanner.tsx','utf8')
const camera=readFileSync('src/features/inventory/views/WarehouseBarcodeCamera.tsx','utf8')
const cameraCss=readFileSync('src/features/inventory/views/stocktakeBarcodeScanner.css','utf8')
const mobileCss=readFileSync('src/styles/196-mobile-warehouse-20261117.css','utf8')
const section=readFileSync('src/features/sections/InventorySection.tsx','utf8')

assert(camera.includes("width: { ideal: 1920 }")&&camera.includes("height: { ideal: 1080 }"),
  'Camera should request HD input to decode dense 1D bars from printed paper and displays')
assert(!camera.includes('decodeFromImageUrl(url)')&&!camera.includes('accept="image/*"'),
  'User-rejected photo import must not return to the stocktake scanner')
assert(scanner.includes("onRead={found=>enqueue(found,'camera')}") &&
  camera.includes('gate.confirmRepeat(visible.code')&&camera.includes("getCapabilities"),
  'Decoded live camera frames enter the queued path with deliberate duplicate protection and optional zoom')
assert(camera.includes('gate.detected(found, now, () => processRef.current(found))'))
assert(camera.includes('cameraStopRef.current?.()')&&camera.includes('track.stop()'))
assert(camera.includes('Наведите')&&camera.includes('setCameraFeedback'),
  'Scanner must clearly show camera status')
assert(cameraCss.includes('position:fixed;inset:0')&&cameraCss.includes('object-fit:contain'),
  'On phones scanning must get a full-screen uncropped and closable preview')
assert(mobileCss.includes('.warehouse-w2-primary')&&mobileCss.includes('overflow-x:auto!important')&&
  mobileCss.includes('.stocktake-size-cell>input')&&mobileCss.includes('min-height:48px'),
  'Stocktake navigation and count fields must be touch usable on portrait and landscape phones')
assert(section.includes("import '../../styles/196-mobile-warehouse-20261117.css'"))
assert(section.includes('stocktakeFoundSkuPrintReceipt(stocktakeSession)'),
  'Mobile changes must not alter already tested post-stocktake label choices')
console.log('STOCKTAKE_PHONE_SCAN_PASS: photographed canonical SKU, real ZXing decoded printed Code128, 1080p live camera, no photo import, no automatic writes, touch layout')
