import { normalizeWarehouseBarcodeInput } from '../../../../shared/barcode-hid.ts'
import { identifyReceivingBarcode, type ReceivingBarcodeIdentity, type ReceivingBarcodeLookup } from './warehouseReceivingModel'

export async function lookupReceivingBarcode(codeInput: string): Promise<ReceivingBarcodeIdentity> {
  const code=normalizeWarehouseBarcodeInput(codeInput)
  if (!code) throw new Error('Штрихкод не распознан. Повторите скан.')
  const response=await fetch('/api/barcodes/lookup?code='+encodeURIComponent(code),{
    method:'GET',credentials:'same-origin',cache:'no-store',
  })
  const result=await response.json() as ReceivingBarcodeLookup
  if (!response.ok) throw new Error(result.message || 'Не удалось проверить штрихкод.')
  return identifyReceivingBarcode(code,result)
}
