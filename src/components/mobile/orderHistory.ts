import {useEffect,useRef} from 'react'
import type {OrderPanel} from '../../app/types'
import {smallScreen} from './workspaceMemory'

type Entry={actor:number;channel:string;panel:OrderPanel;step?:number;detail?:number|null}
const entry=():Entry|undefined=>history.state?.ordersMobile
function write(data:Entry,push:boolean){
  const state={...history.state,ordersMobile:data}
  if(push)history.pushState(state,'',location.href)
  else history.replaceState(state,'',location.href)
}
export function useOrderHistory(uid:number,active:boolean,wholesale:boolean,panel:OrderPanel,go:(v:OrderPanel)=>void){
  const channel=wholesale?'wholesale':'retail'
  const last=useRef('')
  useEffect(()=>{
    if(!uid||!active||!smallScreen()){last.current='';return}
    const list=wholesale?'wholesale-list':'list',create=wholesale?'wholesale-create':'create'
    const current=entry()
    const same=current?.actor===uid&&current.channel===channel
    if(panel===create||panel===list){
      if(!same||current.panel!==panel){
        write({actor:uid,channel,panel},same&&last.current===list&&panel===create)
      }
    }
    last.current=panel
    function back(){
      const e=entry()
      if(!e||e.actor!==uid||e.channel!==channel)return
      if(e.panel===list||e.panel===create)go(e.panel)
    }
    window.addEventListener('popstate',back)
    return ()=>window.removeEventListener('popstate',back)
  },[uid,active,channel,wholesale,panel,go])
}
export function setHistoryStep(step:number,previous:number){
  const e=entry()
  if(!smallScreen()||!e||!e.panel.endsWith('create')||step===previous)return
  if(!e.step)write({...e,step:previous},false)
  write({...e,step},step>previous)
}
export function useStepBack(setStep:(v:number)=>void){
  useEffect(()=>{
    if(!smallScreen())return
    const back=()=>{
      const e=entry()
      if(e?.panel.endsWith('create')&&e.step&&[1,2,3,4].includes(e.step))setStep(e.step)
    }
    window.addEventListener('popstate',back)
    return ()=>window.removeEventListener('popstate',back)
  },[setStep])
}
export function setHistoryDetail(id:number|null){
  const e=entry()
  if(e?.panel.endsWith('list')&&smallScreen())write({...e,detail:id},!!id)
}
export function currentDetail(uid?:number){
  const e=typeof window==='undefined'?null:entry()
  return uid&&e?.actor===uid&&e.panel.endsWith('list')?e.detail||null:null
}
