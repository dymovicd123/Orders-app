import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const groups = readFileSync('src/features/inventory/views/catalogPolishExecutionGroups.tsx', 'utf8')
const button = readFileSync('src/features/inventory/views/SkuBarcodeButton.tsx', 'utf8')
const lookup = readFileSync('src/features/inventory/views/SkuBarcodeLookup.tsx', 'utf8')
const styles = readFileSync('src/features/inventory/views/skuBarcodeLabel.css', 'utf8')
const server = readFileSync('worker/domains/barcode-sku.ts', 'utf8')
const identity = readFileSync('shared/barcode-sku.ts', 'utf8')

assert(groups.includes('className="catalog-size-entry"'), 'SKU action is not visible beside each exact size')
assert(!groups.includes('<SkuBarcodeButton'), 'product tiles must not expose barcode buttons')
assert(groups.includes('className="catalog-sku-head-actions"'), 'catalog detail card must remain navigable')
const page = readFileSync('src/features/inventory/views/BarcodePrintWorkspace.tsx', 'utf8')
assert(page.includes('renderPrintSheet') && page.includes('Перейти к печати') && page.includes('onPrint={print}'), 'barcode label printing must be in a dedicated panel')
assert(styles.includes('@media(max-width:460px)'), 'mobile layout missing')

assert(button.includes('compact ? \'Этикетка\' : \'Напечатать этикетку\''), 'label must clearly describe a common variant code')
assert(button.includes('fresh.barcode !== label.barcode'), 'print must reject stale / changed code')
assert(button.includes('!fresh.active'), 'retired SKU must fail closed before printing')
assert(button.includes('fresh.physicalUnit !== false'), 'SKU label must not impersonate a physical item')
assert(button.includes("method: 'GET'"), 'print revalidation must use read-only API')
assert(button.indexOf("window.open('', '_blank'", button.indexOf('const printVerified')) < button.indexOf('await fetch(', button.indexOf('const printVerified')), 'print popup must open before async check')
assert(button.includes('if (!printWindow.closed) printWindow.close()'), 'failed validation must close popup')
const dialog = readFileSync('src/features/inventory/views/PrintSettings.tsx','utf8')
assert(button.includes('<PrintSettings') && dialog.includes('showModal()') &&
  dialog.includes('onCancel=') && dialog.includes('if(!busy)onDismiss()'),
  'The shared native print dialog must support Escape without printing')

assert(lookup.includes('if (data.active) {\n          onLocate(data)'), 'valid scan must open exact item without extra click')
assert(lookup.includes('<section className="sku-lookup"'), 'scanner input must be visible without opening a hidden panel')
assert(!lookup.includes('setExpanded('), 'scanner must not need a separate open/close click')
assert(lookup.includes('Найти по штрихкоду'), 'plain-language scanner label missing')
assert(lookup.includes('inputRef.current?.select()'), 'scanner should be ready for next code')
assert(lookup.includes('result.active ? <button'), 'retired SKU must not have an open action')
assert(server.includes("status: active ? 'active' : 'retired'"), 'retired identity must remain addressable')
assert(!server.includes('UPDATE inventory_stock') && !server.includes('INSERT INTO inventory_stock'), 'scan must never mutate stock')
assert(identity.includes("const PREFIX = 'OCS1'"), 'SKU identity namespace changed unexpectedly')

console.log('BARCODE WORKFLOW UX PASS: no barcode buttons in catalog, dedicated print screen, stale-print protection, no D1 mutations')
