import { useRef, useState, useSyncExternalStore } from 'react'
import { DEFAULT_FORMAT, formatSize, labelGrid, validFormat, type LabelFormat } from './barcodePrintPages'
import { renderPrintSheet } from './barcodePrintSheet'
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

export function PrintSettings({disabled}: {disabled:boolean}) {
  const current = usePrintFormat()
  const dialog = useRef<HTMLDialogElement>(null)
  const [mode,setMode] = useState(current.mode)
  const [preset,setPreset] = useState(presetFor(current))
  const [width,setWidth] = useState('')
  const [height,setHeight] = useState('')
  const [blocked,setBlocked] = useState(false)
  const draft = {mode, width:dimension(width), height:dimension(height)}
  const valid = validFormat(draft)
  const open = () => {
    setWidth(String(current.width).replace('.',',')); setHeight(String(current.height).replace('.',','))
    setMode(current.mode); setPreset(presetFor(current)); setBlocked(false)
    dialog.current?.showModal()
  }
  const save = () => {
    if (!valid) return
    const text = JSON.stringify(draft)
    try { localStorage.setItem(key,text); temporary = '' } catch { temporary = text }
    window.dispatchEvent(new Event(key))
    dialog.current?.close()
  }
  return <div className="label-prefs">
    <button type="button" className="secondary compact label-prefs-open" onClick={open} disabled={disabled}>
      {current.mode === 'a4' ? 'A4' : 'Рулон'} · {formatSize(current)} <span>Изменить</span>
    </button>
    {temporary && <small role="alert">Настройки действуют до перезагрузки. Браузер заблокировал сохранение.</small>}
    <dialog ref={dialog} className="label-editor" aria-label="Настройки печати"
      onKeyDown={event => {
        event.stopPropagation()
        if (event.key === 'Enter' && event.target instanceof HTMLInputElement) {event.preventDefault();save()}
      }}>
      <div className="label-editor-body">
        <strong>Настройки печати</strong>
        <div className="label-media">
          <button type="button" aria-pressed={mode==='thermal'} onClick={()=>setMode('thermal')}>Рулон</button>
          <button type="button" aria-pressed={mode==='a4'} onClick={()=>setMode('a4')}>Лист A4</button>
        </div>
        <label>Размер этикетки
          <select value={preset} onChange={event=>{
            const index = Number(event.target.value)
            setPreset(index)
            if (index >= 0) {setWidth(String(presets[index][0]));setHeight(String(presets[index][1]))}
          }}>
            {presets.map(([w,h],i)=><option key={i} value={i}>{w} × {h} мм</option>)}
            <option value={-1}>Свой размер</option>
          </select>
        </label>
        {preset === -1 && <div className="label-measures">
          <label>Ширина, мм<input inputMode="decimal" value={width} onChange={e=>setWidth(e.target.value)}/></label>
          <label>Высота, мм<input inputMode="decimal" value={height} onChange={e=>setHeight(e.target.value)}/></label>
        </div>}
        {valid ? <>
          <div className="label-proof">
            <div style={{aspectRatio:String(draft.width / draft.height),width:Math.min(140,80*draft.width/draft.height)}}>
              <i/><i/><i/>
            </div>
            <span>{formatSize(draft)}<br/>{mode === 'thermal' ? 'Одна этикетка на страницу' :
              labelGrid(draft).columns + ' × ' + labelGrid(draft).rows + ' на листе A4'}</span>
          </div>
          {draft.width < 55 && <small role="status">На узкой этикетке полосы могут сливаться, особенно при 203 dpi. Проверьте одну копию сканером.</small>}
        </> : <small role="alert">Ширина от 30 до 150 мм, высота от 20 до 200 мм. Допустим один знак после запятой.</small>}
        <small>Сохранится для всех разделов в этом браузере. В окне печати выберите тот же формат бумаги и масштаб 100%.</small>
        {blocked && <small role="alert">Разрешите открытие окна печати.</small>}
        <button type="button" className="secondary" disabled={!valid} onClick={()=>setBlocked(!openPrintTest(draft))}>Распечатать тест</button>
        <div className="label-editor-actions">
          <button type="button" className="secondary" onClick={()=>dialog.current?.close()}>Отмена</button>
          <button type="button" className="primary" disabled={!valid} onClick={save}>Сохранить</button>
        </div>
      </div>
    </dialog>
  </div>
}
