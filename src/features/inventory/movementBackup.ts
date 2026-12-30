import {validProgress,type BatchProgress} from './movementBatch.ts'
import type { InventoryArrivalPosition, InventoryDraft } from '../../app/types'

export type Parked = Record<string, Pick<InventoryDraft,'items'|'comment'>>
export type MovementSnapshot = {
  draft: InventoryDraft
  arrivals: InventoryArrivalPosition[]
  parked: Parked
  manual: string
  transfer: string
  pending?:BatchProgress
  sending: boolean
}

export function hasInput(draft:Pick<InventoryDraft,'items'|'comment'>, arrivals:InventoryArrivalPosition[] = []) {
  return Boolean(draft.comment || draft.items.some(i=>i.touched || (i.variantId && i.quantity>0)) ||
    arrivals.some(p=>p.productId||p.productName||p.sizes.some(s=>s.size||s.color)))
}
function validItems(value: InventoryDraft) {
  return typeof value?.comment==='string' && Array.isArray(value.items) && value.items.every(i=>
    i && typeof i.productName==='string' && Number.isSafeInteger(i.quantity) && i.quantity>=0 &&
    (!i.variantId || /^[1-9]\d*$/.test(String(i.variantId))))
}

export function readMovement(raw:string|null, allowArrival:boolean): MovementSnapshot|null {
  if(!raw)return null
  try {
    const s=JSON.parse(raw)
    const d=s.draft
    if (s.pending&&!validProgress(s.pending,d.movementType==='transfer'))return null
    if (!['transfer','arrival','manual_set','writeoff'].includes(d.movementType) ||
        (d.movementType==='arrival'&&!allowArrival) ||
        !['warehouse','boutique'].includes(d.source) ||
        d.targetSource!==(d.source==='warehouse'?'boutique':'warehouse') ||
        !validItems(d) || !Array.isArray(s.arrivals) || !s.arrivals.every((p:InventoryArrivalPosition)=>
          typeof p.id==='string' && typeof p.productName==='string' && Array.isArray(p.sizes) &&
          p.sizes.every(row=>typeof row.id==='string' && Number.isFinite(Number(row.quantity)))) ||
        !/^inventory-manual-[a-z0-9-]+$/i.test(s.manual) ||
        !/^inventory-transfer-[a-z0-9-]+$/i.test(s.transfer) ||
        typeof s.parked!=='object'||!Object.keys(s.parked).every(k=>
          k===d.movementType+':'+d.targetSource && validItems(s.parked[k])))return null
    return s
  } catch {return null}
}

export function serializeMovement(s:MovementSnapshot) {
  if(!hasInput(s.draft,s.arrivals)&&!Object.values(s.parked).some(p=>hasInput(p)))return null
  return JSON.stringify(s)
}
