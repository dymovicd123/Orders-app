import { useEffect, useRef, useState, type ReactNode } from 'react'
import { BarcodeFormat, DecodeHintType } from '@zxing/library'
import { normalizeWarehouseBarcodeInput } from '../../../../shared/barcode-hid.ts'
import { variantIdFromSkuBarcode } from '../../../../shared/barcode-sku.ts'
import type { StocktakeCameraScanGate } from '../stocktakeCameraScanGate'
import './stocktakeBarcodeScanner.css'

type Props = {
  onRead: (code: string) => boolean
  onClose: () => void
  /** Only stocktakes use continuous scanning; other operations use one explicit camera opening per selection. */
  gate?: StocktakeCameraScanGate
  busy?: boolean
  feedback?: ReactNode
}

export function WarehouseBarcodeCamera({ onRead, onClose, gate, busy = false, feedback }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const cameraStopRef = useRef<(() => void) | null>(null)
  const cameraTrackRef = useRef<MediaStreamTrack | null>(null)
  const processRef = useRef(onRead)
  const closeRef = useRef(onClose)
  const busyRef = useRef(busy)
  const singleReadRef = useRef(false)
  const lastVisibleRef = useRef<{ code: string; at: number } | null>(null)
  const [cameraError,setCameraError] = useState('')
  const [cameraStarting,setCameraStarting] = useState(true)
  const [cameraFeedback,setCameraFeedback] = useState('Наведите камеру на этикетку')
  const [repeatCode,setRepeatCode] = useState('')
  const [cameraZoom,setCameraZoom] = useState(1)
  const [zoomRange,setZoomRange] = useState<{ min: number; max: number; step: number } | null>(null)
  const [torchSupported,setTorchSupported] = useState(false)
  const [torchOn,setTorchOn] = useState(false)
  processRef.current = onRead
  closeRef.current = onClose
  busyRef.current = busy

  useEffect(() => {
    let cancelled = false
    const video = videoRef.current
    singleReadRef.current = false
    const run = async () => {
      try {
        if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia)
          throw new Error('Камера недоступна. Откройте систему по HTTPS или введите код вручную.')
        const { BrowserMultiFormatOneDReader } = await import('@zxing/browser')
        if (cancelled || !video) return
        const hints = new Map<DecodeHintType, unknown>([[DecodeHintType.POSSIBLE_FORMATS,[BarcodeFormat.CODE_128]]])
        const reader = new BrowserMultiFormatOneDReader(hints, { delayBetweenScanAttempts:120, delayBetweenScanSuccess:160 })
        const controls = await reader.decodeFromConstraints(
          { video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio:false },
          video,
          (result) => {
            if (cancelled || singleReadRef.current) return
            if (document.hidden || !video.getClientRects().length) { closeRef.current(); return }
            const now = performance.now()
            const found = result ? normalizeWarehouseBarcodeInput(result.getText()) : null
            if (!found) {
              gate?.missing(now)
              if (result) {
                lastVisibleRef.current = null
                setRepeatCode('')
                setCameraFeedback('Этикетка не распознана системой.')
              }
              return
            }
            if (gate) {
              if (gate.hasAccepted(found)) {
                lastVisibleRef.current = { code:found, at:now }
                setRepeatCode(found)
                return
              }
              lastVisibleRef.current = null
              setRepeatCode('')
              // While the parent is processing a count, do not silently enqueue
              // another physical item. The operator sees when the scanner is ready.
              if (busyRef.current) return
              if (!gate.detected(found, now, () => processRef.current(found))) return
              setRepeatCode('')
              lastVisibleRef.current = null
              setCameraFeedback('Наведите камеру на следующую этикетку')
              return
            }
            if (busyRef.current) return
            // Close after one accepted selection. The parent still runs its
            // normal lookup, source checks and explicit operation confirmation.
            singleReadRef.current = true
            if (processRef.current(found)) closeRef.current()
            else singleReadRef.current = false
          })
        if (cancelled) {
          controls.stop()
          const stream = video.srcObject
          if (stream instanceof MediaStream) stream.getTracks().forEach(track => track.stop())
          return
        }
        cameraStopRef.current = () => controls.stop()
        const stream = video.srcObject
        if (stream instanceof MediaStream) {
          const track = stream.getVideoTracks()[0]
          if (track) {
            cameraTrackRef.current = track
            const caps = track.getCapabilities?.() as MediaTrackCapabilities & {
              zoom?: { min:number; max:number; step?:number }; torch?:boolean; focusMode?:string[]
            }
            const zoom = caps?.zoom
            if (zoom && Number.isFinite(zoom.min) && Number.isFinite(zoom.max) && zoom.max > zoom.min) {
              setZoomRange({min:zoom.min,max:zoom.max,step:Math.max(zoom.step||0.1,0.1)})
              setCameraZoom(Number((track.getSettings() as MediaTrackSettings & {zoom?:number}).zoom||zoom.min))
            }
            setTorchSupported(Boolean(caps?.torch))
            if (caps?.focusMode?.includes('continuous'))
              void track.applyConstraints({advanced:[{focusMode:'continuous'} as MediaTrackConstraintSet]}).catch(()=>{})
          }
        }
      } catch (cause) {
        if (!cancelled) {
          const reason = cause instanceof Error ? cause.name : ''
          setCameraError(reason === 'NotAllowedError' ? 'Разрешите доступ к камере или введите код вручную.'
            : reason === 'NotFoundError' ? 'Камера не найдена.' : 'Не удалось открыть камеру. Введите код вручную.')
        }
      } finally {
        if (!cancelled) setCameraStarting(false)
      }
    }
    const onVisibility = () => { if (document.hidden) closeRef.current() }
    document.addEventListener('visibilitychange',onVisibility)
    void run()
    return () => {
      document.removeEventListener('visibilitychange',onVisibility)
      cancelled = true
      cameraStopRef.current?.()
      cameraStopRef.current = null
      cameraTrackRef.current = null
      const stream = video?.srcObject
      if (stream instanceof MediaStream) stream.getTracks().forEach(track => track.stop())
    }
  },[gate])

  async function setCameraTrackOption(option:'zoom'|'torch',value:number|boolean) {
    const track = cameraTrackRef.current
    if (!track || track.readyState !== 'live') return
    try {
      await track.applyConstraints({advanced:[{[option]:value} as MediaTrackConstraintSet]})
      if (option === 'zoom') setCameraZoom(Number(value))
      else setTorchOn(Boolean(value))
      setCameraError('')
    } catch {
      setCameraError(option === 'torch' ? 'Фонарик недоступен.' : 'Увеличение недоступно.')
    }
  }

  function confirmRepeat() {
    const visible = lastVisibleRef.current
    if (!gate || busyRef.current || !visible || visible.code !== repeatCode || performance.now()-visible.at>900) {
      setCameraFeedback('Наведите камеру на следующую вещь с таким же кодом.')
      return
    }
    if (gate.confirmRepeat(visible.code,()=>processRef.current(visible.code))) {
      setCameraFeedback('Наведите камеру на следующую этикетку')
      lastVisibleRef.current = null
      setRepeatCode('')
    }
  }

  return <div className="stocktake-camera-panel" role="region" aria-label="Сканирование камерой">
    <div className="stocktake-camera-head"><strong>{gate?'Подсчёт · камера':'Сканирование'}</strong>
      <button className="secondary compact" type="button" onClick={onClose}>Закрыть</button></div>
    <div className="stocktake-camera-preview">
      <video ref={videoRef} playsInline autoPlay muted aria-label="Изображение камеры"/>
      <div className="stocktake-camera-guide" aria-hidden="true"/>
    </div>
    {cameraStarting?<small role="status">Запускаю камеру…</small>:null}
    <div className="stocktake-camera-feedback" role="status">{busy?'Обрабатываю…':repeatCode?(variantIdFromSkuBarcode(repeatCode)!==null?'Код уже считан. Другая вещь с тем же кодом?':'Код уже считан. Повтор не увеличит количество.'):cameraFeedback}</div>
    {feedback}
    {cameraError?<div className="stocktake-barcode-error" role="alert">{cameraError}</div>:null}
    <div className="stocktake-camera-controls">
      {gate && repeatCode?<button className="primary compact" type="button" disabled={busy} onClick={confirmRepeat}>{variantIdFromSkuBarcode(repeatCode)!==null?'Учесть ещё 1':'Проверить снова'}</button>:null}
      {zoomRange?<label>Увеличение {cameraZoom.toFixed(1)}×
        <input type="range" min={zoomRange.min} max={zoomRange.max} step={zoomRange.step}
          value={cameraZoom} onChange={event=>void setCameraTrackOption('zoom',Number(event.target.value))} aria-label="Увеличение камеры"/>
      </label>:null}
      {torchSupported?<button className="secondary compact" type="button" onClick={()=>void setCameraTrackOption('torch',!torchOn)}>{torchOn?'Выключить фонарик':'Фонарик'}</button>:null}
    </div>
  </div>
}
