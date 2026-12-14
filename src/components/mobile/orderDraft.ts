import type { EditorDraft } from '../../app/types'

const prefix='orders.mobile.draft.v1.'
const key=(user:number,wholesale:boolean)=>prefix+user+(wholesale?'.wholesale':'.retail')
export function clearDraft(user:number, wholesale:boolean) {
  try { sessionStorage.removeItem(key(user,wholesale)) } catch { /* private tab */ }
}
export function clearTabDrafts(){
  try {
    for (const id of Object.keys(sessionStorage)) if (id.startsWith(prefix)) sessionStorage.removeItem(id)
  } catch { /* storage disabled */ }
}
export function readDraft(user:number, wholesale:boolean) {
  if(!user || !window.matchMedia('(max-width:820px)').matches) return null
  try {
    const record=JSON.parse(sessionStorage.getItem(key(user,wholesale))||'null')
    const draft:EditorDraft=record?.draft
    if (!draft || draft.crmLeadId || !Array.isArray(draft.items) || !Array.isArray(draft.payments)
      || (draft.salesChannel==='wholesale')!==wholesale || Date.now()-record.at>12*3600000) {
      clearDraft(user,wholesale)
      return null
    }
    return {draft, step: [1,2,3,4].includes(record.step)?Number(record.step):1}
  } catch { return null }
}
export function saveDraft(user:number, wholesale:boolean,draft:EditorDraft,step:number) {
  if (!user || draft.crmLeadId || (draft.salesChannel==='wholesale')!==wholesale
    || !window.matchMedia('(max-width:820px)').matches) return
  if (!draft.customerName && !draft.customerPhone && !draft.city && !draft.comment && !draft.deliveryType
    && !draft.items.some(item=>item.productName) && !draft.payments.some(p=>Number(p.amount))
    && !draft.creativeChoice && !draft.deliveryExpenses?.length) {
    clearDraft(user,wholesale)
    return
  }
  try { sessionStorage.setItem(key(user,wholesale),JSON.stringify({at:Date.now(),draft,step})) } catch { /* Keep the live React state. */ }
}
