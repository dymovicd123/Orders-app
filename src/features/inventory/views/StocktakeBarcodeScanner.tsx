import { scanSignal } from '../scanSignal'
import { CountedItems } from './CountedItems'
import { isOldLabel, replaceLabel, useWarehouseScanner } from '../useWarehouseScanner'
import './warehouseScan.css'
import { useEffect, useRef, useState } from 'react'
import type { InventoryStocktakeSession } from '../../../../shared/api-contracts.ts'
import { normalizeWarehouseBarcodeInput } from '../../../../shared/barcode-hid.ts'
import { retryStocktakeScan, UnknownStocktakeScanOutcome } from '../stocktakeScanTransport'
import { stocktakeTabJournal, STOCKTAKE_SCAN_LIMIT, type StocktakeScanAttempt, type StocktakeScanJournal } from '../stocktakeScanJournal'
import { StocktakeCameraScanGate } from '../stocktakeCameraScanGate'
import { WarehouseBarcodeCamera } from './WarehouseBarcodeCamera'
import './stocktakeBarcodeScanner.css'

export type StocktakeScanResponse = {
  ok: boolean
  duplicate?: boolean
  scanType?: 'sku' | 'unit'
  variantId?: number
  itemId?: number
  productName?: string
  variantLabel?: string
  countedQuantity?: number | null
  resolution?: 'recorded' | 'discarded'
  sessionActive?: boolean
  addedItem?: InventoryStocktakeSession['items'][number]
  message?: string
}

type ScanAttempt = StocktakeScanAttempt

