import { useEffect, useRef } from 'react'

export function ModelBalances({physical,reserved,free}: {physical:string, reserved:string, free:string}) {
  return <span className="b-counts">
    <span>На месте<b>{physical}</b></span>
    <span>Резерв<b>{reserved}</b></span>
    <span>Свободно<b>{free}</b></span>
  </span>
}

export function Garment() {
  return <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinejoin="round" aria-hidden="true">
    <path d="M8 3a4 4 0 0 0 8 0l6 3-2 5-3-1v11H7V10l-3 1-2-5z"/>
  </svg>
}

function show(element?: HTMLElement | null, offset=0) {
  if (!element?.isConnected) return
  element.focus({preventScroll:true})
  element.scrollIntoView({block:'start',behavior:'instant'})
  if (offset) window.scrollBy({top:-offset,behavior:'instant'})
}

// Keep a return target in the same mounted list. A history entry carries no SKU or customer data.
export function useStockReturn(enabled:boolean, panel:string, selected:string, source:string,
  select:(key:string)=>void, overview:()=>void, closeVariant:()=>void, variantOpen:boolean) {
  const mark = useRef({node:null as HTMLElement|null, offset:0, stamp:'', key:'', source:''})
  const origin = useRef<HTMLElement|null>(null)
  const previousPanel = useRef(panel)
  const goBack = () => {
    const last = mark.current
    select('')
    requestAnimationFrame(() => {
      const target = last.node?.isConnected ? last.node :
        [...document.querySelectorAll<HTMLElement>('.b-model')].find(x=>x.dataset.key===last.key)
      if (target) show(target,last.offset)
      else document.querySelector<HTMLInputElement>('.b-find input')?.focus()
    })
  }
  useEffect(()=>{
    const prev = previousPanel.current
    previousPanel.current = panel
    if (!enabled) return
    if (prev === 'history' && panel==='overview' && selected && origin.current) {
      requestAnimationFrame(()=>show(origin.current,110))
    }
    const onPop = () => {
      const last = mark.current
      const entry = history.state?.stockB
      if (!last.stamp || entry?.stamp !== last.stamp || last.source !== source || !['overview','history'].includes(panel)) return
      if (variantOpen) closeVariant()
      if (panel==='history') overview()
      if (entry.level==='list') goBack()
      if (entry.level==='model' && !selected) {
        select(last.key)
        requestAnimationFrame(()=>show(document.querySelector('.b-back')))
      }
    }
    window.addEventListener('popstate',onPop)
    return ()=>window.removeEventListener('popstate',onPop)
  })
  return {
    open(node:HTMLElement,key:string) {
      const stamp = String(Date.now())
      mark.current = {node,offset:Math.max(0,node.getBoundingClientRect().top),stamp,key,source}
      origin.current = null
      history.replaceState({...history.state,stockB:{stamp,level:'list'}},'',location.href)
      history.pushState({...history.state,stockB:{stamp,level:'model'}},'',location.href)
      select(key)
      requestAnimationFrame(()=>show(document.querySelector('.b-back')))
    },
    fromModel() {
      const {stamp} = mark.current
      if (stamp && history.state?.stockB?.stamp===stamp && history.state.stockB.level==='model')
        history.pushState({...history.state,stockB:{stamp,level:'history'}},'',location.href)
      origin.current = document.activeElement as HTMLElement
      requestAnimationFrame(()=>show(document.querySelector('.b-history-return')))
    },
    back() {
      const entry = history.state?.stockB
      if (entry?.level==='model' && entry.stamp===mark.current.stamp) history.back()
      else goBack()
    },
    backFromHistory() {
      const entry = history.state?.stockB
      if (entry?.level==='history' && entry.stamp===mark.current.stamp) history.back()
      else overview()
    },
  }
}
