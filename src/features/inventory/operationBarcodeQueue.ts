import { normalizeWarehouseBarcodeInput } from '../../../shared/barcode-hid.ts'

export type OperationScanEntry = { readonly code:string; readonly origin:'input'|'camera' }
export type QueueAddResult = 'accepted'|'empty'|'invalid'|'full'

/** FIFO for read-only lookups into ONE unsaved operation draft. Same shared
 * SKU can be intentionally scanned repeatedly. The caller owns semantic unit
 * deduplication, source validation, and commits. */
export class OperationBarcodeQueue {
  private entries:OperationScanEntry[] = []
  private readonly limit:number
  constructor(limit=10000) {this.limit=limit}
  get size():number { return this.entries.length }
  add(raw:string,origin:OperationScanEntry['origin']):QueueAddResult {
    if (!raw.trim()) return 'empty'
    const code=normalizeWarehouseBarcodeInput(raw)
    if (!code) return 'invalid'
    if (this.entries.length>=this.limit) return 'full'
    this.entries.push({code,origin})
    return 'accepted'
  }
  first():OperationScanEntry|undefined { return this.entries[0] }
  finish(entry:OperationScanEntry):boolean {
    if (this.entries[0]!==entry) return false
    this.entries.shift()
    return true
  }
  clear():void { this.entries=[] }
}
