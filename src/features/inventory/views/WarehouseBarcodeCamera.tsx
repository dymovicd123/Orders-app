import { useEffect, useRef, useState, type ReactNode } from 'react'
import { BarcodeFormat, DecodeHintType } from '@zxing/library'
import { normalizeWarehouseBarcodeInput } from '../../../../shared/barcode-hid.ts'
import { variantIdFromSkuBarcode } from '../../../../shared/barcode-sku.ts'
import type { StocktakeCameraScanGate } from '../stocktakeCameraScanGate'
import {cameraSettings,usableCameraRange,WarehouseCameraTrack} from '../warehouseCameraTrack'
import { readCameraStrip } from '../warehouseBarcodeRows'
import './stocktakeBarcodeScanner.css'

type Props = {
  onRead: (code: string) => boolean
  onClose: () => void
  /** A gate enables continuous counting. Searches close after one read. */
  gate?: StocktakeCameraScanGate
  busy?: boolean
  title?: string
  feedback?: ReactNode
  batch?: ReactNode
  paused?: boolean
}

export function WarehouseBarcodeCamera({ onRead, onClose, gate, busy = false, feedback, title, batch, paused = false }: Props) {
  const [reviewing,setReviewing] = useState(false)
  const reviewRef = useRef<HTMLDialogElement>(null)
  const pausedRef = useRef(paused)
  pausedRef.current = paused
  const videoRef = useRef<HTMLVideoElement>(null)
  const cameraStopRef = useRef<(() => void) | null>(null)
  const cameraTrackRef = useRef<WarehouseCameraTrack | null>(null)
  const focusBusyRef = useRef(false)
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
  const [attempt,setAttempt] = useState(0)
  const [guideWidth,setGuideWidth] = useState<number>()
  const [focusModes,setFocusModes] = useState<string[]>([])
  const [focusMessage,setFocusMessage] = useState('')
  const [focusBusy,setFocusBusy] = useState(false)
  const [focusRange,setFocusRange] = useState<ReturnType<typeof usableCameraRange>>(null)
  const [manualFocus,setManualFocus] = useState<number|null>(null)
  processRef.current = onRead
  closeRef.current = onClose
  busyRef.current = busy

  useEffect(() => {
    let cancelled = false
    let ownStream:MediaStream|null = null
    const video = videoRef.current
    singleReadRef.current = false
    lastVisibleRef.current = null
    focusBusyRef.current = false
    setCameraStarting(true)
    setCameraError('')
    setRepeatCode('')
    setCameraFeedback('Наведите камеру на этикетку')
    setFocusModes([])
    setFocusMessage('')
    setFocusBusy(false)
    setFocusRange(null)
    setManualFocus(null)
    setZoomRange(null)
    setTorchSupported(false)
    setTorchOn(false)
    setCameraZoom(1)
    setGuideWidth(undefined)
    let rejected='', rejectedCount=0, lastRead=performance.now()
    function fitGuide(){
      if(!video?.videoWidth||!video.videoHeight)return
      setGuideWidth(Math.min(video.clientWidth, video.clientHeight*video.videoWidth/video.videoHeight)*.93)
    }
    const resize=typeof ResizeObserver==='function'?new ResizeObserver(fitGuide):null
    if(video){resize?.observe(video);video.addEventListener('resize',fitGuide)}
    const run = async () => {
      try {
        if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia)
          throw new Error('Камера недоступна. Откройте систему по HTTPS или введите код вручную.')
        const { BrowserMultiFormatOneDReader } = await import('@zxing/browser')
        if (cancelled || !video) return
        const hints = new Map<DecodeHintType, unknown>([[DecodeHintType.POSSIBLE_FORMATS,[BarcodeFormat.CODE_128]]])
        class CameraReader extends BrowserMultiFormatOneDReader {
          override decodeFromCanvas(canvas:HTMLCanvasElement) {
            try {
              const result=super.decodeFromCanvas(canvas)
              if(normalizeWarehouseBarcodeInput(result.getText()))return result
              return readCameraStrip(canvas) ?? result
            } catch(error) {
              const recovered=readCameraStrip(canvas)
              if(recovered)return recovered
              throw error
            }
          }
        }
        const reader = new CameraReader(hints, { delayBetweenScanAttempts:140, delayBetweenScanSuccess:180 })
        const phone=window.matchMedia('(pointer: coarse)').matches||navigator.maxTouchPoints>0
        const resolution={width: { ideal: 1920 }, height: { ideal: 1080 }}
        // Ask the browser to choose a rear camera with autofocus. Never expose
        // opaque lens IDs or fall back to a selfie camera on a phone.
        const videoConstraints={...resolution, facingMode:phone?{exact:'environment'}:{ideal:'environment'}}
        try {
          ownStream=await navigator.mediaDevices.getUserMedia({
            video:{...videoConstraints,focusMode:{ideal:'continuous'}} as MediaTrackConstraints,audio:false,
          })
        } catch(error) {
          // Some implementations reject mixing lens and video constraints.
          if(!(error instanceof TypeError || (error instanceof DOMException && error.name==='OverconstrainedError')))throw error
          if(cancelled)return
          ownStream=await navigator.mediaDevices.getUserMedia({video:videoConstraints,audio:false})
        }
        if(cancelled){ownStream.getTracks().forEach(track=>track.stop());return}
        const track=ownStream.getVideoTracks()[0]
        if(!track)throw Error('No video track')
        const controller=new WarehouseCameraTrack(track)
        cameraTrackRef.current=controller
        const caps=controller.capabilities, settings=cameraSettings(track)
        if(settings.facingMode==='user'||(!settings.facingMode&&/front|selfie|передн|фронтал/i.test(track.label))){
          throw new DOMException('Rear camera unavailable','NotFoundError')
        }
        const zoom=usableCameraRange(caps.zoom)
        if(zoom){setZoomRange(zoom);setCameraZoom(settings.zoom??zoom.min)}
        setTorchSupported(Boolean(caps.torch))
        setTorchOn(Boolean(settings.torch))
        const modes=caps.focusMode||[]
        setFocusModes(modes)
        if(modes.includes('manual'))setFocusRange(usableCameraRange(caps.focusDistance))
        if(modes.includes('continuous')) {
          void controller.apply({focusMode:'continuous'}).catch(()=>{
            if(!cancelled&&!focusBusyRef.current)setFocusMessage('Коснитесь изображения для фокусировки.')
          })
        }
        const controls = await reader.decodeFromStream(ownStream,video,
          (result,decodeError) => {
            if (cancelled || singleReadRef.current) return
            if (document.hidden || !video.getClientRects().length) { closeRef.current(); return }
            if (reviewRef.current?.open || pausedRef.current) return
            const now = performance.now()
            const found = result ? normalizeWarehouseBarcodeInput(result.getText()) : null
            if (!found) {
              gate?.missing(now)
              if(lastVisibleRef.current && now-lastVisibleRef.current.at>900){
                lastVisibleRef.current=null
                setRepeatCode('')
                setCameraFeedback('Наведите камеру на этикетку')
              }
              if(result) {
                const raw=result.getText()
                rejectedCount=raw===rejected?rejectedCount+1:1
                rejected=raw
                if(rejectedCount>=3 && !busyRef.current && now-lastRead>1000){
                  setCameraFeedback('Код не подходит. Проверьте этикетку.')
                }
              }else{
                rejectedCount=0
                if(now-lastRead>4500)setCameraFeedback('Поместите все полосы в рамку. На мониторе увеличьте этикетку.')
              }
              if(decodeError && !['NotFoundException','ChecksumException','FormatException'].includes(decodeError.name)
                && ownStream?.active===false)setCameraError('Камера остановилась. Откройте её снова.')
              return
            }
            lastRead=now
            rejectedCount=0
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
              setCameraFeedback('Наведите камеру на следующую вещь')
              return
            }
            if (busyRef.current) return
            // Close after one accepted selection. The parent still runs its
            // normal lookup, source checks and explicit operation confirmation.
            singleReadRef.current = true
            if (processRef.current(found)) closeRef.current()
            else singleReadRef.current = false
          })
        if(cancelled){
          void Promise.resolve(controls.stop()).catch(()=>{})
          ownStream.getTracks().forEach(track=>track.stop())
          return
        }
        fitGuide()
        cameraStopRef.current=()=>{void Promise.resolve(controls.stop()).catch(()=>{})}
      } catch (cause) {
        ownStream?.getTracks().forEach(track=>track.stop())
        if (!cancelled) {
          cameraTrackRef.current=null
          const reason = cause instanceof Error ? cause.name : ''
          setCameraError(reason === 'NotAllowedError' ? 'Разрешите доступ к камере или введите код вручную.'
            : reason === 'NotFoundError' ? 'Задняя камера недоступна. Введите код вручную.' : 'Не удалось открыть камеру. Повторите попытку или введите код вручную.')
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
      resize?.disconnect()
      video?.removeEventListener('resize',fitGuide)
      cameraStopRef.current?.()
      cameraStopRef.current = null
      cameraTrackRef.current = null
      ownStream?.getTracks().forEach(track=>track.stop())
    }
  },[gate,attempt])

  async function setCameraTrackOption(option:'zoom'|'torch',value:number|boolean) {
    const camera=cameraTrackRef.current
    if(!camera)return
    try {
      await camera.apply(option==='zoom'?{zoom:Number(value)}:{torch:Boolean(value)})
      if(cameraTrackRef.current!==camera)return
      const settings=cameraSettings(camera.track)
      if(option==='zoom')setCameraZoom(settings.zoom??Number(value))
      else setTorchOn(settings.torch??Boolean(value))
      setCameraError('')
    } catch {
      if(cameraTrackRef.current===camera)setCameraError(option==='torch'?'Фонарик недоступен.':'Увеличение недоступно.')
    }
  }

  async function refocus() {
    const camera=cameraTrackRef.current
    if(!camera||focusBusyRef.current)return
    const modes=camera.capabilities.focusMode||[]
    if(!modes.includes('continuous')&&!modes.includes('single-shot')){
      setFocusMessage('Отодвиньте телефон немного дальше.')
      return
    }
    focusBusyRef.current=true
    setFocusBusy(true)
    setFocusMessage('Запрашиваю фокусировку…')
    setManualFocus(null)
    try {
      // A single sweep is the closest browser equivalent to a refocus
      // button. Restore continuous mode afterwards where it is available.

      if(modes.includes('single-shot')){
        try{await camera.apply({focusMode:'single-shot'})}
        catch(error){if(!modes.includes('continuous'))throw error}
        if(modes.includes('continuous')){
          await new Promise(resolve=>setTimeout(resolve,750))
          if(cameraTrackRef.current!==camera)return
          await camera.apply({focusMode:'continuous'})
        }
      }else await camera.apply({focusMode:'continuous'})
      if(cameraTrackRef.current===camera)setFocusMessage('')
    }catch{
      if(cameraTrackRef.current===camera)setFocusMessage('Не удалось навести резкость. Перезапустите камеру в настройках.')
    }finally{
      if(cameraTrackRef.current===camera){focusBusyRef.current=false;setFocusBusy(false)}
    }
  }

  async function adjustManualFocus(value:number) {
    const camera=cameraTrackRef.current
    if(!camera||focusBusyRef.current)return
    setManualFocus(value)
    try{
      await camera.apply({focusMode:'manual',focusDistance:value})
      if(cameraTrackRef.current===camera)setFocusMessage('')
    }catch{
      if(cameraTrackRef.current===camera)setFocusMessage('Камера не приняла ручную фокусировку. Попробуйте автофокус.')
    }
  }

  function confirmRepeat() {
    const visible = lastVisibleRef.current
    if (!gate || reviewRef.current?.open || pausedRef.current || busyRef.current || !visible || visible.code !== repeatCode || performance.now()-visible.at>900) {
      setCameraFeedback('Наведите камеру на следующую вещь с таким же кодом.')
      return
    }
    if (gate.confirmRepeat(visible.code,()=>processRef.current(visible.code))) {
      setCameraFeedback('Наведите камеру на следующую вещь')
      lastVisibleRef.current = null
      setRepeatCode('')
    }
  }

  return <div className="stocktake-camera-panel" role="region" aria-label="Сканирование камерой">
    <div className="stocktake-camera-head"><strong>{title||(gate?'Подсчёт · камера':'Сканирование')}</strong>
      <button className="secondary compact" type="button" onClick={onClose}>Закрыть</button></div>
    <div className="stocktake-camera-preview">
      <video key={attempt} ref={videoRef} playsInline autoPlay muted aria-label="Изображение камеры"
        onClick={()=>void refocus()}/>
      <div className="stocktake-camera-guide" style={guideWidth?{width:guideWidth}:undefined} aria-hidden="true"/>
    </div>
    {!cameraError&&!paused?<div className="stocktake-camera-feedback" role="status">{cameraStarting?'Запускаю камеру…':busy?'Обрабатываю…':repeatCode?(variantIdFromSkuBarcode(repeatCode)!==null?'Этот код уже сканировали. Ещё одна вещь?':'Эту метку уже сканировали. Повтор не увеличит количество.'):cameraFeedback}</div>:null}
    {busy && !paused ? null : feedback}
    {gate && <>
      {batch && !paused && <button type="button" className="secondary compact count-view" disabled={busy} onClick={()=>{
        lastVisibleRef.current=null
        setRepeatCode('')
        setCameraFeedback('Наведите камеру на этикетку')
        setReviewing(true)
        reviewRef.current?.showModal()
      }}>Показать позиции</button>}
      <dialog className="count-dialog" ref={reviewRef} onClose={()=>setReviewing(false)} aria-label="Список подсчёта">
        <strong>{title}</strong>
        <small> · Сканирование на паузе</small>
        {reviewing && (batch || <p>Список пуст</p>)}
        <button type="button" className="primary" onClick={()=>reviewRef.current?.close()}>Продолжить сканирование</button>
      </dialog>
    </>}
    {focusMessage?<small className="stocktake-camera-hint" role="status">{focusMessage}</small>:null}
    {cameraError?<div className="stocktake-barcode-error" role="alert">{cameraError}</div>:null}
    <div className="stocktake-camera-controls">
      {gate && repeatCode && !busy && !paused?<button className="primary compact" type="button" onClick={confirmRepeat}>{variantIdFromSkuBarcode(repeatCode)!==null?'Учесть ещё 1':'Проверить снова'}</button>:null}
      <div className="stocktake-camera-actions">
        {focusModes.some(mode=>mode==='continuous'||mode==='single-shot')?<button className="secondary compact" type="button"
          disabled={cameraStarting||focusBusy} onClick={()=>void refocus()}>{focusBusy?'Фокусировка…':'Навести резкость'}</button>:null}
        {torchSupported?<button className="secondary compact" type="button" aria-pressed={torchOn} onClick={()=>void setCameraTrackOption('torch',!torchOn)}>{torchOn?'Выключить фонарик':'Фонарик'}</button>:null}
      </div>
      <details className="stocktake-camera-manual" key={attempt} open={cameraError?true:undefined}><summary>Настройки камеры</summary>
      {focusRange?<label>Ручной фокус
        <input type="range" min={focusRange.min} max={focusRange.max} step={focusRange.step}
          value={manualFocus??(cameraTrackRef.current?cameraSettings(cameraTrackRef.current.track).focusDistance:undefined)??focusRange.min} disabled={focusBusy}
          onChange={event=>void adjustManualFocus(Number(event.target.value))} aria-label="Ручной фокус"/>
      </label>:null}
      {zoomRange?<label>Увеличение {cameraZoom.toFixed(1)}×
        <input type="range" min={zoomRange.min} max={zoomRange.max} step={zoomRange.step}
          value={cameraZoom} onChange={event=>void setCameraTrackOption('zoom',Number(event.target.value))} aria-label="Увеличение камеры"/>
      </label>:null}
      <button className="secondary compact" type="button" disabled={cameraStarting}
        onClick={()=>setAttempt(current=>current+1)}>Перезапустить камеру</button>
      </details>
    </div>
  </div>
}
