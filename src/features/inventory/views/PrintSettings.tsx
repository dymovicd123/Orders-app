import { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { DEFAULT_FORMAT, formatSize, labelGrid, validFormat, type LabelFormat } from './barcodePrintPages'
import { labelPreview, type LabelItem, renderPrintSheet } from './barcodePrintSheet'
import { SCANNER_TEST_CODE } from '../../../../shared/barcode-hid.ts'
import './printSettings.css'

const key = 'orders.label-format.v1'
const presets = [[30,20],[40,30],[43,25],[50,30],[58,30],[58,35],[58,40],[100,150]]
let temporary = ''
function snapshot() {
  if (temporary) return temporary
  try { return localStorage.getItem(key) || '' } catch { return '' }
}
function subscribe(refresh: () => void) {
  function sync(event: StorageEvent) {
    if (event.key === key || event.key === null) { temporary = ''; refresh() }
  }
  window.addEventListener(key, refresh)
  window.addEventListener('storage', sync)
  return () => {
    window.removeEventListener(key, refresh)
    window.removeEventListener('storage', sync)
  }
}
export function usePrintFormat(): LabelFormat {
  const text = useSyncExternalStore(subscribe, snapshot, () => '')
  try {
    const value: unknown = JSON.parse(text || 'null')
    if (validFormat(value)) return value
  } catch { /* Discard malformed browser preferences. */ }
  return DEFAULT_FORMAT
}

export function openPrintTest(format: LabelFormat) {
  const page = window.open('', '_blank')
  if (!page) return false
  renderPrintSheet(page, [{productName:'ТЕСТ СКАНЕРА',variant:{color:'Не для товара'},quantity:1,barcode:SCANNER_TEST_CODE}], format)
  return true
}

const dimension = (text: string) => /^\d{1,3}([.,]\d)?$/.test(text.trim()) ? Number(text.replace(',','.')) : NaN
function presetFor(format: LabelFormat) {
  return presets.findIndex(([w,h]) => w === format.width && h === format.height)
}

type PrintSettingsProps = {
  initial:LabelFormat
  sample:LabelItem
  count:number
  variants:number
  offset:number
  total:number
  onPrint:(format:LabelFormat,trial:boolean)=>Promise<void>
  onDismiss:()=>void
}

export function PrintSettings({initial,sample,count,variants,offset,total,onPrint,onDismiss}:PrintSettingsProps) {
  const dialog=useRef<HTMLDialogElement>(null)
  const [mode,setMode]=useState(initial.mode)
  const [preset,setPreset]=useState(presetFor(initial))
  const [width,setWidth]=useState(String(initial.width).replace('.',','))
  const [height,setHeight]=useState(String(initial.height).replace('.',','))
  const [remember,setRemember]=useState(true)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [trialOpened,setTrialOpened]=useState(false)
  const draft={mode,width:dimension(width),height:dimension(height)}
  const valid=validFormat(draft)
  const grid=valid?labelGrid(draft):null
  const proof=valid?labelPreview(sample,draft):null
  useLayoutEffect(()=>{
    const el=dialog.current!
    el.showModal()
    el.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus({preventScroll:true})
    return ()=>el.close()
  },[])
  async function launch(trial:boolean){
    if(!valid||busy)return
    setBusy(true)
    setError('')
    setTrialOpened(false)
    try {
      await onPrint(draft,trial)
      if(trial){setTrialOpened(true);return}
      if(remember){
        const text=JSON.stringify(draft)
        try {localStorage.setItem(key,text);temporary=''}catch{temporary=text}
        window.dispatchEvent(new Event(key))
      }
      onDismiss()
    }catch(cause){
      setError(cause instanceof Error?cause.message:'Не удалось открыть печать.')
    }finally{setBusy(false)}
  }
  return <dialog ref={dialog} className="label-editor" aria-label="Печать штрихкодов"
    onCancel={event=>{event.preventDefault();if(!busy)onDismiss()}}
    onKeyDown={event=>{
      event.stopPropagation()
      if(event.key==='Enter'&&event.target instanceof HTMLInputElement)event.preventDefault()
    }}>
    <div className="label-editor-body">
      <div className="label-heading">
        <div><strong>Печать штрихкодов</strong>
          <small>{total>count?'Этикетки '+(offset+1)+'–'+(offset+count)+' из '+total:'Этикеток — '+count} · Вариантов — {variants}</small>
        </div>
        <button type="button" aria-label="Закрыть" disabled={busy} onClick={onDismiss}>×</button>
      </div>
      <div className="label-media" role="group" aria-label="Формат печати">
        <span>Формат печати</span>
        <button type="button" disabled={busy} aria-pressed={mode==='thermal'} onClick={()=>setMode('thermal')}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><ellipse cx="8" cy="9" rx="5" ry="6"/><path d="M8 3h8a5 6 0 0 1 5 6v11H13V9M8 15h5M16 16h2"/><circle cx="8" cy="9" r="1"/></svg>
          Рулон
        </button>
        <button type="button" disabled={busy} aria-pressed={mode==='a4'} onClick={()=>setMode('a4')}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 3h10l4 4v14H5zM14 3v5h5M9 12h6M9 16h6"/></svg>
          Лист A4
        </button>
      </div>
      <label>Размер этикетки
        <select value={preset} disabled={busy} onChange={event=>{
          const index=Number(event.target.value)
          setPreset(index)
          if(index>=0){setWidth(String(presets[index][0]));setHeight(String(presets[index][1]))}
        }}>
          {presets.map(([w,h],i)=><option key={i} value={i}>{w} × {h} мм</option>)}
          <option value={-1}>Свой размер</option>
        </select>
      </label>
      {preset===-1&&<div className="label-measures">
        <label>Ширина, мм<input inputMode="decimal" disabled={busy} value={width} onChange={e=>setWidth(e.target.value)}/></label>
        <label>Высота, мм<input inputMode="decimal" disabled={busy} value={height} onChange={e=>setHeight(e.target.value)}/></label>
      </div>}
      {grid&&proof?<div className="label-proof">
        <iframe title="Предпросмотр первой этикетки" tabIndex={-1} sandbox="" srcDoc={proof.html} width={proof.width} height={proof.height}/>
        <div aria-live="polite">
          <strong>{mode==='thermal'?'Рулон':'Лист A4'} · {formatSize(draft)}</strong>
          <small>{mode==='thermal'?'Одна этикетка на страницу':
            grid.columns+' × '+grid.rows+' на листе · Листов — '+Math.ceil(count/grid.capacity)}</small>
          {variants>1&&<small>Показан первый вариант</small>}
        </div>
      </div>:<small role="alert">Ширина от 30 до 150 мм, высота от 20 до 200 мм. Допустим один знак после запятой.</small>}
      {valid&&draft.width<55&&<small role="status">Узкая этикетка. Проверьте пробную копию сканером.</small>}
      <label className="label-remember"><input type="checkbox" disabled={busy} checked={remember} onChange={e=>setRemember(e.target.checked)}/>
        Запомнить настройки в этом браузере</label>
      {temporary&&<small role="status">Браузер заблокировал сохранение. Настройки действуют до перезагрузки.</small>}
      {error&&<small role="alert">{error}</small>}
      {trialOpened&&<small role="status">Пробная этикетка открыта в новой вкладке. Тираж не изменился.</small>}
      <div className="label-editor-actions">
        <button type="button" className="secondary" disabled={busy} onClick={onDismiss}>Отмена</button>
        {count>1&&<button type="button" className="secondary" disabled={busy||!valid} onClick={()=>void launch(true)}>Проба · 1 шт.</button>}
        <button type="button" className="primary" disabled={busy||!valid} onClick={()=>void launch(false)}>
          {busy?'Проверяю…':'Печатать · '+count+' шт.'}
        </button>
      </div>
    </div>
  </dialog>
}
