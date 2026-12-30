import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react'
import { normalizeWarehouseBarcodeInput } from '../../../shared/barcode-hid.ts'
import { variantIdFromSkuBarcode } from '../../../shared/barcode-sku.ts'

export const replaceLabel = 'Старая этикетка. Распечатайте штрихкод товара или выберите его вручную.'
export function isOldLabel(raw:string) {
  const value=normalizeWarehouseBarcodeInput(raw)
  return !!value && variantIdFromSkuBarcode(value)===null
}

// Keyboard wedge. Capture a label before the browser's number input can eat
// its digits or treat the final Enter as an action. Never take focus from edits.
export function useWarehouseScanner(
  area: RefObject<HTMLElement|null>, active:boolean, onScan:(value:string)=>void, context:string
) {
  const listener=useRef(onScan)
  useLayoutEffect(()=>{listener.current=onScan})
  useEffect(()=>{
    if (!active) return
    let buffer='',last=0
    let edit:{field:HTMLInputElement;value:string;start:number;end:number}|null=null
    let endedAt=0
    const reset=()=>{buffer='';last=0;edit=null}
    function read(event:KeyboardEvent) {
      const root=area.current, target=event.target
      if(!root || !(target instanceof HTMLElement) || event.isComposing || event.ctrlKey ||
        event.altKey || event.metaKey || event.defaultPrevented || document.hidden) return reset()
      if(event.key==='Shift'||event.key==='CapsLock')return
      const numeric=target instanceof HTMLInputElement && (target.type==='number'||target.inputMode==='numeric')
      if(target!==document.body && !root.contains(target) && !root.closest('.stocktake-reused-operations, #inventory, .clothing-source-picker')?.contains(target))return reset()
      const now=performance.now()
      if(now-last>250)reset()
      if(target.matches('textarea,select')||target.isContentEditable)return reset()
      const textField=target instanceof HTMLInputElement && !numeric && ['text','search'].includes(target.type)
      // The explicit barcode field handles manual entry and scanners itself.
      if(textField&&target.closest('.wh-entry,.stock-overview-scan-form,[data-order-search]'))return reset()
      if(!buffer) {
        if((event.key==='Enter'||event.key==='Tab')&&endedAt&&now-endedAt<60){
          event.preventDefault();event.stopPropagation();return
        }
        if(!/^[oOщЩъЪ\]]$/.test(event.key)||!root.getClientRects().length)return
        if(document.querySelector('dialog[open], [aria-modal="true"]:not([hidden])'))return
        if(textField&&target.selectionStart!==null&&target.selectionEnd!==null)
          edit={field:target,value:target.value,start:target.selectionStart,end:target.selectionEnd}
      }
      // Never consume ordinary typing in a search field or comment. Only roll
      // back the scanner's own characters on a complete checksummed label.
      if(edit) {
        const {field,value,start,end}=edit
        if(field!==target||field.value!==value.slice(0,start)+buffer+value.slice(end))return reset()
        if(event.key.length===1&&buffer.length<32){
          buffer+=event.key;last=now
          return
        }
        if(!['Enter','Tab'].includes(event.key)||!normalizeWarehouseBarcodeInput(buffer))return reset()
        field.setRangeText(value.slice(start,end),start,start+buffer.length,'select')
        field.dispatchEvent(new Event('input',{bubbles:true}))
      }
      const end=event.key==='Enter'||event.key==='Tab'
      if(!end && event.key.length!==1)return reset()
      event.preventDefault()
      event.stopPropagation()
      last=now
      if(end){
        endedAt=now
        const raw=buffer
        reset()
        listener.current(raw)
      } else if(buffer.length<40)buffer+=event.key
    }
    window.addEventListener('keydown',read,true)
    window.addEventListener('blur',reset)
    return ()=>{window.removeEventListener('keydown',read,true);window.removeEventListener('blur',reset)}
  },[area,active,context])
}
