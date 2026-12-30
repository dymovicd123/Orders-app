import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  paginateBarcodeLabels, A4_LABELS_PER_PAGE, MAX_BARCODE_PRINT_LABELS, DEFAULT_FORMAT, labelGrid, validFormat
} from '../src/features/inventory/views/barcodePrintPages.ts'
import { skuBarcodeForVariantId } from '../shared/barcode-sku.ts'

import { printHtml, labelPreview } from '../src/features/inventory/views/barcodePrintSheet.ts'

const ids = Array.from({ length: MAX_BARCODE_PRINT_LABELS }, (_, index) => index + 1)
assert.equal(A4_LABELS_PER_PAGE, 21)
assert.equal(MAX_BARCODE_PRINT_LABELS, 1000)
for (const size of [1, 3, 20, 21, 22, 42, 43, 300, 500, 1000]) {
  const labels = ids.slice(0, size)
  const pages = paginateBarcodeLabels(labels, 'a4')
  assert.equal(pages.length, Math.ceil(size / 21), 'wrong A4 page count ' + size)
  assert(pages.every(page => page.length >= 1 && page.length <= 21))
  assert.deepEqual(pages.flat(), labels, 'A4 pagination cannot omit or duplicate labels')
  const thermal = paginateBarcodeLabels(labels, 'thermal')
  assert.equal(thermal.length, size, 'thermal print must use one physical sticker per media page')
  assert.deepEqual(thermal.flat(), labels)
}
assert.deepEqual(paginateBarcodeLabels([], 'a4'), [])
assert.deepEqual(paginateBarcodeLabels([], 'thermal'), [])
assert.equal(skuBarcodeForVariantId(42), skuBarcodeForVariantId(42), 'copies of one SKU share the same code')
assert.notEqual(skuBarcodeForVariantId(42), skuBarcodeForVariantId(43), 'different variants need distinct codes')

const page = readFileSync('src/features/inventory/views/BarcodePrintWorkspace.tsx','utf8')
const css = readFileSync('src/features/inventory/views/barcodePrintWorkspace.css','utf8')
const labels = [{barcode:skuBarcodeForVariantId(42), quantity:22, variant:{color:'Синий',sizeLabel:'44'}, productName:'A < B'}]
assert.equal(DEFAULT_FORMAT.mode,'thermal')
assert.equal(printHtml(labels,DEFAULT_FORMAT).match(/class="sheet"/g).length,22)
const a4 = printHtml(labels,{...DEFAULT_FORMAT,mode:'a4'})
assert(a4.includes('@page{size:A4;margin:0}') && a4.includes('grid-template-columns:repeat(3,58mm)') &&
  a4.includes('grid-template-rows:repeat(7,35mm)') && a4.includes('gap:3mm'))
assert.equal(a4.match(/class="sheet"/g).length,2)
assert.equal(a4.match(/<path d=/g).length,22)
assert(a4.includes('A &lt; B') && !a4.includes('A < B'))
for (const [width,height] of [[58,35],[40,30],[43,25],[62.5,32.5],[30,20],[100,150],[150,200]]) {
  const format = {width,height,mode:'thermal'}
  const html = printHtml(labels,format)
  assert(html.includes('@page{size:'+width+'mm '+height+'mm;margin:0}'))
  assert.equal(html.match(/class="sheet"/g).length,22)
  format.mode='a4'
  const {rows,columns,capacity}=labelGrid(format)
  assert(columns*width+(columns-1)*3<=180 && rows*height+(rows-1)*3<=269)
  assert.equal(capacity,columns*rows)
  const pages=paginateBarcodeLabels(ids,'a4',format)
  assert.equal(pages.length,Math.ceil(ids.length/capacity))
  assert.deepEqual(pages.flat(),ids)
  assert.equal(printHtml(labels,format).match(/class="sheet"/g).length,Math.ceil(22/capacity))
}
for(const bad of [null,{}, {width:'58'}, {width:30.12},{width:0},{height:NaN},{height:201},{mode:'x'}]){
  const format=bad && Object.keys(bad).length ? {...DEFAULT_FORMAT,...bad} : bad
  assert(!validFormat(format))
  assert.throws(()=>printHtml(labels,format))
}
assert(page.includes('Все копии одного варианта') || page.includes('Все копии одного варианта имеют одинаковый код'),
  'Explain common SKU identity')
assert(page.includes('Остатки служат ориентиром') &&
  !page.includes('if (item.quantity > physical)') &&
  !page.includes('!invalidStock && excess.length === 0'),
  'Printing extras must not be blocked by system stock or alter inventory')
assert(page.includes('type="text" inputMode="numeric" pattern="[0-9]*" placeholder="0"') &&
  page.includes('onFocus={event => event.currentTarget.select()}') &&
  page.includes('value={quantityDrafts[variant.id] ??') &&
  page.includes('setQuantityDrafts({})'),
  'Count field must have an empty zero placeholder, select on focus, and clean reset')
assert(page.includes('colorGroups.map') && page.includes('aria-expanded={expanded}') &&
  page.includes('value={colorFilter}') && page.includes('value={sizeFilter}') &&
  page.includes('value={variantQuery}'),
  'Large multi-variant products must have collapsible groups and narrow filters')
assert(page.includes('onClick={useVisibleStock}') && page.includes('fillQuantity(variant.id)') &&
  page.includes("fillSource === 'both'") && page.includes('value[fillSource]'))
const settings = readFileSync('src/features/inventory/views/PrintSettings.tsx','utf8')
assert(settings.includes("setMode('a4')") && settings.includes("setMode('thermal')") &&
  settings.includes('Свой размер') && settings.includes('localStorage.setItem') && settings.includes("'storage'"))
assert(page.includes('renderPrintSheet(target, verified, format)') && page.includes('usePrintFormat()'))
assert(page.includes('...first, quantity:1') && page.includes('const first = printBatch[0]') &&
  settings.includes('onClick={()=>void launch(true)}') && settings.includes('await onPrint(draft,trial)'),
  'A trial uses one label of the current batch at the reviewed settings')
assert(page.includes('Перейти к печати') && page.includes('onPrint={print}') && settings.includes('Запомнить настройки'))
for(const mode of ['a4','thermal']){
  const format={mode,width:62.5,height:32.5}
  const preview=labelPreview(labels[0],format)
  const full=printHtml(labels,format)
  const article=html=>html.match(/<article[^>]*>.*?<\/article>/)?.[0]
  assert(article(preview.html)?.includes('A &lt; B'))
  assert.equal(article(preview.html),article(full))
  assert.equal(preview.html.match(/<article/g).length,1)
  assert(!preview.html.includes('window.print'))
  assert(full.includes(mode==='a4'?'Лист A4':'Рулон'))
  assert(full.includes('62,5 × 32,5 мм'))
}
assert(css.includes('.barcode-color-group') && css.includes('.barcode-variant-filters') &&
  css.includes('@media(max-width:740px)'),
  'Variant grouping and filters must have a responsive layout')
console.log('BARCODE_PRINT_V2_PASS: 3x7 A4 sheets, thermal 58x35, 1000-label cap, stock-independent copies, variant filters, zero-safe inputs')
