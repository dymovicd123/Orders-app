import { useEffect, useRef, useState, type ReactNode } from 'react'
import { BarcodeFormat, DecodeHintType } from '@zxing/library'
import { normalizeWarehouseBarcodeInput } from '../../../../shared/barcode-hid.ts'
import { variantIdFromSkuBarcode } from '../../../../shared/barcode-sku.ts'
import type { StocktakeCameraScanGate } from '../stocktakeCameraScanGate'
import {cameraSettings,usableCameraRange,WarehouseCameraTrack} from '../warehouseCameraTrack'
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
  const [cameraDevices,setCameraDevices] = useState<{id:string;label:string}[]>([])
  const [activeCameraId,setActiveCameraId] = useState('')
  const [cameraRequest,setCameraRequest] = useState({deviceId:'',attempt:0})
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
    setActiveCameraId('')
    const run = async () => {
      try {
        if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia)
          throw new Error('Камера недоступна. Откройте систему по HTTPS или введите код вручную.')
        const { BrowserMultiFormatOneDReader } = await import('@zxing/browser')
        if (cancelled || !video) return
        const hints = new Map<DecodeHintType, unknown>([[DecodeHintType.POSSIBLE_FORMATS,[BarcodeFormat.CODE_128]]])
        const reader = new BrowserMultiFormatOneDReader(hints, { delayBetweenScanAttempts:120, delayBetweenScanSuccess:160 })
        ownStream = await navigator.mediaDevices.getUserMedia({
          video: { ...(cameraRequest.deviceId?{deviceId:{exact:cameraRequest.deviceId}}:{facingMode:{ideal:'environment'}}),
            width: { ideal: 1920 }, height: { ideal: 1080 } }, audio:false,
        })
        if(cancelled){ownStream.getTracks().forEach(track=>track.stop());return}
        const track=ownStream.getVideoTracks()[0]
        if(!track)throw Error('No video track')
        const controller=new WarehouseCameraTrack(track)
        cameraTrackRef.current=controller
        const caps=controller.capabilities, settings=cameraSettings(track)
        setActiveCameraId(settings.deviceId||cameraRequest.deviceId)
        const zoom=usableCameraRange(caps.zoom)
        if(zoom){setZoomRange(zoom);setCameraZoom(settings.zoom??zoom.min)}
        setTorchSupported(Boolean(caps.torch))
        setTorchOn(Boolean(settings.torch))
        const modes=caps.focusMode||[]
        setFocusModes(modes)
        if(modes.includes('manual'))setFocusRange(usableCameraRange(caps.focusDistance))
        if(modes.includes('continuous')) {
          void controller.apply({focusMode:'continuous'}).then(result=>{
            if(!cancelled&&!focusBusyRef.current)setFocusMessage(result==='confirmed'?'Автофокус включён.':'Автофокус запрошен. Браузер не подтверждает его режим.')
          }).catch(()=>{if(!cancelled&&!focusBusyRef.current)setFocusMessage('Не удалось включить автофокус. Попробуйте другой объектив или перефокусировку.')})
        } else if(!modes.includes('single-shot')) {
          setFocusMessage('Браузер не сообщает о поддержке автофокуса. При размытии отодвиньте телефон или выберите другую камеру.')
        }
        // Device names become available after granting camera permission.
        void navigator.mediaDevices.enumerateDevices?.().then(devices=>{
          if(cancelled)return
          const cameras=devices.filter(device=>device.kind==='videoinput'&&device.deviceId)
          setCameraDevices(cameras.map((device,index)=>({id:device.deviceId,label:device.label||'Камера '+(index+1)})))
          if(!settings.deviceId&&!cameraRequest.deviceId){
            const matches=cameras.filter(device=>device.label&&device.label===track.label)
            if(matches.length===1)setActiveCameraId(matches[0].deviceId)
          }
        }).catch(()=>{})
        const controls = await reader.decodeFromStream(ownStream,video,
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
        if(cancelled){
          void Promise.resolve(controls.stop()).catch(()=>{})
          ownStream.getTracks().forEach(track=>track.stop())
          return
        }
        cameraStopRef.current=()=>{void Promise.resolve(controls.stop()).catch(()=>{})}
      } catch (cause) {
        ownStream?.getTracks().forEach(track=>track.stop())
        if (!cancelled) {
          cameraTrackRef.current=null
          const reason = cause instanceof Error ? cause.name : ''
          setCameraError(reason === 'NotAllowedError' ? 'Разрешите доступ к камере или введите код вручную.'
            : reason === 'NotFoundError' ? 'Камера не найдена.' : 'Не удалось открыть камеру. Выберите другую или введите код вручную.')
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
      ownStream?.getTracks().forEach(track=>track.stop())
    }
  },[gate,cameraRequest])

  function restartCamera(deviceId=cameraRequest.deviceId) {
    setCameraRequest(current=>({deviceId,attempt:current.attempt+1}))
  }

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
      setFocusMessage('Эта камера не даёт браузеру управлять автофокусом. Попробуйте другой объектив или большее расстояние.')
      return
    }
    focusBusyRef.current=true
    setFocusBusy(true)
    setFocusMessage('Запрашиваю фокусировку…')
    setManualFocus(null)
    try {
      // A single sweep is the closest browser equivalent to a refocus
      // button. Restore continuous mode afterwards where it is available.
      let outcome:'confirmed'|'unknown'
      if(modes.includes('single-shot')){
        try{outcome=await camera.apply({focusMode:'single-shot'})}
        catch(error){if(!modes.includes('continuous'))throw error;outcome='unknown'}
        if(modes.includes('continuous')){
          await new Promise(resolve=>setTimeout(resolve,750))
          if(cameraTrackRef.current!==camera)return
          outcome=await camera.apply({focusMode:'continuous'})
        }
      }else outcome=await camera.apply({focusMode:'continuous'})
      if(cameraTrackRef.current===camera)setFocusMessage(outcome==='confirmed'
        ?'Режим фокуса принят камерой. Если код размыт, отодвиньте телефон.'
        :'Фокусировка запрошена; браузер не подтверждает её результат.')
    }catch{
      if(cameraTrackRef.current===camera)setFocusMessage('Не удалось изменить фокус. Попробуйте другой объектив или перезапустите камеру.')
    }finally{
      if(cameraTrackRef.current===camera){focusBusyRef.current=false;setFocusBusy(false)}
    }
  }

  async function adjustManualFocus(value:number) {
    const camera=cameraTrackRef.current
    if(!camera||focusBusyRef.current)return
    setManualFocus(value)
    try{
      const result=await camera.apply({focusMode:'manual',focusDistance:value})
      if(cameraTrackRef.current===camera)setFocusMessage(result==='confirmed'?'Ручная фокусировка. Подберите резкость по изображению.':'Ручной фокус запрошен; проверьте резкость по изображению.')
    }catch{
      if(cameraTrackRef.current===camera)setFocusMessage('Камера не приняла ручную фокусировку. Попробуйте автофокус или другой объектив.')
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
      <video key={cameraRequest.attempt} ref={videoRef} playsInline autoPlay muted aria-label="Изображение камеры"
        onClick={()=>void refocus()}/>
      <div className="stocktake-camera-guide" aria-hidden="true"/>
    </div>
    {cameraStarting?<small role="status">Запускаю камеру…</small>:null}
    <div className="stocktake-camera-feedback" role="status">{busy?'Обрабатываю…':repeatCode?(variantIdFromSkuBarcode(repeatCode)!==null?'Код уже считан. Другая вещь с тем же кодом?':'Код уже считан. Повтор не увеличит количество.'):cameraFeedback}</div>
    {feedback}
    {focusMessage?<small className="stocktake-camera-hint" role="status">{focusMessage}</small>:null}
    {cameraError?<div className="stocktake-barcode-error" role="alert">{cameraError}</div>:null}
    <div className="stocktake-camera-controls">
      {gate && repeatCode?<button className="primary compact" type="button" disabled={busy} onClick={confirmRepeat}>{variantIdFromSkuBarcode(repeatCode)!==null?'Учесть ещё 1':'Проверить снова'}</button>:null}
      {cameraDevices.length>1?<label className="stocktake-camera-device">Камера
        <select aria-label="Выбор камеры" value={activeCameraId||cameraRequest.deviceId} disabled={cameraStarting}
          onChange={event=>restartCamera(event.target.value)}>
          <option value="">Автоматически (задняя)</option>
          {cameraDevices.map(device=><option key={device.id} value={device.id}>{device.label}</option>)}
        </select></label>:null}
      <div className="stocktake-camera-actions">
        {focusModes.some(mode=>mode==='continuous'||mode==='single-shot')?<button className="secondary compact" type="button"
          disabled={cameraStarting||focusBusy} onClick={()=>void refocus()}>{focusBusy?'Фокусировка…':'Перефокусировать'}</button>:null}
        <button className="secondary compact" type="button" disabled={cameraStarting} onClick={()=>restartCamera()}>Перезапустить камеру</button>
      </div>
      {focusRange?<details className="stocktake-camera-manual"><summary>Ручной фокус</summary><label>Резкость
        <input type="range" min={focusRange.min} max={focusRange.max} step={focusRange.step}
          value={manualFocus??(cameraTrackRef.current?cameraSettings(cameraTrackRef.current.track).focusDistance:undefined)??focusRange.min} disabled={focusBusy}
          onChange={event=>void adjustManualFocus(Number(event.target.value))} aria-label="Ручной фокус"/>
      </label></details>:null}
      {zoomRange?<label>Увеличение {cameraZoom.toFixed(1)}×
        <input type="range" min={zoomRange.min} max={zoomRange.max} step={zoomRange.step}
          value={cameraZoom} onChange={event=>void setCameraTrackOption('zoom',Number(event.target.value))} aria-label="Увеличение камеры"/>
      </label>:null}
      {torchSupported?<button className="secondary compact" type="button" onClick={()=>void setCameraTrackOption('torch',!torchOn)}>{torchOn?'Выключить фонарик':'Фонарик'}</button>:null}
    </div>
  </div>
}
