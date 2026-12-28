import { useEffect, useRef, useState } from 'react'
import { normalizeWarehouseBarcodeInput } from '../../../../shared/barcode-hid.ts'
import { WarehouseBarcodeCamera } from './WarehouseBarcodeCamera'
import { loadStockBarcode, type StockBarcodeResult, type StockBarcodeSource } from './warehouseStockBarcodeClient'
import './stockOverviewBarcodeFinder.css'

type Props = {
  source: StockBarcodeSource
  onDetails: (result: StockBarcodeResult) => void
}

export function StockOverviewBarcodeFinder({source,onDetails}: Props) {
  const [open,setOpen]=useState(false)
  const [camera,setCamera]=useState(false)
  const [code,setCode]=useState('')
  const [lastCode,setLastCode]=useState('')
  const [busy,setBusy]=useState(false)
  const [result,setResult]=useState<StockBarcodeResult|null>(null)
  const [error,setError]=useState('')
  const input=useRef<HTMLInputElement>(null)
  const request=useRef<AbortController|null>(null)

  function cancel() {
    request.current?.abort()
    request.current=null
    setBusy(false)
  }
  useEffect(()=>()=>request.current?.abort(),[])
  useEffect(()=>{
    // Source changes never reuse a result from the previous location.
    cancel(); setCamera(false); setResult(null); setError(''); setCode(''); setLastCode('')
  },[source])

  useEffect(()=>{
    if (open && !camera) input.current?.focus()
  },[open,camera])

  function search(raw: string) {
    cancel()
    setError(''); setResult(null)
    const normalized=normalizeWarehouseBarcodeInput(raw)
    if (!normalized) {
      setLastCode('')
      setError('Штрихкод не распознан. Повторите сканирование.')
      input.current?.select()
      return false
    }
    setLastCode(normalized)
    setCode('')
    const controller=new AbortController()
    request.current=controller
    setBusy(true)
    void loadStockBarcode(normalized,source,controller.signal).then(match=>{
      if (request.current===controller && !controller.signal.aborted) setResult(match)
    }).catch(cause=>{
      if (request.current===controller && !controller.signal.aborted)
        setError(cause instanceof Error?cause.message:'Не удалось найти позицию. Повторите поиск.')
    }).finally(()=>{
      if (request.current===controller) { request.current=null; setBusy(false) }
    })
    return true
  }

  function toggle() {
    if (open) {
      cancel()
      setCamera(false); setCode(''); setLastCode(''); setError(''); setResult(null)
    }
    setOpen(!open)
  }

  return <section className="stock-overview-barcode" aria-label="Поиск остатка по штрихкоду">
    <button type="button" className="secondary compact stock-overview-scan-toggle" aria-expanded={open} onClick={toggle}>
      {open?'Закрыть сканирование':'Сканировать штрихкод'}
    </button>
    {open?<div className="stock-overview-scan-panel">
      <form className="stock-overview-scan-form" onSubmit={event=>{
        event.preventDefault()
        if(code.trim())search(code)
      }}>
        <input ref={input} type="text" value={code} placeholder="Штрихкод" aria-label="Штрихкод остатка"
          autoComplete="off" autoCapitalize="characters" spellCheck={false} onChange={event=>{
            cancel(); setCode(event.target.value); setError(''); setResult(null); setLastCode('')
          }} onKeyDown={event=>{
            if(!event.nativeEvent.isComposing && (event.key==='Enter' ||
                (event.key==='Tab' && normalizeWarehouseBarcodeInput(event.currentTarget.value)))){
              event.preventDefault()
              if(event.currentTarget.value.trim())search(event.currentTarget.value)
            }
          }}/>
        <button type="submit" className="primary compact" disabled={!code.trim()}>Найти</button>
        <button type="button" className="secondary compact" onClick={()=>setCamera(true)}>Камера</button>
      </form>
      {camera?<WarehouseBarcodeCamera onRead={search} onClose={()=>setCamera(false)}/>:null}
      {busy?<p className="stock-overview-scan-status" role="status">Проверяю остаток…</p>:null}
      {error?<div className="stock-overview-scan-error" role="alert">
        <span>{error}</span>{lastCode?<button type="button" className="secondary compact" onClick={()=>search(lastCode)}>Повторить</button>:null}
      </div>:null}
      {result?<div className="stock-overview-scan-result" role="status">
        <strong>{result.productName}</strong>
        <span>{[result.color,result.size,result.gender,result.material,result.length].filter(value=>value&&value!=='СТАНДАРТ').join(' · ')}</span>
        <span className="stock-overview-scan-location">{result.source==='warehouse'?'Склад':'Бутик'} · {result.barcodeType==='sku'?'Общий код':'Индивидуальная метка'}</span>
        {result.barcodeType==='unit' && (!result.verified || (result.unitSource && result.unitSource!==source))?<small>
          {!result.verified?'Наличие этой вещи не подтверждено меткой.':result.unitSource==='warehouse'?'Метка числится на складе.':'Метка числится в бутике.'} Остаток показан по варианту.
        </small>:null}
        <div className="stock-overview-scan-balances">
          {[[ 'На месте',result.physical ],['В заказах',result.reserved],['Свободно',result.free]].map(([label,value])=>
            <div key={label}><span>{label}</span><strong>{Number(value).toLocaleString('ru-RU')}</strong></div>)}
        </div>
        <button type="button" className="secondary compact" onClick={()=>onDetails(result)}>Подробнее о позиции</button>
      </div>:null}
    </div>:null}
  </section>
}
