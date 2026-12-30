import { normalizeWarehouseBarcodeInput } from '../../../shared/barcode-hid.ts'

export type StocktakeScanAttempt = {
  code:string
  requestId:string
  origin:'camera'|'usb'|'manual'
  previouslyUnknown?:boolean
}
type SessionStoragePort=Pick<Storage,'getItem'|'setItem'|'removeItem'>
const ID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
export const STOCKTAKE_SCAN_LIMIT=10000

/**
 * Per-tab transport journal, NOT a count ledger or browser deduplication.
 * It contains only pending normalized codes and the original server request
 * IDs. Captures survive a refresh; nothing auto-replays after restoring.
 * Origin isolates test and production. Session and source isolate revisions.
 */
export class StocktakeScanJournal {
  readonly key:string
  private readonly storage:SessionStoragePort|null
  constructor(storage:SessionStoragePort|null,sessionId:string,source:'warehouse'|'boutique') {
    this.storage=storage
    this.key='orders:stocktake-scan:v1:'+encodeURIComponent(sessionId)+':'+source
  }
  read(): {attempts:StocktakeScanAttempt[];warning:boolean} {
    if (!this.storage) return {attempts:[],warning:true}
    try {
      const raw=this.storage.getItem(this.key)
      if (raw===null) return {attempts:[],warning:false}
      const entries:unknown=JSON.parse(raw)
      if (!Array.isArray(entries)||entries.length>STOCKTAKE_SCAN_LIMIT) return {attempts:[],warning:true}
      const seen=new Set<string>()
      const attempts:StocktakeScanAttempt[]=[]
      for (const item of entries) {
        if (!item||typeof item!=='object'||typeof item.code!=='string'||normalizeWarehouseBarcodeInput(item.code)!==item.code||
            typeof item.requestId!=='string'||!ID.test(item.requestId)||seen.has(item.requestId)||
            !['camera','usb','manual'].includes(item.origin)||
            (item.previouslyUnknown!==undefined&&typeof item.previouslyUnknown!=='boolean')) return {attempts:[],warning:true}
        seen.add(item.requestId)
        attempts.push({code:item.code,requestId:item.requestId,origin:item.origin,previouslyUnknown:item.previouslyUnknown===true})
      }
      return {attempts,warning:false}
    } catch { return {attempts:[],warning:true} }
  }
  write(attempts:readonly StocktakeScanAttempt[],inFlightId?:string|null):boolean {
    if (!this.storage||attempts.length>STOCKTAKE_SCAN_LIMIT) return false
    try {
      if (!attempts.length) this.storage.removeItem(this.key)
      else this.storage.setItem(this.key,JSON.stringify(attempts.map(attempt=>({
        code:attempt.code,requestId:attempt.requestId,origin:attempt.origin,
        // A refresh cannot know whether the in-flight POST committed.
        previouslyUnknown:attempt.previouslyUnknown===true||attempt.requestId===inFlightId,
      }))))
      return true
    } catch { return false }
  }
}

export function stocktakeTabJournal(sessionId:string,source:'warehouse'|'boutique'):StocktakeScanJournal {
  let storage:SessionStoragePort|null=null
  try { storage=window.sessionStorage } catch { /* manual and online scan still work */ }
  return new StocktakeScanJournal(storage,sessionId,source)
}