export function StocktakeBarcodeScanner({
  sessionId, source, disabled, onScanned, onPendingChange, items, facts, correct,
}: {
  items?: InventoryStocktakeSession['items']
  facts?: Record<string,string>
  correct?: (itemId:number, value:string)=>void
  sessionId: string
  source: 'warehouse' | 'boutique'
  disabled: boolean
  onScanned: (result: StocktakeScanResponse) => Promise<void> | void
  onPendingChange?: (pending: boolean) => void
}) {
  const area=useRef<HTMLElement>(null)
  const [recent,setRecent]=useState<{id:number;count:number;previous:string}|null>(null)
  const current=useRef({items,facts})
  current.current={items,facts}
  const inputRef = useRef<HTMLInputElement>(null)
  const gateRef = useRef(new StocktakeCameraScanGate())
  const queueRef = useRef<ScanAttempt[]>([])
  const journalRef=useRef<StocktakeScanJournal|null>(null)
  const inFlightIdRef=useRef<string|null>(null)
  const generationRef=useRef(0)
  const busyRef = useRef(false)
  const pausedRef = useRef(false)
  const activeRef = useRef(true)
  const initialTotalRef = useRef<Promise<void>>(Promise.resolve())
  const disabledRef = useRef(disabled)
  const onScannedRef = useRef(onScanned)
  const onPendingRef = useRef(onPendingChange)
  const [cameraOpen, setCameraOpen] = useState(false)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [retryPending, setRetryPending] = useState(false)
  const [confirmResolution,setConfirmResolution]=useState(false)
  const [pendingCount,setPendingCount]=useState(0)
  const [journalWarning,setJournalWarning]=useState(false)
  const [total, setTotal] = useState<number | null>(null)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  disabledRef.current = disabled
  onScannedRef.current = onScanned
  onPendingRef.current = onPendingChange

  const [missed,setMissed]=useState(0)
  const damaged=useRef(false)
  function persistQueue() {
    const saved=journalRef.current?.write(queueRef.current,inFlightIdRef.current)
    if (activeRef.current) {
      setPendingCount(queueRef.current.length)
      setJournalWarning(!saved)
    }
    return Boolean(saved)
  }

  useEffect(() => {
    const generation=++generationRef.current
    activeRef.current = true
    gateRef.current.reset();setRecent(null)
    journalRef.current=stocktakeTabJournal(sessionId,source)
    const restored=journalRef.current.read()
    damaged.current=restored.warning
    setMissed(0)
    queueRef.current=restored.attempts
    inFlightIdRef.current=null
    busyRef.current=false
    pausedRef.current=queueRef.current.length>0
    setPendingCount(queueRef.current.length)
    setJournalWarning(restored.warning)
    setBusy(false)
    setRetryPending(pausedRef.current)
    setConfirmResolution(false);setConfirmDiscard(false)
    onPendingRef.current?.(pausedRef.current)
    setCameraOpen(false)
    setCode('')
    setTotal(null)
    setNotice('')
    setError(pausedRef.current?'Есть незавершённые сканы. Проверьте их перед продолжением.':'')
    initialTotalRef.current = fetch('/api/inventory/stocktakes/' + encodeURIComponent(sessionId) + '/scans', {
      method: 'GET', credentials: 'same-origin', cache: 'no-store',
      signal: typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(8000) : undefined,
    }).then(async response => {
      const result = await response.json() as { ok: boolean; total?: number; message?: string }
      if (!response.ok || !result.ok) throw new Error(result.message || 'Быстрый подсчёт недоступен.')
      if (activeRef.current && generation===generationRef.current) setTotal(Number(result.total || 0))
    }).catch(cause => {
      if (activeRef.current && generation===generationRef.current && !pausedRef.current) setError(cause instanceof Error ? cause.message : 'Не удалось проверить историю сканов.')
    })
    return () => {
      activeRef.current = false
      generationRef.current++
      // Journal was written before POST/capture; never clear it on unmount.
      onPendingRef.current?.(false)
    }
  }, [sessionId,source])

  async function drainQueue() {
    if (!queueRef.current.length || busyRef.current || disabledRef.current || pausedRef.current) return
    const generation=generationRef.current
    const stillActive=()=>activeRef.current&&generationRef.current===generation
    busyRef.current = true
    onPendingRef.current?.(true)
    if (activeRef.current) setBusy(true)
    try {
      // Wait for the initial snapshot before processing the first scan.
      await initialTotalRef.current
      while (queueRef.current.length && !disabledRef.current && stillActive()) {
        const attempt = queueRef.current[0]!
        inFlightIdRef.current=attempt.requestId
        if(!persistQueue()){
          pausedRef.current=true;setRetryPending(true);scanSignal(false)
          setError('Очередь не сохранена. Освободите место и повторите проверку.')
          break
        }
        let committedOrRejected=false
        try {
          const send = async () => {
            if (!stillActive()) throw new UnknownStocktakeScanOutcome()
            let response: Response
            let result: StocktakeScanResponse & { message?: string; code?: string }
            try {
              response = await fetch('/api/inventory/stocktakes/' + encodeURIComponent(sessionId) + '/scans', {
              method: 'POST', credentials: 'same-origin',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ code: attempt.code, requestId: attempt.requestId }),
              signal: typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(12000) : undefined,
              })
              result = await response.json()
            } catch { throw new UnknownStocktakeScanOutcome() }
            if (!result || typeof result.ok !== 'boolean') throw new UnknownStocktakeScanOutcome()
            if (response.status >= 500 && result.code !== 'scan_schema_missing') throw new UnknownStocktakeScanOutcome()
            if (!response.ok || !result.ok) throw new Error(result.message || 'Штрихкод не удалось учесть.')
            return result
          }
          // Keep one logical request ID for all transport retries.
          const result = await retryStocktakeScan(send, attempt.previouslyUnknown)
          if (!stillActive()) break
          scanSignal(true)
          committedOrRejected=true
          if (result.duplicate) {
            // A network retry may return a saved new item after the first HTTP
            // response was lost. Reconcile UI without incrementing scan total.
            if (result.addedItem || Number.isSafeInteger(result.countedQuantity)) await onScannedRef.current(result)
            if (!stillActive()) break
            setNotice('Скан подтверждён. Повторного начисления нет.')
            // A lost-response replay may have added one server-side scan before
            // we saw the original response; read the authoritative total.
            try {
              const response = await fetch('/api/inventory/stocktakes/' + encodeURIComponent(sessionId) + '/scans', {
                method: 'GET', credentials: 'same-origin', cache: 'no-store', signal: typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(8000) : undefined,
              })
              const snapshot = await response.json() as {ok: boolean; total?: number}
              if (stillActive() && response.ok && snapshot.ok) setTotal(Number(snapshot.total || 0))
            } catch { if (stillActive()) setTotal(null) }
          } else {
            const id=Number(result.itemId)
            const row=result.addedItem||current.current.items?.find(item=>Number(item.id)===id)
            const previous=current.current.facts?.[String(id)]??''
            const count=Number(result.countedQuantity)
            await onScannedRef.current(result)
            if (!stillActive()) break
            setRecent(row && count===Number(previous)+1 && row.status!=='recount_required' ? {id,count,previous} : null)
            setTotal(count => count === null ? null : count + 1)
            setNotice([result.productName||row?.productName||'Товар',row?.color,row?.size&&'Размер '+row.size,
              row?.gender,...[row?.material,row?.length].filter(v=>v&&v!=='СТАНДАРТ')].filter(Boolean).join(' · ') +
              ' · +1 · учтено ' + (result.countedQuantity ?? '—') + ' шт.')
            if (attempt.origin === 'camera' && typeof navigator.vibrate === 'function') navigator.vibrate(40)
          }
          setError('')
        } catch (cause) {
          if (stillActive()) {
            scanSignal(false)
            if (!committedOrRejected && cause instanceof UnknownStocktakeScanOutcome) {
              // Preserve the original ID and pause subsequent scans. Re-scanning
              // a shared SKU with a different ID could count the same piece twice.
              queueRef.current[0]={...attempt, previouslyUnknown:true}
              inFlightIdRef.current=null
              persistQueue()
              pausedRef.current = true
              setRetryPending(true)
              setCameraOpen(false)
              setError('Нет подтверждения скана. Нажмите «Повторить проверку». Повторный ввод этой вещи не нужен.')
              setNotice('')
              break
            }
            if(!committedOrRejected)setMissed(n=>n+1)
            committedOrRejected=true
            setError(cause instanceof Error ? cause.message : 'Ошибка сканирования. Проверьте позицию.')
            setNotice('')
            // Known rejection must be visible; leave later captures for explicit resume.
            if (queueRef.current.length>1) {
              pausedRef.current=true;setRetryPending(true);setCameraOpen(false)
            }
          }
        } finally {
          if (stillActive() && committedOrRejected) {
            if (queueRef.current[0]?.requestId===attempt.requestId) queueRef.current.shift()
            inFlightIdRef.current=null
            persistQueue()
          }
        }
        if (pausedRef.current) break
      }
    } finally {
      if (stillActive()) {
        busyRef.current = false
        if (queueRef.current.length === 0) onPendingRef.current?.(false)
        setBusy(false)
        if (queueRef.current.length && !disabledRef.current && !pausedRef.current) void drainQueue()
      }
    }
  }

  function enqueue(raw: string, origin: ScanAttempt['origin']) {
    if (!raw.trim()) return false
    setRecent(null);setNotice('')
    if(isOldLabel(raw)){setError(replaceLabel);return false}
    const value = normalizeWarehouseBarcodeInput(raw)
    if(damaged.current){setError('Проверьте сохранение в браузере перед сканированием.');return false}
    if (pausedRef.current && (origin==='camera'||confirmResolution||confirmDiscard)) {
      setError('Сначала повторите проверку предыдущего скана.')
      return false
    }
    if (disabledRef.current) {
      setError('Дождитесь сохранения введённого количества, затем повторите скан.')
      return false
    }
    if (!value) {
      setError('Штрихкод не распознан. Проверьте этикетку и повторите скан.')
      return false
    }
    if (origin === 'camera' && (busyRef.current || queueRef.current.length)) return false
    if (queueRef.current.length >= STOCKTAKE_SCAN_LIMIT) {
      setError('Очередь сканов заполнена. Дождитесь обработки уже считанных товаров.')
      return false
    }
    queueRef.current.push({ code: value, requestId: crypto.randomUUID(), origin })
    if(!persistQueue()){
      queueRef.current.pop()
      setPendingCount(queueRef.current.length)
      setError('Скан не принят. Нет места для сохранения очереди.')
      return false
    }
    onPendingRef.current?.(true)
    setCode('')
    if(!pausedRef.current)setError('')
    void drainQueue()
    return true
  }

  useEffect(() => {
    if (!disabled) void drainQueue()
  }, [disabled])

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (!busyRef.current && !queueRef.current.length) return
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [])


  useEffect(() => {
    // A USB HID scanner types into the focused input. Focus once on desktop;
    // do not summon the phone's virtual keyboard or steal focus from count edits.
    if (window.matchMedia('(pointer:fine)').matches) {
      inputRef.current?.focus({ preventScroll: true })
    }
  }, [sessionId])

  const [confirmDiscard,setConfirmDiscard]=useState(false)
  function discardUnsent() {
    if (busyRef.current)return
    setConfirmDiscard(false)
    queueRef.current=queueRef.current.filter(attempt=>attempt.previouslyUnknown===true)
    persistQueue()
    if (!queueRef.current.length) {
      pausedRef.current=false;setRetryPending(false)
      onPendingRef.current?.(false);setError('Неотправленные сканы удалены.')
    } else setError('Неотправленные сканы удалены. Проверьте неподтверждённый скан.')
  }

  async function resolvePendingScan() {
    const attempt=queueRef.current[0]
    if (!attempt?.previouslyUnknown || busyRef.current || disabledRef.current) return
    const generation=generationRef.current
    const stillActive=()=>activeRef.current&&generation===generationRef.current
    busyRef.current=true;setBusy(true);setConfirmResolution(false);setError('');setNotice('')
    try {
      const response=await fetch('/api/inventory/stocktakes/'+encodeURIComponent(sessionId)+'/scans',{
        method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({action:'resolve',code:attempt.code,requestId:attempt.requestId}),
        signal:typeof AbortSignal.timeout==='function'?AbortSignal.timeout(12000):undefined,
      })
      const result=await response.json() as StocktakeScanResponse
      if(!stillActive())return
      if(!response.ok||!result?.ok||!['recorded','discarded'].includes(result.resolution||''))
        throw new Error(result?.message||'Не удалось подтвердить результат. Повторите проверку.')
      if(result.resolution==='recorded'&&result.sessionActive!==false) {
        // Apply the actual row snapshot, including an explicit recount status.
        if(!result.addedItem)throw new Error('Скан учтён, но не удалось загрузить позицию. Повторите проверку.')
        await onScannedRef.current(result)
      }
      if(!stillActive())return
      if(queueRef.current[0]?.requestId===attempt.requestId)queueRef.current.shift()
      persistQueue()
      pausedRef.current=queueRef.current.length>0
      setRetryPending(pausedRef.current)
      if(!pausedRef.current)onPendingRef.current?.(false)
      setNotice(result.sessionActive===false?'Ревизия уже закрыта. Результат скана проверен.':
        result.resolution==='recorded'?'Скан был учтён. Повторного начисления нет.':
        (result.variantLabel||result.productName||attempt.code)+' · скан не учтён и отменён. Если вещь есть в наличии, укажите количество вручную.')
      // Scan event total is authoritative, particularly after a lost response.
      try {
        const snapshot=await fetch('/api/inventory/stocktakes/'+encodeURIComponent(sessionId)+'/scans',{
          method:'GET',credentials:'same-origin',cache:'no-store',
          signal:typeof AbortSignal.timeout==='function'?AbortSignal.timeout(8000):undefined,
        })
        const data=await snapshot.json() as {ok:boolean;total?:number}
        if(stillActive())setTotal(snapshot.ok&&data.ok?Number(data.total||0):null)
      }catch{if(stillActive())setTotal(null)}
    } catch(cause) {
      if(stillActive())setError(cause instanceof Error?cause.message:'Не удалось проверить скан. Повторите проверку.')
    } finally {
      if(stillActive()){
        busyRef.current=false;setBusy(false)
        if(queueRef.current.length&&!pausedRef.current&&!disabledRef.current)void drainQueue()
      }
    }
  }

  function submitInput(raw: string) {
    if (!raw.trim())return
    if (enqueue(raw,'usb')) {
      // Clear at the DOM boundary as well: some scanners emit CR+LF,
      // which can otherwise submit the just-accepted value twice.
      if (inputRef.current) inputRef.current.value = ''
    } else {scanSignal(false);setMissed(n=>n+1);inputRef.current?.select()}
  }

  useWarehouseScanner(area,!cameraOpen,submitInput,sessionId)
  const recentCount=recent?facts?.[String(recent.id)]:undefined
  useEffect(()=>{
    if(recent&&recentCount!==String(recent.count)){setNotice('');setRecent(null)}
  },[recent,recentCount])
  const undo=recent&&correct&&!disabled&&!pendingCount&&!busy&&!retryPending&&facts?.[String(recent.id)]===String(recent.count)
    ? <button type="button" className="secondary compact" onClick={()=>{
        if(queueRef.current.length||busyRef.current||disabledRef.current)return
        setRecent(null);setNotice('Последний скан отменён в подсчёте.')
        correct(recent.id,recent.previous)
      }}>Отменить +1</button> : null
  const rows = (items || []).flatMap(row=>{
    const value=facts?.[String(row.id)]
    if (value===undefined || value==='') return []
    const locked=row.status==='recount_required'
    return [{id:String(row.id),name:row.productName,quantity:Number(value),locked,
      details:[row.color,row.size&&'Размер '+row.size,row.category==='child'&&'Детский',row.gender,
        row.material,row.length].filter(v=>v&&v!=='СТАНДАРТ').join(' · '),
      warning:locked?'Нужен повторный подсчёт':undefined}]
  })
  const pieces=rows.reduce((sum,item)=>sum+item.quantity,0)
  const batch = (expanded=false) => rows.length ? <CountedItems rows={rows} absolute expanded={expanded}
    recentId={recent && recentCount===String(recent.count)?String(recent.id):undefined} undo={undo}
    disabled={disabled||busy||retryPending||!!pendingCount||!correct}
    onChange={(id,value)=>{
      if(queueRef.current.length||busyRef.current||disabledRef.current||!correct)return
      setRecent(null);setNotice('')
      correct(Number(id),value)
    }}/> : null
  return <section ref={area} className="stocktake-barcode-scanner wh-scan" aria-label="Подсчёт по штрихкоду">
    <div className="wh-line"><strong>Считать по штрихкоду</strong>
      <span>{facts?'Учтено · '+pieces+' шт.':total===null?'':'Сканов: '+total}</span>
    </div>
    <form onSubmit={event => { event.preventDefault(); submitInput(inputRef.current?.value ?? code) }}
      className="stocktake-barcode-form wh-entry">
      <input ref={inputRef} type="text" autoComplete="off" spellCheck={false}
        aria-label="Штрихкод товара"
        placeholder="Сканер или ввод кода"
        value={code} onChange={event => setCode(event.target.value)}
        onKeyDown={event => {
          if (event.key === 'Enter' && event.repeat) {event.preventDefault();return}
          if ((event.key === 'Enter' || event.key === 'Tab') && !event.nativeEvent.isComposing &&
              normalizeWarehouseBarcodeInput(event.currentTarget.value)) {
            event.preventDefault()
            submitInput(event.currentTarget.value)
          }
        }}
        disabled={disabled || confirmResolution}/>
      {code.trim()&&<button type="submit" className="secondary compact" disabled={disabled || confirmResolution}>Учесть +1</button>}
      <button type="button" className="secondary compact stocktake-camera-toggle"
        disabled={disabled || retryPending} aria-expanded={cameraOpen}
        onClick={() => {if(!cameraOpen){setError('')}setCameraOpen(open => !open)}}>
        {cameraOpen ? 'Закрыть камеру' : 'Открыть камеру'}
      </button>
    </form>
    {missed>0&&<div className="stocktake-barcode-error" role="alert">Не учтено сканов: {missed}. Сверьте список.
      <button type="button" className="secondary compact" onClick={()=>setMissed(0)}>Проверено</button></div>}
    {pendingCount>0 ? <small role="status">Ожидают подтверждения: {pendingCount}</small>:null}
    {journalWarning?<small role="alert">Не удалось сохранить очередь в этой вкладке. Не перезагружайте страницу до обработки сканов.</small>:null}
    {retryPending ? <button className="secondary compact" type="button" disabled={disabled || busy || confirmResolution}
      onClick={() => {
        pausedRef.current = false
        setConfirmDiscard(false)
        setRetryPending(false)
        setConfirmResolution(false)
        setError('')
        void drainQueue()
        if (window.matchMedia('(pointer:fine)').matches) window.requestAnimationFrame(()=>inputRef.current?.focus())
      }}>Повторить проверку</button> : null}
    {retryPending && queueRef.current[0]?.previouslyUnknown ? <div className="stocktake-scan-resolution">
      {confirmResolution ? <>
        <small>Учтённый скан останется в ревизии. Неучтённый будет отменён — количество можно указать вручную.</small>
        <div className="operation-scan-queue-actions">
          <button type="button" className="secondary compact" disabled={busy||disabled} onClick={()=>void resolvePendingScan()}>Проверить и завершить</button>
          <button type="button" className="secondary compact" disabled={busy} onClick={()=>setConfirmResolution(false)}>Назад</button>
        </div>
      </> : <button type="button" className="secondary compact" disabled={busy||disabled} onClick={()=>setConfirmResolution(true)}>Разрешить без повторного скана</button>}
    </div>:null}
    {retryPending && queueRef.current.some(attempt=>!attempt.previouslyUnknown) && (confirmDiscard?
      <div role="group" aria-label="Удаление сканов">
        <span>Неотправленные товары придётся отсканировать повторно.</span>
        <button type="button" className="secondary compact" disabled={busy} onClick={()=>setConfirmDiscard(false)}>Отмена</button>
        <button type="button" className="secondary compact" disabled={busy} onClick={discardUnsent}>Подтвердить удаление</button>
      </div>:<button type="button" className="secondary compact" disabled={busy} onClick={()=>setConfirmDiscard(true)}>Удалить неотправленные сканы</button>)}
    {cameraOpen ? <WarehouseBarcodeCamera gate={gateRef.current} onRead={found=>enqueue(found,'camera')}
      onClose={()=>setCameraOpen(false)} busy={busy||disabled} paused={disabled}
      title={'Ревизия · '+pieces+' шт.'} batch={batch(true)}
      feedback={<>
        {disabled && <div role="status">Сохраняю количество…</div>}
        {notice ? <div className="wh-result" role="status"><strong>{notice}</strong>{undo}</div> : null}
        {error ? <div className="stocktake-barcode-error" role="alert">{error}</div> : null}
      </>}/> : null}
    <small>Один скан — 1 шт. Вручную укажите итог вместе с вещами без этикеток.</small>
    {disabled && !cameraOpen ? <small>Пока сохраняется ручной ввод, новые сканы приостановлены.</small> : null}
    {busy && !cameraOpen ? <small>Обрабатываю сканы…</small> : null}
    {!cameraOpen && notice && (!recent || !rows.length) ? <div className="wh-result" role="status"><strong>{notice}</strong>{undo}</div> : null}
    {!cameraOpen && batch()}
    {!cameraOpen && error ? <div className="stocktake-barcode-error" role="alert">{error}</div> : null}
  </section>
}
