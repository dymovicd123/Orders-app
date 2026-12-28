import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { StocktakeCameraScanGate } from '../src/features/inventory/stocktakeCameraScanGate.ts'
import { skuBarcodeForVariantId } from '../shared/barcode-sku.ts'
import { encodeCode128B } from '../shared/barcode-code128.ts'
import { RGBLuminanceSource, HybridBinarizer, BinaryBitmap, Code128Reader } from '@zxing/library'

const sku=skuBarcodeForVariantId(101)
const other=skuBarcodeForVariantId(102)
const gate=new StocktakeCameraScanGate()
let accepted=0
const enqueue=()=>{accepted++;return true}
assert.equal(gate.detected(sku,100,enqueue),true)
for(let t=200;t<=3200;t+=200) gate.missing(t)
assert.equal(gate.detected(sku,3400,enqueue),false,'Long blur cannot count the same physical label again')
assert.equal(gate.detected(other,3500,enqueue),true,'Another code can be accepted immediately')
assert.equal(gate.detected(sku,3600,enqueue),false,'Alternating two visible labels cannot count them twice')
assert.equal(gate.confirmRepeat(sku,()=>false),false,'Failed queue attempt cannot increment')
assert.equal(gate.confirmRepeat(sku,enqueue),true,'An explicit confirmation can count another piece of the same SKU')
assert.equal(gate.detected(sku,3700,enqueue),false,'Explicit repeat does not rearm automatic scanning')
assert.equal(accepted,3)
const rejected=skuBarcodeForVariantId(103)
assert.equal(gate.detected(rejected,3800,()=>false),false)
assert.equal(gate.detected(rejected,3900,enqueue),true,'Rejected enqueue must not consume a new code')
assert.equal(gate.confirmRepeat('unknown',enqueue),false)
gate.reset()
assert.equal(gate.detected(sku,4000),true,'Only a new review resets the camera history')
assert.equal(gate.detected('',4100),false)

for(const code of [sku,other]) {
  const print=encodeCode128B(code),scale=5,height=90,width=print.width*scale
  const pixels=new Uint8ClampedArray(width*height).fill(255)
  for(const bar of print.bars)
    for(let x=bar.x*scale;x<(bar.x+bar.width)*scale;x++)
      for(let y=0;y<height;y++)pixels[y*width+x]=0
  const bitmap=new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(pixels,width,height)))
  assert.equal(new Code128Reader().decode(bitmap).getText(),code,'Rendered Code128 must be readable by ZXing')
}

const scanner=readFileSync('src/features/inventory/views/StocktakeBarcodeScanner.tsx','utf8')
const camera=readFileSync('src/features/inventory/views/WarehouseBarcodeCamera.tsx','utf8')
const css=readFileSync('src/features/inventory/views/stocktakeBarcodeScanner.css','utf8')
assert(camera.includes('BrowserMultiFormatOneDReader'))
assert(camera.includes('BarcodeFormat.CODE_128'))
assert(camera.includes("facingMode:{ideal:'environment'}")&&camera.includes('deviceId:{exact:cameraRequest.deviceId}'))
const cameraTrack=readFileSync('src/features/inventory/warehouseCameraTrack.ts','utf8')
assert(cameraTrack.includes('getCapabilities?.()')&&camera.includes("focusMode:'continuous'")&&
  camera.includes("setCameraTrackOption('zoom'")&&camera.includes("setCameraTrackOption('torch'"),
  'Supported hardware may use autofocus, zoom and torch; unsupported hardware stays usable')
assert(camera.includes('gate.detected(found, now, () => processRef.current(found))')&&
  camera.includes('gate?.missing(now)')&&camera.includes('gate.confirmRepeat(visible.code'))
assert(!camera.includes('decodeFromImageUrl')&&!camera.includes('accept="image/*"')&&
  !camera.includes('scanPhoto')&&!camera.includes('photoBusy'),
  'Do not restore user-rejected photo upload fallback')
assert(!camera.includes('fetch('),'Camera must deliver an input, never issue inventory mutations itself')
const journal=readFileSync('src/features/inventory/stocktakeScanJournal.ts','utf8')
assert(journal.includes("origin:'camera'|'usb'|'manual'")&&
  scanner.includes("submitInput(event.currentTarget.value)")&&
  scanner.includes('requestId: crypto.randomUUID()'),
  'Manual and HID entry remain available and idempotency must not change')
assert(scanner.includes('onScannedRef.current(result)')&&
  scanner.includes('countedQuantity')&&scanner.includes('feedback={<'),
  'Server confirmation must determine counts and visual feedback')
assert(css.includes('.stocktake-camera-controls')&&css.includes('position:fixed;inset:0'))
console.log('STOCKTAKE_CODE128_CAMERA_SAFE_PASS: printed Code128 decoded; stable camera anti-duplicate; explicit next piece; hardware zoom/torch optional; no photos; HID/manual retained')
