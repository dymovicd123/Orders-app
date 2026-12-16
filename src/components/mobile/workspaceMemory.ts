import {useEffect, useLayoutEffect, useRef, useState} from 'react'
import type {EditorDraft,OrderRecord} from '../../app/types'

const prefix='orders.mobile.v2.'
const ttl=12*60*60*1000
export const smallScreen=()=>typeof window!=='undefined' && window.matchMedia?.('(max-width:820px)').matches
export const memoryKey=(uid:number, area:string)=>prefix+uid+'.'+area
type Envelope<T>={at:number;value:T}
export function recall<T>(id:string):Envelope<T>|null {
  if (!smallScreen()) return null
  for(const source of ['localStorage','sessionStorage'] as const) {
    try {
      const storage=window[source]
      const row=JSON.parse(storage.getItem(id)||'null')
      if (!row) continue
      if(Number.isFinite(row.at)&&row.at<=Date.now()&&row.at+ttl>Date.now()) return row
      storage.removeItem(id)
    } catch { /* Storage can be disabled. */ }
  }
  return null
}
export function forget(id:string) {
  for(const source of ['localStorage','sessionStorage'] as const) {
    try {window[source].removeItem(id)} catch { /* Already unavailable */ }
  }
}
export function remember<T>(id:string,value:T){
  if(!smallScreen()) return false
  for(const source of ['localStorage','sessionStorage'] as const) {
    try {
      window[source].setItem(id,JSON.stringify({at:Date.now(),value}))
      return true
    } catch { /* Try tab storage before falling back to live state. */ }
  }
  return false
}
export function cleanMemory(logout=false){
  for(const source of ['localStorage','sessionStorage'] as const){
    try {
      const storage=window[source]
      for(const k of Object.keys(storage)){
        if(!k.startsWith(prefix)&&!k.startsWith('orders.mobile.draft.v1.'))continue
        try {const t=JSON.parse(storage.getItem(k)||'null')?.at
          if(logout||!Number.isFinite(t)||t+ttl<=Date.now())storage.removeItem(k)
        } catch {storage.removeItem(k)}
      }
    } catch { /* Private browser */ }
  }
}

// Keep edits separate from creates. A server change invalidates the offer to resume.
type EditCopy={base:string;draft:EditorDraft}
export function useEditCopy(uid:number,order:OrderRecord|null,draft:EditorDraft|null,
                            baseline:EditorDraft|null,enabled:boolean){
  const key=uid&&order?memoryKey(uid,'edit.'+(order.sales_channel||'retail')+'.'+order.id):''
  const signature=enabled&&baseline?JSON.stringify([order?.external_id,order?.shipping_status,order?.order_status,order?.received_amount,order?.committed_return_count,order?.committed_exchange_count,baseline]):''
  const [offer,setOffer]=useState<EditCopy|null>(null)
  const old=useRef('')
  useEffect(()=>{
    if(!enabled||!key||!signature||!smallScreen())return
    const saved=recall<EditCopy>(key)?.value
    setOffer(saved?.base===signature&&Array.isArray(saved.draft?.items)&&Array.isArray(saved.draft.payments)?saved:null)
    if(saved&&saved.base!==signature)forget(key)
    old.current=signature
  },[key,enabled,signature])
  useEffect(()=>{
    if(!enabled||!draft||!key||!signature||old.current!==signature)return
    if(JSON.stringify(draft)!==JSON.stringify(baseline)){
      remember<EditCopy>(key,{base:signature,draft})
      setOffer(null)
    }
  },[key,enabled,draft,signature])
  return {offer:offer?.base===signature?offer:null,discard:()=>{if(key)forget(key);setOffer(null)}}
}

export function useWorkspacePosition(uid:number|undefined,screen:string){
  const positions=useRef(new Map<string,number>())
  useLayoutEffect(()=>{
    if(!uid||!smallScreen())return
    const k=uid+'.'+screen
    let y=positions.current.get(k)??0
    let done=false
    const capture=()=>{if(done)y=window.scrollY}
    let timer=0
    const id=requestAnimationFrame(()=>{
      timer=requestAnimationFrame(()=>{
        window.scrollTo({top:y,behavior:'instant'})
        done=true
      })
    })
    window.addEventListener('scroll',capture,{passive:true})
    return ()=>{
      positions.current.set(k,y)
      window.removeEventListener('scroll',capture)
      cancelAnimationFrame(id);cancelAnimationFrame(timer)
    }
  },[screen,uid])
}
