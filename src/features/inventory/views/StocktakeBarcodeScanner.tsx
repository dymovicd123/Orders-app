import { useEffect, useRef, useState } from 'react'
import type { InventoryStocktakeSession } from '../../../../shared/api-contracts.ts'
import { normalizeWarehouseBarcodeInput } from '../../../../shared/barcode-hid.ts'
import { retryStocktakeScan, UnknownStocktakeScanOutcome } from '../stocktakeScanTransport'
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
  countedQuantity?: number
  addedItem?: InventoryStocktakeSession['items'][number]
  message?: string
}

type ScanAttempt = { code: string; requestId: string; origin: 'camera' | 'usb' | 'manual'; previouslyUnknown?: boolean }

export function StocktakeBarcodeScanner({
  sessionId, disabled, onScanned, onPendingChange,
}: {
  sessionId: string
  source: 'warehouse' | 'boutique'
  disabled: boolean
  onScanned: (result: StocktakeScanResponse) => Promise<void> | void
  onPendingChange?: (pending: boolean) => void
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const gateRef = useRef(new StocktakeCameraScanGate())
  const queueRef = useRef<ScanAttempt[]>([])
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
  const [total, setTotal] = useState<number | null>(null)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  disabledRef.current = disabled
  onScannedRef.current = onScanned
  onPendingRef.current = onPendingChange

  useEffect(() => {
    activeRef.current = true
    gateRef.current.reset()
    queueRef.current = []
    pausedRef.current = false
    setRetryPending(false)
    setCameraOpen(false)
    setCode('')
    setTotal(null)
    setNotice('')
    setError('')
    initialTotalRef.current = fetch('/api/inventory/stocktakes/' + encodeURIComponent(sessionId) + '/scans', {
      method: 'GET', credentials: 'same-origin', cache: 'no-store',
      signal: typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(8000) : undefined,
    }).then(async response => {
      const result = await response.json() as { ok: boolean; total?: number; message?: string }
      if (!response.ok || !result.ok) throw new Error(result.message || 'Быстрый подсчёт недоступен.')
      if (activeRef.current) setTotal(Number(result.total || 0))
    }).catch(cause => {
      if (activeRef.current) setError(cause instanceof Error ? cause.message : 'Не удалось проверить историю сканов.')
    })
    return () => {
      activeRef.current = false
      queueRef.current = []
      onPendingRef.current?.(false)
    }
  }, [sessionId])

  async function drainQueue() {
    if (!queueRef.current.length || busyRef.current || disabledRef.current || pausedRef.current) return
    busyRef.current = true
    onPendingRef.current?.(true)
    if (activeRef.current) setBusy(true)
    try {
      // Wait for the initial snapshot before processing the first scan.
      await initialTotalRef.current
      while (queueRef.current.length && !disabledRef.current && activeRef.current) {
        const attempt = queueRef.current.shift()!
        try {
          const send = async () => {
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
          if (!activeRef.current) break
          if (result.duplicate) {
            // A network retry may return a saved new item after the first HTTP
            // response was lost. Reconcile UI without incrementing scan total.
            if (result.addedItem) await onScannedRef.current(result)
            setNotice('Скан подтверждён. Повторного начисления нет.')
            // A lost-response replay may have added one server-side scan before
            // we saw the original response; read the authoritative total.
            try {
              const response = await fetch('/api/inventory/stocktakes/' + encodeURIComponent(sessionId) + '/scans', {
                method: 'GET', credentials: 'same-origin', cache: 'no-store', signal: typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(8000) : undefined,
              })
              const snapshot = await response.json() as {ok: boolean; total?: number}
              if (activeRef.current && response.ok && snapshot.ok) setTotal(Number(snapshot.total || 0))
            } catch { if (activeRef.current) setTotal(null) }
          } else {
            await onScannedRef.current(result)
            setTotal(count => count === null ? null : count + 1)
            setNotice((result.productName || 'Товар') +
              ' · +1 · учтено ' + (result.countedQuantity ?? '—') + ' шт.')
            if (attempt.origin === 'camera' && typeof navigator.vibrate === 'function') navigator.vibrate(40)
          }
          setError('')
        } catch (cause) {
          if (activeRef.current) {
            if (cause instanceof UnknownStocktakeScanOutcome) {
              // Preserve the original ID and pause subsequent scans. Re-scanning
              // a shared SKU with a different ID could count the same piece twice.
              queueRef.current.unshift({...attempt, previouslyUnknown:true})
              pausedRef.current = true
              setRetryPending(true)
              setCameraOpen(false)
              setError('Нет подтверждения скана. Нажмите «Повторить проверку», не сканируйте вещь повторно и не закрывайте вкладку.')
              setNotice('')
              break
            }
            setError(cause instanceof Error ? cause.message : 'Ошибка сканирования. Проверьте позицию.')
            setNotice('')
          }
        }
      }
    } finally {
      busyRef.current = false
      if (activeRef.current) {
        if (queueRef.current.length === 0) onPendingRef.current?.(false)
        setBusy(false)
      }
      if (queueRef.current.length && !disabledRef.current && activeRef.current && !pausedRef.current) void drainQueue()
    }
  }

  function enqueue(raw: string, origin: ScanAttempt['origin']) {
    if (!raw.trim()) return false
    const value = normalizeWarehouseBarcodeInput(raw)
    if (pausedRef.current) {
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
    if (queueRef.current.length >= 24) {
      setError('Очередь сканов заполнена. Дождитесь обработки уже считанных товаров.')
      return false
    }
    queueRef.current.push({ code: value, requestId: crypto.randomUUID(), origin })
    setCode('')
    setError('')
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

  function submitInput(raw: string) {
    if (enqueue(raw,'usb')) {
      // Clear at the DOM boundary as well: some scanners emit CR+LF,
      // which can otherwise submit the just-accepted value twice.
      if (inputRef.current) inputRef.current.value = ''
    } else inputRef.current?.select()
  }

  return <section className="stocktake-barcode-scanner" aria-label="Непрерывный подсчёт по общим и индивидуальным штрихкодам">
    <div className="stocktake-barcode-title">
      <div>
        <strong>Быстрый подсчёт штрихкодами</strong>
        <span>Сканируйте или вводите фактическое количество вручную.</span>
      </div>
      <span className="stocktake-barcode-total">{total === null ? 'Сканов: —' : 'Сканов: ' + total}</span>
    </div>
    <form onSubmit={event => { event.preventDefault(); submitInput(inputRef.current?.value ?? code) }}
      className="stocktake-barcode-form">
      <input ref={inputRef} type="text" autoComplete="off" spellCheck={false}
        aria-label="Код SKU или индивидуальной метки — USB-сканер или ручной ввод"
        placeholder="Поднесите USB-сканер или введите код"
        value={code} onChange={event => setCode(event.target.value)}
        onKeyDown={event => {
          if (event.key === 'Enter' && event.repeat) {event.preventDefault();return}
          if ((event.key === 'Enter' || event.key === 'Tab') && !event.nativeEvent.isComposing &&
              normalizeWarehouseBarcodeInput(event.currentTarget.value)) {
            event.preventDefault()
            submitInput(event.currentTarget.value)
          }
        }}
        disabled={disabled || retryPending}/>
      <button type="submit" className="secondary compact" disabled={disabled || retryPending || !code.trim()}>
        Учесть код
      </button>
      <button type="button" className="secondary compact stocktake-camera-toggle"
        disabled={disabled || retryPending} aria-expanded={cameraOpen}
        onClick={() => setCameraOpen(open => !open)}>
        {cameraOpen ? 'Закрыть камеру' : 'Открыть камеру'}
      </button>
    </form>
    {retryPending ? <button className="secondary compact" type="button" disabled={disabled || busy}
      onClick={() => {
        pausedRef.current = false
        setRetryPending(false)
        setError('')
        void drainQueue()
        if (window.matchMedia('(pointer:fine)').matches) window.requestAnimationFrame(()=>inputRef.current?.focus())
      }}>Повторить проверку</button> : null}
    {cameraOpen && !disabled ? <WarehouseBarcodeCamera gate={gateRef.current} onRead={found=>enqueue(found,'camera')}
      onClose={()=>setCameraOpen(false)} busy={busy}
      feedback={<>
        {notice ? <div className="stocktake-barcode-notice" role="status">{notice}</div> : null}
        {error ? <div className="stocktake-barcode-error" role="alert">{error}</div> : null}
      </>}/> : null}
    <small>Вещи без этикеток включайте в фактическое количество вручную.</small>
    {disabled ? <small>Пока сохраняется ручной ввод, новые сканы приостановлены.</small> : null}
    {busy && !cameraOpen ? <small>Обрабатываю сканы…</small> : null}
    {(!cameraOpen || disabled) && notice ? <div className="stocktake-barcode-notice" role="status">{notice}</div> : null}
    {(!cameraOpen || disabled) && error ? <div className="stocktake-barcode-error" role="alert">{error}</div> : null}
  </section>
}
