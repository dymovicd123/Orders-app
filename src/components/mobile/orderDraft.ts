import type {EditorDraft} from '../../app/types'
import {cleanMemory,forget,recall,remember,smallScreen,memoryKey} from './workspaceMemory'

const key=(user:number,wholesale:boolean,source='')=>memoryKey(user,'create.'+(wholesale?'wholesale':'retail')+(source?'.'+source:''))
const legacyKey=(user:number,wholesale:boolean)=>'orders.mobile.draft.v1.'+user+(wholesale?'.wholesale':'.retail')
type Copy={draft:EditorDraft;step:number}
export function clearDraft(user:number,wholesale:boolean,source=''){
  forget(key(user,wholesale,source))
  if(!source)forget(legacyKey(user,wholesale))
}
export function clearTabDrafts(){cleanMemory(true)}
export function readDraft(user:number,wholesale:boolean,source=''){
  if(!user||!smallScreen())return null
  const id=key(user,wholesale,source)
  let saved=recall<Copy>(id)
  if(!saved&&!source){
    try {
      const prev=JSON.parse(sessionStorage.getItem(legacyKey(user,wholesale))||'null')
      if(prev?.draft&&!('crmLeadId' in prev.draft&&prev.draft.crmLeadId)&&Date.now()-prev.at<12*3600000)
        saved={at:prev.at,value:{draft:prev.draft,step:prev.step}}
    } catch {return null}
  }
  const draft=saved?.value?.draft
  if(!draft||!saved||!Array.isArray(draft.items)||!Array.isArray(draft.payments)||
    (draft.salesChannel==='wholesale')!==wholesale)return null
  const step=saved.value.step
  return {draft,step:[1,2,3,4].includes(step)?step:1,at:saved.at}
}
export function saveDraft(user:number,wholesale:boolean,draft:EditorDraft,step:number,source=''){
  if(!user||!smallScreen()||(draft.salesChannel==='wholesale')!==wholesale)return true
  if(!draft.customerName&&!draft.customerPhone&&!draft.city&&!draft.comment&&!draft.deliveryType&&!draft.orderPaymentMethod
    &&!draft.items.some(item=>item.productName)&&!draft.payments.some(p=>Number(p.amount)||p.method)
    &&!draft.creativeChoice&&!draft.deliveryExpenses?.length){
    clearDraft(user,wholesale,source)
    return true
  }
  return remember(key(user,wholesale,source),{draft,step})
}
