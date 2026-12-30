import {scanSignal} from '../inventory/scanSignal'
import {lazy,Suspense,useEffect,useRef,useState} from 'react'
import {useWarehouseScanner} from '../inventory/useWarehouseScanner'
import {StocktakeCameraScanGate} from '../inventory/stocktakeCameraScanGate'
import {normalizeWarehouseBarcodeInput} from '../../../shared/barcode-hid'
import './orderScanSearch.css'

const Camera=lazy(()=>import('../inventory/views/WarehouseBarcodeCamera').then(m=>({default:m.WarehouseBarcodeCamera})))
export type ScanFeedback={message:string;added:boolean;review?:boolean;id?:number;quantity?:number;price?:number}
type Props={
  source:string;query:string;count:number;enabled:boolean;pending:boolean
  undo:(feedback:ScanFeedback)=>(()=>void)|undefined
  onQuery:(text:string)=>void
  onScan:(raw:string)=>ScanFeedback
}
export function OrderScanSearch({source,query,count,enabled,pending,undo,onQuery,onScan}:Props){
  const root=useRef<HTMLDivElement>(null)
  const gate=useRef(new StocktakeCameraScanGate())
  const [camera,setCamera]=useState(false)
  const [feedback,setFeedback]=useState<ScanFeedback|null>(null)
  const [input,setInput]=useState(query)
  useEffect(()=>setInput(query),[query])
  useEffect(()=>{gate.current.reset();setFeedback(null);setCamera(false)},[source])
  useEffect(()=>{if(!enabled||pending)setCamera(false)},[enabled,pending])
  useEffect(()=>{
    if(!camera)return
    const stop=()=>{if(document.hidden)setCamera(false)}
    document.addEventListener('visibilitychange',stop)
    return ()=>document.removeEventListener('visibilitychange',stop)
  },[camera])
  function read(raw:string){
    if(!enabled||!root.current?.getClientRects().length)return false
    setInput('')
    if(pending){scanSignal(false);setInput(query);setFeedback({added:false,message:'Завершите выбор текущей позиции.'});return false}
    onQuery('')
    const result=onScan(raw)
    scanSignal(result.added)
    setFeedback(result)
    if(result.review)setCamera(false)
    return result.added
  }
  useWarehouseScanner(root,enabled&&!camera,read,source)
  const reverse=feedback?.added&&!pending&&enabled?undo(feedback):undefined
  const status=feedback?<div className={'sale-scan-note'+(feedback.added?' is-added':'')} role="status">
    <span>{feedback.message}</span>
    {reverse&&<button type="button" className="clothing-source-link" onClick={()=>{reverse();setFeedback(null)}}>Отменить +1</button>}
  </div>:null
  return <div className="sale-scan-search" ref={root}>
    <div className="clothing-source-search">
      <label className="clothing-source-search-label" data-order-search="">
        <span className="clothing-source-search-icon" aria-hidden="true">⌕</span>
        <input type="search" aria-label="Поиск модели" placeholder="Модель или штрихкод" autoComplete="off" value={input}
          onFocus={event=>event.currentTarget.select()}
          onChange={event=>{
            const v=event.target.value
            setInput(v);setFeedback(null)
            // Do not collapse an open size/price form while a scanner types.
            if(v && (/^(?:\]C?0?|ЪС?0?|(?:\]C0|ЪС0)?(?:OC[STU]?1?(?:-.*)?|ЩС[ЫЕГ]?1?(?:-.*)?|O|Щ))$/i.test(v)||normalizeWarehouseBarcodeInput(v))){
              if(!pending&&!v.includes('-')&&v.length<4)onQuery(v)
              return
            }
            onQuery(v)
          }}
          onKeyDown={event=>{
            if(!['Enter','Tab'].includes(event.key)||event.nativeEvent.isComposing)return
            const raw=event.currentTarget.value
            if(!normalizeWarehouseBarcodeInput(raw)&&!/(?:OC[STU]1|ЩС[ЫЕГ]1)-/i.test(raw))return
            event.preventDefault()
            if(!event.repeat)read(raw)
          }}/>
      </label>
      <small>{count} моделей</small>
      <button type="button" className="sale-camera" aria-label="Сканировать штрихкод" title="Сканировать штрихкод"
        aria-expanded={camera} disabled={!enabled||pending} onClick={()=>{setFeedback(null);setCamera(v=>!v)}}>
        <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 8V5a2 2 0 0 1 2-2h3m8 0h3a2 2 0 0 1 2 2v3M3 16v3a2 2 0 0 0 2 2h3m8 0h3a2 2 0 0 0 2-2v-3M6 8v8m4-8v8m3-8v8m5-8v8"/>
        </svg><span>Сканировать</span>
      </button>
    </div>
    {camera?<Suspense fallback={<small>Открываю камеру…</small>}>
      <Camera title={'В заказ · '+source} gate={gate.current} onRead={read} onClose={()=>setCamera(false)} feedback={status}/>
    </Suspense>:status}
  </div>
}
