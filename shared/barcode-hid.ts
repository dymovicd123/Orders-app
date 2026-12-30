import { variantIdFromSkuBarcode } from './barcode-sku.ts'
import { isUnitBarcode } from './barcode-unit.ts'

// HID scanners emulate a keyboard, so Windows may interpret Latin keystrokes
// through the Russian layout. Translate only an entirely Russian-layout input;
// mixed alphabets must not be silently repaired.
const RU_KEYS = 'ЙЦУКЕНГШЩЗХЪФЫВАПРОЛДЖЭЯЧСМИТЬБЮЁ'
const EN_KEYS = 'QWERTYUIOP[]ASDFGHJKL;\'ZXCVBNM,.`'

function hidText(raw: string): string {
  const input = raw.trim()
  // Reject unexpected characters before uppercase conversion (e.g. ß → SS).
  if (!/^[A-Za-zА-Яа-яЁё0-9\]\-]+$/.test(input)) return ''
  const value = input.toUpperCase()
  if (!/[А-ЯЁ]/.test(value)) return value.replace(/^\]C0/, '')
  if (/[A-Z]/.test(value)) return ''
  const mapped = Array.from(value, char => {
    const index = RU_KEYS.indexOf(char)
    return index < 0 ? char : EN_KEYS[index]
  }).join('')
  return mapped.replace(/^\]C0/, '')
}

/** Canonicalize only our exact, checksum-verified labels; no stock side effects. */
export function normalizeWarehouseBarcodeInput(raw: string): string | null {
  const text = hidText(raw)
  const code = isTestSite() && text.startsWith('OCT1-') ? 'OCS1-'+text.slice(5) : text
  return variantIdFromSkuBarcode(code) !== null || isUnitBarcode(code) ? code : null
}

export const SCANNER_TEST_CODE = 'ORDERS-TEST-AZ09'
export function isScannerTestCode(raw: string): boolean {
  return hidText(raw) === SCANNER_TEST_CODE
}

// Keep the API and existing labels stable. Marks printed by the test storefront
// use a separate prefix, which a production reader must never convert to an ID.
function isTestSite() {
  return typeof location!=='undefined' && location.hostname==='orders-app-branch2.orders-clothes.workers.dev'
}

export function printableSku(code:string) {
  return isTestSite() && variantIdFromSkuBarcode(code)!==null ? 'OCT1-'+code.slice(5) : code
}
