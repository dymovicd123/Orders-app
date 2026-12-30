import { CountedItems } from './CountedItems'
import { WarehouseBarcodeCamera } from './WarehouseBarcodeCamera'
import { StocktakeCameraScanGate } from '../stocktakeCameraScanGate'
import { flushSync } from 'react-dom'
import { localMovementScan, localSkuIndex } from '../localMovementScan'
import { scanSignal } from '../scanSignal'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useWarehouseScanner } from '../useWarehouseScanner'
import './warehouseScan.css'
import type { ReactNode } from 'react'
import { displayQuantityInput, previewQuantity, type UnifiedQuantityMode } from '../unifiedOperationMath'
import { StocktakeProductChoice, StocktakeSizeCountCell } from './StocktakeSharedInputs'
import { normalizeWarehouseBarcodeInput } from '../../../../shared/barcode-hid.ts'
import '../../../styles/193-unified-inventory-operations.css'

type Mode = UnifiedQuantityMode | 'transfer'
type Row = { id?: number; draftKey?:string; variantId: number | string; productId: number | string; productName: string; gender?: string; material?: string; length?: string; color?: string; size?: string; audienceType?: string; quantity?: number; reservedQuantity?: number }
type Group = { key: string; productId?: number; category?: 'adult' | 'child'; genderScope?: string; productName: string; rows: Row[] }
type Draft = { variantId?: number | string; draftKey?:string; createMissingVariant?:boolean;
  productId?:number|string;productName?:string;category?:'adult'|'child';gender?:string;
  material?:string;length?:string;color?:string;size?:string;
  quantity?: number; touched?: boolean }
type Props = {
  durable?:{current:boolean}
  recoverPrint?:()=>Promise<boolean>
  progress?:import('../movementBatch').BatchProgress
  parkedInput?: boolean
  askActionConfirmation: (message: string) => Promise<boolean>
  mode: Mode; source: 'warehouse' | 'boutique'; targetSource: 'warehouse' | 'boutique'
  targetQuantity: (variantId: string | number) => number; onSwap: () => void
  groups: Group[]; draft: Draft[]
  busy: boolean; loading: boolean; error: string; saveError: string; reason: string; isAdmin: boolean
  blockedTransferSource: 'warehouse'|'boutique'|null; onOpenStocktake:(source:'warehouse'|'boutique')=>void
  newVariantWorkspace: ReactNode; extraArrival: { rows: number; totalQuantity: number; validationError?: string }
  colorSuggestions: string[]; sizeSuggestions: string[]; childAgeSuggestions: string[]
  onInlineArrivalVariant: (seed: {productId:number|string;productName:string;category:'adult'|'child';gender:string;material:string;length:string;color:string;size:string;quantity:number})=>void
  onInlineCorrectionVariant: (seed: {productId:number|string;productName:string;category:'adult'|'child';gender:string;material:string;length:string;color:string;size:string;quantity:number})=>void
  onMode: (mode: Mode | 'transfer') => void
  onSource: (source: 'warehouse' | 'boutique') => void
  onReason: (value: string) => void
  onQuantity: (row: Row, value: string) => void
  onSave: (unitBarcodes?: string[]) => Promise<unknown>; onClear: () => void; onRefresh: () => void
  arrivalPrintAvailable?: boolean
  arrivalCompletion?: { operationId: string; source: 'warehouse'|'boutique'; variants: number; units: number } | null
  arrivalLabelPrinter?: ReactNode; onFinishArrivalResult?: () => void
}
const names = {
  arrival: { title: 'Приход', action: 'Оформить приход', input: 'Пришло', detail: 'Введите количество поступивших вещей.' },
  writeoff: { title: 'Списание', action: 'Подтвердить списание', input: 'Списать', detail: 'Введите количество списываемых вещей.' },
  manual_set: { title: 'Корректировка', action: 'Сохранить корректировку', input: 'Фактически', detail: 'Введите итоговый остаток.' },
  transfer: { title: 'Перемещение', action: 'Подтвердить перемещение', input: 'Переместить', detail: 'Впишите, сколько вещей перемещаете.' },
} as const
const int = (value: unknown) => Number.isFinite(Number(value)) ? Math.trunc(Number(value)) : 0
const movementInput = (mode:Mode, item:Draft|undefined) => displayQuantityInput(mode==='transfer'?'writeoff':mode,item)
const sourceName = (s: string) => s === 'boutique' ? 'Бутик' : 'Склад'
function positionKey(row: Row) { return [row.material || 'СТАНДАРТ', row.length || 'СТАНДАРТ', row.audienceType || 'adult', row.gender || ''].join('::') }
function positionLabel(row: Row) {
  const parts = [row.material, row.length].filter(v => v && v !== 'СТАНДАРТ')
  const audience = [row.audienceType === 'child' ? 'Детский' : '', row.gender].filter(Boolean)
  return [...parts, ...audience].join(' · ') || 'Стандартное исполнение'
}
function positions(rows: Row[]) {
  const map = new Map<string, { key: string; label: string; rows: Row[] }>()
  for (const row of rows) {
    const key = positionKey(row)
    const current = map.get(key) || { key, label: positionLabel(row), rows: [] }
    current.rows.push(row)
    map.set(key,current)
  }
  return [...map.values()]
}

export function InventoryUnifiedQuantityWorkspace(p: Props) {
  const { mode, source, targetSource, groups: baseGroups, draft, busy, loading, error, saveError, blockedTransferSource, reason, isAdmin, newVariantWorkspace, extraArrival } = p
  const groups=useMemo(()=>mode!=='manual_set'||!draft.some(i=>i.draftKey)?baseGroups:baseGroups.map(group=>({
    ...group,
    rows:[...group.rows,...(mode==='manual_set' ? draft.filter(item=>
      item.createMissingVariant && item.draftKey
      && String(item.productId)===String(group.productId || group.rows[0]?.productId)).map(item=>({
        variantId:item.draftKey!,draftKey:item.draftKey,productId:item.productId!,
        productName:item.productName||group.productName,
        audienceType:item.category||'adult',gender:item.gender||'',
        material:item.material||'СТАНДАРТ',length:item.length||'СТАНДАРТ',
        color:item.color||'',size:item.size||'',quantity:0,reservedQuantity:0,
      })) : [])],
  })),[baseGroups,draft,mode])
  const [startSearch, setStartSearch] = useState('')
  // Keep selections and the stage for each location, matching the non-destructive
  // source switching behavior of the stocktake screen.
  type Stage = 'select' | 'quantities' | 'review' | 'complete'
  const [selectedBySource,setSelectedBySource] = useState<Record<string,string[]>>({})
  const [currentBySource,setCurrentBySource] = useState<Record<string,string>>({})
  const [stageBySource,setStageBySource] = useState<Record<string,Stage>>({})
  const selected = selectedBySource[source] || []
  const current = currentBySource[source] || ''
  const stage = stageBySource[source] || 'select'
  const setSelected = (next: string[] | ((prev: string[])=>string[])) =>
    setSelectedBySource(old=>({...old,[source]:typeof next==='function'?next(old[source]||[]):next}))
  const setCurrent = (next:string) => setCurrentBySource(old=>({...old,[source]:next}))
  const setStage = (next:Stage) => setStageBySource(old=>({...old,[source]:next}))
  const [productSearch, setProductSearch] = useState('')
  const [newVariant, setNewVariant] = useState(false)
  const [firstVariant, setFirstVariant] = useState({
    gender: '', material: '', length: '',
    color: '', size: '', quantity: '',
  })
  useEffect(() => {
    setFirstVariant({ gender: '', material: '', length: '', color: '', size: '', quantity: '' })
  }, [current, source, mode])
  const [inline, setInline] = useState<{ positionKey:string; color:string; kind:'size'|'color'; size:string; quantity:string; gender?:string } | null>(null)
  const [notice, setNotice] = useState('')
  const [retryPrint,setRetryPrint]=useState<'ready'|'loading'|'failed'>('ready')
  const [showArrivalPrint, setShowArrivalPrint] = useState(false)
  const [lastArrival, setLastArrival] = useState<{ source: 'warehouse' | 'boutique'; variants: number; units: number } | null>(null)
  const resultHeadingRef = useRef<HTMLHeadingElement | null>(null)
  const observedArrivalCompletion = useRef<string | null>(null)
  const [cameraOpen,setCameraOpen]=useState(false)
  const scanArea=useRef<HTMLDivElement>(null)
  const resultArea=useRef<HTMLElement>(null)
  const [lastScan,setLastScan]=useState<{row:Row;previous:string;quantity:number}|null>(null)
  const operationGateRef=useRef(new StocktakeCameraScanGate())
  const [scanCode, setScanCode] = useState('')
  const scanInputRef = useRef<HTMLInputElement>(null)
  const scanContext=mode+':'+source+':'+targetSource
  const [missed,setMissed]=useState(0)
  const [scanInputError,setScanInputError]=useState('')
  const [scanNotice,setScanNotice]=useState('')
  const index=useMemo(()=>localSkuIndex(baseGroups),[baseGroups])
  const clearScans=()=>{
    operationGateRef.current.reset()
    setCameraOpen(false);setLastScan(null);setMissed(0);setScanCode('');setScanNotice('');setScanInputError('')
  }
  useEffect(clearScans,[scanContext])
  const byGroup=useMemo(()=>new Map(groups.map(g=>[g.key,g])),[groups])
  const chosen = useMemo(() => selected.map(key => byGroup.get(key))
    .filter((g): g is Group => Boolean(g)), [selected, byGroup])
  const activeGroup = chosen.find(g => g.key === current) || chosen[0] || null
  const draftMap = useMemo(() => new Map(draft.filter(item => item.variantId || item.draftKey)
    .map(item => [String(item.draftKey || item.variantId), item])), [draft])
  const allRows = useMemo(() => new Map(groups.flatMap(g => g.rows.map(r => [String(r.variantId), r] as const))), [groups])
  const entries = useMemo(() => draft.filter(item => (item.variantId || item.draftKey) &&
    (mode === 'manual_set' ? item.touched : int(item.quantity) > 0))
    .map(item => ({ row: allRows.get(String(item.draftKey || item.variantId)), quantity: int(item.quantity) }))
    .filter((item): item is { row: Row; quantity: number } => Boolean(item.row)), [draft, allRows, mode])
  const changed = entries.length + (mode === 'arrival' ? extraArrival.rows : 0)
  const unselected = useMemo(() => groups.filter(g => g.productName.toLocaleLowerCase('ru').includes(startSearch.toLocaleLowerCase('ru').trim())).slice(0,180),[groups,startSearch])
  const searchableChosen = chosen.filter(g => g.productName.toLocaleLowerCase('ru').includes(productSearch.toLocaleLowerCase('ru').trim()))
  const groupIndex = chosen.findIndex(g => g.key === activeGroup?.key)
  const filledGroup = (g: Group) => g.rows.filter(r => movementInput(mode,draftMap.get(String(r.variantId))) !== '').length
  const unavailable=draft.filter(i=>(i.variantId||i.draftKey) &&
    (mode==='manual_set'?i.touched:int(i.quantity)>0) && !allRows.has(String(i.draftKey||i.variantId)))
  const ready = changed > 0 && !unavailable.length && !loading && !error
  // Return to the editable list after a reload, including zero-count corrections.
  useEffect(()=>{
    if(!entries.length||loading||error||selected.length||stage!=='select')return
    const keys=groups.filter(g=>g.rows.some(r=>draftMap.has(String(r.variantId)))).map(g=>g.key)
    if(keys.length){setSelected(keys);setCurrent(keys[0]);setStage('quantities')}
  },[groups,loading,error,stage,selected.length,entries.length])

  useEffect(() => {
    const completed = p.arrivalCompletion
    if (mode !== 'arrival' || !completed?.operationId ||
      observedArrivalCompletion.current === completed.operationId) return
    observedArrivalCompletion.current = completed.operationId
    setRetryPrint('ready')
    setLastArrival({
      source: completed.source,
      variants: completed.variants,
      units: completed.units,
    })
    setShowArrivalPrint(false)
    setStage('complete')
  }, [mode, p.arrivalCompletion?.operationId])
  useEffect(() => {
    if (mode !== 'arrival' || stage !== 'complete') return
    const frame = window.requestAnimationFrame(() => {
      resultHeadingRef.current?.scrollIntoView({ behavior: 'auto', block: 'start' })
      resultHeadingRef.current?.focus({ preventScroll: true })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [mode, stage])
  useEffect(() => {
    if(stage === 'review' && !busy && !changed) {
      setStage('select');setSelected([]);setCurrent('');setNotice('')
    }
  },[stage,busy,changed])

  async function toggleProduct(key: string) {
    const remove = selected.includes(key)
    if(remove) {
      const g = groups.find(item => item.key === key)
      const filled = (g?.rows || []).filter(row => movementInput(mode,draftMap.get(String(row.variantId))) !== '')
      if(filled.length && !(await p.askActionConfirmation('Убрать товар и очистить ' + filled.length + ' введённых значений?'))) return
      for(const row of filled) p.onQuantity(row,'')
    }
    setSelected(old => remove ? old.filter(k => k !== key) : [...old,key])
    if(!remove) setCurrent(key)
  }
  async function setSource(next: 'warehouse' | 'boutique') {
    if(next === source)return
    if(mode === 'arrival' && extraArrival.rows>0 &&
      !(await p.askActionConfirmation('Есть несохранённые новые варианты прихода. При смене точки они будут очищены. Продолжить?'))) return
    p.onSource(next)
    setNotice('')
  }
  async function reset() {
    if((changed||unavailable.length) && !(await p.askActionConfirmation('Очистить все несохранённые количества и сканы?')))return
    p.onClear();setStage('select');setSelected([]);setCurrent('');setProductSearch('');setStartSearch('');setNewVariant(false);setNotice('');clearScans()
  }
  function addInlineVariant(sample:Row) {
    if(!inline)return
    if(mode!=='arrival'&&mode!=='manual_set')return
    // «Без цвета» is an explicit catalog value, not an empty invalid input.
    const color=inline.color.trim()
    const gender=sample.gender || inline.gender || ''
    const size=inline.size.trim(),quantity=Number(inline.quantity)
    if(!color||!['ЖЕН','МУЖ','БЕЗ ПОЛА'].includes(gender)||!size||inline.quantity.trim()===''||!Number.isInteger(quantity)||quantity<(mode==='manual_set'?0:1)||quantity>999999){
      setNotice('Выберите пол, цвет, размер и целое количество от '+(mode==='manual_set'?'0':'1')+' до 999999.');return
    }
    if(activeGroup?.rows.some(row=>positionKey(row)===inline.positionKey &&
      (row.color||'').trim().toLocaleLowerCase('ru')===color.toLocaleLowerCase('ru') &&
      (row.size||'').trim().toLocaleLowerCase('ru')===size.toLocaleLowerCase('ru'))){
      setNotice('Такой вариант уже есть выше. Введите количество в его ячейку.');return
    }
    const seed={
      productId:sample.productId, productName:sample.productName,
      category:(sample.audienceType==='child'?'child':'adult') as 'child'|'adult', gender,
      material:sample.material||'СТАНДАРТ', length:sample.length||'СТАНДАРТ',
      color,size,quantity,
    }
    if(mode==='manual_set')p.onInlineCorrectionVariant(seed)
    else p.onInlineArrivalVariant(seed)
    setInline(null);setNotice('')
  }
  function addFirstCatalogVariant(group: Group) {
    if ((mode !== 'arrival' && mode !== 'manual_set') || !group.productId) return
    const category: 'adult' | 'child' = group.category === 'child' ? 'child' : 'adult'
    const gender = firstVariant.gender.trim().toUpperCase()
    const quantity = Number(firstVariant.quantity)
    if (!['ЖЕН','МУЖ','БЕЗ ПОЛА'].includes(gender)
      || !firstVariant.material.trim() || !firstVariant.length.trim() || !firstVariant.color.trim()
      || !firstVariant.size.trim()
      || firstVariant.quantity.trim() === ''
      || !Number.isInteger(quantity) || quantity < (mode === 'arrival' ? 1 : 0)
      || quantity > 999999) {
      setNotice('Укажите пол, цвет, материал, длину, размер и корректное количество. Для отсутствующей характеристики выберите «Без пола», «Без цвета», «Без размера» или «Стандарт».')
      return
    }
    const seed = {
      productId: group.productId, productName: group.productName, category, gender,
      material: firstVariant.material.trim() || 'СТАНДАРТ',
      length: firstVariant.length.trim() || 'СТАНДАРТ',
      color: firstVariant.color.trim().toUpperCase(), size: firstVariant.size.trim(),
      quantity,
    }
    if (mode === 'manual_set') p.onInlineCorrectionVariant(seed)
    else p.onInlineArrivalVariant(seed)
    setFirstVariant(old => ({ ...old, color: '', size: '', quantity: '' }))
    setNotice('')
  }

  const counting=stage==='select'||stage==='quantities'
  function capture(raw:string){
    if(!raw.trim())return false
    try{
      if(!counting||busy||loading||error)throw Error('Дождитесь загрузки и откройте ввод количества.')
      const {row,key,quantity}=localMovementScan(raw,mode,index,draftMap)
      const previous=movementInput(mode,draftMap.get(String(row.variantId)))
      // Commit the quantity and its tab backup before processing another HID suffix.
      flushSync(()=>{
        p.onQuantity(row,String(quantity))
        setLastScan({row,previous,quantity})
        setSelected(old=>old.includes(key)?old:[...old,key])
        setCurrent(key);setStage('quantities')
        setScanCode('');setScanInputError('');setScanNotice('')
      })
      if(p.durable?.current===false){
        scanSignal(false)
        setScanInputError('Товар добавлен только на экране. Не закрывайте вкладку до сохранения.')
      }else scanSignal(true)
      return true
    }catch(cause){
      scanSignal(false);setMissed(n=>n+1)
      setScanInputError('Скан не учтён. '+(cause instanceof Error?cause.message:'Проверьте этикетку.'))
      return false
    }
  }
  function submitScanInput(raw:string){
    if(capture(raw)){
      if(scanInputRef.current)scanInputRef.current.value=''
    }else if(raw.trim())scanInputRef.current?.select()
  }
  function scanFromCamera(raw:string){
    const ok=capture(raw)
    if(ok)try{navigator.vibrate?.(35)}catch{/* optional */}
    return ok
  }
  useWarehouseScanner(scanArea,!p.progress&&!cameraOpen&&stage!=='complete',submitScanInput,scanContext)
  useEffect(()=>{
    if(cameraOpen||(!lastScan&&!scanInputError))return
    const area=resultArea.current
    if(area&&area.getBoundingClientRect().top<0)area.scrollIntoView({block:'nearest'})
  },[lastScan,scanInputError,cameraOpen])
  const partCount=Math.ceil(changed/(mode==='transfer'?60:100))
  const unitTotal=entries.reduce((sum,item)=>sum+item.quantity,0)+(mode==='arrival'?extraArrival.totalQuantity:0)
  const last=lastScan && movementInput(mode,draftMap.get(String(lastScan.row.variantId)))===String(lastScan.quantity) ? lastScan : null
  function undoScan(){
    if(!last||busy)return
    p.onQuantity(last.row,last.previous)
    setLastScan(null)
    setScanNotice('Последний скан отменён.')
  }
  const undoButton=<button className="count-link" type="button" disabled={busy} onClick={undoScan}>Отменить +1</button>
  const countRows=entries.map(({row,quantity})=>{
    const before=int(row.quantity)
    const outgoing=mode==='transfer'||mode==='writeoff'
    const shortage=int(row.reservedQuantity)-(outgoing?before-quantity:quantity)
    const warning=outgoing && quantity>before ? 'Больше остатка на '+(quantity-before)+' шт.'
      : mode!=='arrival' && shortage>0 ? 'Не хватит для резерва · '+shortage+' шт.' : undefined
    return {id:String(row.variantId),name:row.productName,quantity,warning,
      details:[row.color,row.size&&'Размер '+row.size,row.audienceType==='child'&&'Детский',
        row.gender,row.material,row.length].filter(x=>x&&x!=='СТАНДАРТ').join(' · ')}
  })
  const batch = (expanded=false) => changed ? <CountedItems
    key={scanContext} rows={countRows} expanded={expanded}
    extra={mode==='arrival'?extraArrival.rows:0} absolute={mode==='manual_set'}
    disabled={busy||loading||!!error}
    recentId={last ? String(last.row.variantId) : undefined} undo={undoButton}
    onChange={(id,value)=>{
      const row=allRows.get(id)
      if (!row || busy) return
      setLastScan(null);setScanNotice('')
      p.onQuantity(row,value)
    }}/> : null
  const resultLine=cameraOpen&&last&&!scanInputError
    ? <div className="wh-result" role="status">
        <div><strong>{[last.row.productName,last.row.color,last.row.size&&'Размер '+last.row.size].filter(Boolean).join(' · ')}</strong>
        <small>{positionLabel(last.row)} · +1 · {names[mode].input} {last.quantity} шт.</small></div>
        <button className="secondary compact" type="button" disabled={busy} onClick={undoScan}>Отменить +1</button>
      </div> : null

  function review() {
    setCameraOpen(false)
    if (mode === 'arrival' && extraArrival.validationError) {setNotice(extraArrival.validationError);return}
    if(unavailable.length||loading||error){setNotice('Сначала сверьте список с остатками.');return}
    if(!changed){setNotice('Введите количество хотя бы в одной ячейке.');return}
    if(missed){setNotice('Сверьте неучтённые сканы.');return}
    setNotice('');setStage('review')
  }
  if(p.progress)return <section className="stocktake-inline-notice" role="status">
    <strong>{names[mode].title} · {sourceName(source)}</strong>
    <p>Подтверждено позиций: {p.progress.done} из {p.progress.total}.</p>
    {busy?<p>Сохраняю…</p>:<>
      {saveError&&<p role="alert">{saveError}</p>}
      <p>Не сканируйте заново. Повторная отправка той же части не меняет количество дважды.</p>
      <button type="button" className="primary" onClick={()=>void p.onSave().then(saved=>{
        if(saved===true&&mode!=='arrival'){clearScans();setSelected([]);setCurrent('');setStage('select')}
      })}>Продолжить сохранение</button>
    </>}
  </section>
  if (mode === 'arrival' && stage === 'complete') return <section
    className="inventory-arrival-finished" aria-label="Результат сохранённого прихода">
    <div className="inventory-arrival-result-head">
      <span className="inventory-arrival-result-mark" aria-hidden="true">✓</span>
      <div>
        <span className="stocktake-step-kicker">Операция завершена</span>
        <h3 tabIndex={-1} ref={resultHeadingRef}>Приход сохранён</h3>
        <p>{sourceName(lastArrival?.source || source)} · вариантов {lastArrival?.variants || 0} ·
          {' '}{lastArrival?.units || 0} шт. Операция записана; повторно оформлять приход не нужно.</p>
      </div>
    </div>
    {!showArrivalPrint ? <>
      <h4>Распечатать этикетки для поступивших товаров?</h4>
      <p className="inventory-arrival-result-help">Печать не обязательна и не влияет на приход.
        Выбранные товары и количества уже подставлены, исправлять их вручную не потребуется.</p>
      <div className="inventory-arrival-result-actions">
        <button type="button" className="primary" disabled={!p.arrivalPrintAvailable}
          onClick={() => setShowArrivalPrint(true)}>Распечатать этикетки</button>
        {!p.arrivalPrintAvailable&&p.recoverPrint&&<button type="button" className="secondary" disabled={retryPrint==='loading'} onClick={async()=>{
          setRetryPrint('loading')
          try{
            if(await p.recoverPrint?.()){setRetryPrint('ready');setShowArrivalPrint(true)}
            else setRetryPrint('failed')
          }catch{setRetryPrint('failed')}
        }}>{retryPrint==='loading'?'Проверяю…':'Загрузить этикетки заново'}</button>}
        <button type="button" className="secondary" disabled={retryPrint==='loading'} onClick={() => {
          setShowArrivalPrint(false)
          p.onFinishArrivalResult?.()
          setStage('select')
          setSelected([])
          setCurrent('')
        }}>Завершить без печати</button>
      </div>
      {!p.arrivalPrintAvailable ? <p className="inventory-arrival-result-note" role="note">
        {retryPrint==='failed'?'Не удалось проверить все позиции. ':'Печатный список для этого прихода сейчас недоступен. '} Приход уже сохранён;
        позже можно распечатать этикетки через «Штрихкоды» или историю прихода.
      </p> : null}
    </> : <>
      <div className="inventory-arrival-print-actions">
        <button type="button" className="secondary compact" onClick={() => setShowArrivalPrint(false)}>
          ← К результату прихода
        </button>
        <button type="button" className="secondary compact" onClick={() => {
          setShowArrivalPrint(false)
          p.onFinishArrivalResult?.()
          setStage('select')
          setSelected([])
          setCurrent('')
        }}>Готово, вернуться к операциям</button>
      </div>
      {p.arrivalLabelPrinter}
    </>}
  </section>

  return <div className="inventory-stocktake-panel stocktake-human-panel stocktake-session-v188e stocktake-reused-operations"
    ref={scanArea} data-unified-operation={mode}>
    <div className="stocktake-e-start stocktake-e-start-v5 w6-operation-switch">
      <div className="stocktake-start-modes stocktake-start-modes-v5">
        {([['arrival','Приход','Прибавить к остатку'],['writeoff','Списание','Вычесть из остатка'],
          ['manual_set','Корректировка','Установить фактический остаток'],['transfer','Перемещение','Между точками']] as const)
          .filter(([key]) => key !== 'arrival' || isAdmin).map(([key,label,hint]) =>
            <button type="button" key={key} className={'stocktake-start-mode '+(mode === key?'is-active':'')}
              disabled={busy} onClick={async () => {
                if(key === mode)return
                if((changed||p.parkedInput||reason||unavailable.length) && !(await p.askActionConfirmation('Сменить операцию? Неотправленные данные этого режима будут очищены.')))return
                p.onMode(key)
              }}><strong>{label}</strong><span>{hint}</span></button>)}
      </div>
    </div>

    <div className="w7-operation-location">
      {mode!=='transfer' ? <>
        <strong>Точка операции</strong>
        <div className="stocktake-source-switch stocktake-source-switch-v5" role="tablist" aria-label="Место операции">
          {(['warehouse','boutique'] as const).map(key=><button type="button" role="tab" key={key}
            aria-selected={source===key} className={source===key?'is-active':''} disabled={busy}
            onClick={()=>void setSource(key)}>{sourceName(key)}</button>)}
        </div>
      </> : <div className="w7-transfer-target">
        <strong>{sourceName(source)} → {sourceName(targetSource)}</strong>
        <button type="button" className="secondary compact" disabled={busy} onClick={async()=>{if(changed&&!(await p.askActionConfirmation('Сменить направление? Введённые количества перемещения будут очищены.')))return;p.onSwap()}}>⇄ Развернуть</button>
      </div>}
    </div>
    {mode==='transfer'&&blockedTransferSource&&<div className="w8-transfer-stocktake-lock" role="alert">
      <div><strong>Перемещение временно недоступно</strong>
        <p>В точке «{sourceName(blockedTransferSource)}» идёт ревизия. Чтобы результаты пересчёта оставались точными, сначала завершите или отмените её.</p>
        <small>Ваш выбранный товар и введённые числа останутся в форме, пока вы не измените направление или операцию.</small></div>
      <button className="secondary compact" type="button" onClick={()=>p.onOpenStocktake(blockedTransferSource)}>Открыть проверку</button>
    </div>}
    {loading && <div className="stocktake-inline-notice" role="status">Обновляю варианты и остатки выбранной точки…</div>}
    {error && <div className="stocktake-inline-notice w6-notice-error" role="alert">{error}
      <button className="secondary compact" type="button" onClick={p.onRefresh}>Обновить список</button></div>}
    {!loading&&!error&&unavailable.length>0&&<div className="stocktake-inline-notice w6-notice-error" role="alert">
      <strong>Нет в списке точки</strong>
      {unavailable.map(i=><div key={i.draftKey||i.variantId}>
        {[i.productName,i.color,i.size].filter(Boolean).join(' · ')} × {i.quantity}
        <button type="button" className="secondary compact" disabled={busy} onClick={()=>{
          p.onQuantity({...i,variantId:i.variantId||i.draftKey!,productId:i.productId||'',productName:i.productName||''},'')
        }}>Убрать из операции</button></div>)}
      <button type="button" className="secondary compact" disabled={busy} onClick={p.onRefresh}>Обновить остатки</button>
    </div>}
    {counting&&<section className="wh-scan" ref={resultArea} aria-label="Добавление товаров">
      <div className="wh-line"><strong>{mode==='manual_set'?'Считать по штрихкоду':'Добавить по штрихкоду'}</strong>
        <span title={mode==='transfer'?'Количество вещей, переносимых в другую точку.':names[mode].detail}>{mode==='manual_set'?'Посчитано':'Всего'} · {unitTotal} шт.</span></div>
      <form className="operation-barcode-form wh-entry" onSubmit={event=>{event.preventDefault();submitScanInput(scanInputRef.current?.value??scanCode)}}>
        <input ref={scanInputRef} aria-label="Штрихкод товара" value={scanCode} onChange={event=>setScanCode(event.target.value)}
          onKeyDown={event=>{
            if (event.key==='Enter'&&event.repeat) {event.preventDefault();return}
            if ((event.key==='Enter'||event.key==='Tab')&&!event.nativeEvent.isComposing&&normalizeWarehouseBarcodeInput(event.currentTarget.value)){
              event.preventDefault();submitScanInput(event.currentTarget.value)
            }
          }}
          autoComplete="off" spellCheck={false} placeholder="Сканер или ввод кода" disabled={busy||loading||!!error}/>
        {scanCode.trim()&&<button type="submit" className="secondary compact" disabled={busy||loading||!!error}>Добавить +1</button>}
        <button type="button" className="secondary compact warehouse-scan-camera-action" disabled={busy||loading||!!error} onClick={()=>{setScanNotice('');setScanInputError('');setCameraOpen(true)}}>Камера</button>
      </form>
      <small>{mode==='manual_set'?'Первый скан — 1 шт. Каждый следующий прибавляет 1 к введённому количеству.':'Один скан — 1 шт. Количество можно изменить вручную.'}</small>
      {missed>0&&!cameraOpen&&<div role="alert" className="stocktake-barcode-error">
        Не учтено сканов: {missed}. Сверьте список.
        <button type="button" className="secondary compact" onClick={()=>{setMissed(0);setScanInputError('')}}>Проверено</button>
      </div>}
      {!cameraOpen&&scanInputError&&<div className="stocktake-barcode-error" role="alert">{scanInputError}</div>}
      {cameraOpen?<WarehouseBarcodeCamera key={mode+':'+source+':'+targetSource} gate={operationGateRef.current} busy={busy||loading||!!error} onRead={scanFromCamera} onClose={()=>setCameraOpen(false)}
          title={names[mode].title+' · '+unitTotal+' шт.'} batch={batch(true)}
          feedback={<>{resultLine}
            {scanNotice&&<div role="status">{scanNotice}</div>}
            {scanInputError&&<div className="stocktake-barcode-error" role="alert">{scanInputError}</div>}
          </>}/>:null}
      {!cameraOpen&&scanNotice&&<div className="stocktake-barcode-notice" role="status">{scanNotice}</div>}
      {!cameraOpen&&batch()}
    </section>}
    {!loading && !error && (stage === 'select' ? <>
      <section className="stocktake-e-start stocktake-e-start-v5">
        <div className="stocktake-start-intro">
          <h4>Выбрать вручную</h4>
        </div>
        <div className="stocktake-selective-picker stocktake-selective-picker-v5 stocktake-selective-picker-w5">
          <div className="stocktake-selective-head">
            <label><span>Найдите товар</span><input value={startSearch} onChange={e => setStartSearch(e.target.value)}
              placeholder="Название товара…" /></label>
            <div className="stocktake-selective-count">
              <strong>{chosen.length ? 'Выбрано товаров · '+chosen.length : 'Выберите товары'}</strong>
              <span>{chosen.length ? chosen.reduce((n,g)=>n+g.rows.length,0)+' вариантов' : 'Можно выбрать несколько'}</span>
            </div>
          </div>
          {!!chosen.length && <div className="stocktake-selective-queue">
            <div className="stocktake-selective-queue-head"><div><strong>Вы будете изменять</strong>
              <span>Товаров · {chosen.length}</span></div>
              <button className="ghost compact" type="button" disabled={busy} onClick={async () => {
                if(changed && !(await p.askActionConfirmation('Очистить выбранные товары и числа?')))return
                for(const g of chosen) for(const row of g.rows) if(movementInput(mode,draftMap.get(String(row.variantId)))!=='')p.onQuantity(row,'')
                setSelected([]);setCurrent('')
              }}>Очистить</button>
            </div>
            <div className="stocktake-selective-chips">
              {chosen.map(g => <button type="button" className="stocktake-selective-chip" key={g.key}
                title="Убрать товар" onClick={() => toggleProduct(g.key)}><span>{g.productName}</span><small>{g.rows.length} поз.</small><b aria-hidden="true">×</b></button>)}
            </div>
          </div>}
          <div className="stocktake-selective-list stocktake-selective-list-v5">
            {unselected.length ? unselected.map(g => <StocktakeProductChoice key={g.key}
              name={g.productName} description={(g.rows.length ? g.rows.length+' поз.' : 'Пока нет вариантов')+' '+(selected.includes(g.key)?'· выбрано':'')}
              checked={selected.includes(g.key)} onToggle={() => toggleProduct(g.key)} />)
              : <div className="stocktake-product-list-empty">По поиску ничего не найдено.</div>}
          </div>
          {groups.length > unselected.length && <small>Чтобы найти другие товары, уточните название в поиске.</small>}
        </div>
        {mode === 'arrival' && isAdmin && <div className="w6-stocktake-new">
          <button className="secondary compact" type="button" onClick={()=>setNewVariant(!newVariant)}>
            {newVariant?'− Скрыть создание варианта':'+ Нужного товара или варианта нет в каталоге'}
          </button>
          {newVariant && <div className="w6-stocktake-new-content">
            <p>Создание нового варианта выполняется отдельно; для существующих выбирайте размеры в таблице ревизии.</p>
            {newVariantWorkspace}
          </div>}
        </div>}
        {notice&&<div className="stocktake-inline-notice w6-notice-error" role="alert">{notice}</div>}
        <div className="stocktake-start-submit"><div>
          {chosen.length ? 'Выбрано товаров · '+chosen.length : mode === 'arrival' && extraArrival.rows>0 ? 'Можно принять только новые варианты' : 'Выберите хотя бы один товар'}
        </div><button type="button" className="primary stocktake-e-start-button"
          disabled={busy || (!chosen.length && !(mode === 'arrival' && extraArrival.rows>0))}
          onClick={() => {if(!chosen.length){review();return}setCurrent(chosen[0]?.key||'');setStage('quantities')}}>
          {chosen.length?'К количествам · '+chosen.length:mode==='arrival'&&extraArrival.rows?'Проверить новые варианты прихода':'К количествам'}
        </button></div>
      </section>
    </> : stage === 'quantities' ? <>
      <div className="stocktake-sticky-progress wh-operation-actions">
        <button className="secondary compact" type="button" onClick={() => setStage('select')}>Выбрать вручную</button>
        <button className="secondary compact" type="button" onClick={reset} disabled={busy}>Очистить</button>
        <button className="primary compact stocktake-review-button" type="button" disabled={!ready||busy}
          onClick={review}>Проверить результат</button>
      </div>
      {mode==='manual_set'&&<div className="w8-correction-hint">
        Укажите фактический остаток. Пустое поле оставит количество без изменений, 0 обнулит остаток.
      </div>}
      <div className="stocktake-counting-shell" data-single={chosen.length===1||undefined}>
        <aside className="stocktake-counting-sidebar">
          <div className="stocktake-product-browser stocktake-product-browser-v5">
            <div className="stocktake-product-browser-title"><strong>Товары</strong>
              <span>{groupIndex+1} / {chosen.length}</span></div>
            <label className="stocktake-product-filter stocktake-product-filter-v5">
              <input value={productSearch} onChange={e=>setProductSearch(e.target.value)} placeholder="Найти товар…" />
            </label>
            <div className="stocktake-product-list stocktake-product-list-v5" role="listbox" aria-label="Товары текущей операции">
              {searchableChosen.map(g=> <button type="button" role="option" key={g.key}
                aria-selected={activeGroup?.key===g.key} className={activeGroup?.key===g.key?'is-active':''}
                onClick={()=>setCurrent(g.key)}><span>{g.productName}</span>
                <small>{filledGroup(g)?filledGroup(g)+' введено':g.rows.length+' поз.'}</small></button>)}
            </div>
          </div>
        </aside>
        <div className="stocktake-counting-main">
          <label className="stocktake-mobile-product-select"><span>Текущий товар</span>
            <select value={activeGroup?.key||''} onChange={e=>setCurrent(e.target.value)}>
              {chosen.map(g=><option key={g.key} value={g.key}>{g.productName} · {filledGroup(g)} введено</option>)}
            </select></label>
          {activeGroup ? <section className="stocktake-e-work-card stocktake-e-work-card-calm">
            <div className="stocktake-e-product-nav stocktake-e-product-nav-calm stocktake-e-product-nav-v5">
              <div>{chosen.length>1&&<span>Товар {groupIndex+1} из {chosen.length}</span>}<h4>{activeGroup.productName}</h4>
                <small className="stocktake-current-product-status">{filledGroup(activeGroup)} из {activeGroup.rows.length} позиций заполнено</small></div>
              <div className="stocktake-product-step-actions">
                <button className="ghost compact" type="button" disabled={groupIndex<=0}
                  onClick={()=>setCurrent(chosen[groupIndex-1].key)}>← <span>Пред.</span></button>
                <button className="ghost compact" type="button" disabled={groupIndex>=chosen.length-1}
                  onClick={()=>setCurrent(chosen[groupIndex+1].key)}><span>След.</span> →</button>
              </div>
            </div>
            <div className="stocktake-e-positions stocktake-e-positions-compact">
              {!activeGroup.rows.length && <div className="stocktake-inline-add-panel w7-inline-arrival">
                <strong>В каталоге есть «{activeGroup.productName}», но пока нет ни одного варианта.</strong>
                {(mode === 'arrival' || mode === 'manual_set') && activeGroup.productId ? <>
                  <p>{mode === 'arrival' ? 'Создайте первый вариант прямо в приходе.' : 'Укажите первый вариант и его фактический остаток.'}</p>
                  <div className="inventory-arrival-common-grid">
                    {<label>Пол <select value={firstVariant.gender} onChange={e=>setFirstVariant(old=>({...old,gender:e.target.value}))}>
                        <option value="">Выберите пол</option><option value="ЖЕН">ЖЕН</option><option value="МУЖ">МУЖ</option><option value="БЕЗ ПОЛА">Без пола</option>
                      </select></label>}
                    <label>Материал <input placeholder="Стандарт или материал" value={firstVariant.material} onChange={e=>setFirstVariant(old=>({...old,material:e.target.value}))} /></label>
                    <label>Длина <input placeholder="Стандарт или длина" value={firstVariant.length} onChange={e=>setFirstVariant(old=>({...old,length:e.target.value}))} /></label>
                    <label>Цвет <input value={firstVariant.color} list="operation-first-color-values"
                      onChange={e=>setFirstVariant(old=>({...old,color:e.target.value}))} placeholder="Без цвета или цвет" />
                      <datalist id="operation-first-color-values">{[...new Set(['БЕЗ ЦВЕТА',...p.colorSuggestions])].map(value=><option key={value} value={value}/>)}</datalist>
                    </label>
                    <label>{activeGroup.category === 'child' ? 'Возраст' : 'Размер'}
                      <input value={firstVariant.size} list="operation-first-size-values"
                        onChange={e=>setFirstVariant(old=>({...old,size:e.target.value}))} placeholder="Размер" />
                      <datalist id="operation-first-size-values">{[...new Set(['БЕЗ РАЗМЕРА',...(activeGroup.category === 'child' ? p.childAgeSuggestions : p.sizeSuggestions)])].map(value=><option key={value} value={value}/>)}</datalist>
                    </label>
                    <label>{mode === 'arrival' ? 'Пришло' : 'Фактический остаток'}
                      <input type="number" min={mode === 'arrival' ? 1 : 0} step="1"
                        value={firstVariant.quantity} onChange={e=>setFirstVariant(old=>({...old,quantity:e.target.value}))} />
                    </label>
                  </div>
                  <button type="button" className="primary compact" disabled={busy}
                    onClick={()=>addFirstCatalogVariant(activeGroup)}>
                    {mode === 'arrival' ? 'Добавить в приход' : 'Добавить в корректировку'}
                  </button>
                </> : <p>Сначала оформите приход первого варианта этого товара. Списывать или перемещать несуществующую позицию нельзя.</p>}
              </div>}
              {positions(activeGroup.rows).map(position=>{
                const colors=new Map<string,Row[]>()
                for(const row of position.rows) {
                  const color=row.color || 'БЕЗ ЦВЕТА'
                  colors.set(color,[...(colors.get(color)||[]),row])
                }
                const showTitle=positions(activeGroup.rows).length>1 || !['Стандартное исполнение','ЖЕН','МУЖ','Взрослый · ЖЕН','Взрослый · МУЖ'].includes(position.label)
                return <section className={'stocktake-e-position stocktake-e-position-compact '+(!showTitle?'is-default-position':'')}
                  key={position.key}>
                  {showTitle && <div className="stocktake-e-position-title"><strong>{position.label}</strong></div>}
                  <div className="stocktake-color-groups">
                    {[...colors.entries()].map(([color,rows])=><div className="stocktake-color-group" key={position.key+color}>
                      <div className="stocktake-color-group-head"><strong>{color}</strong></div>
                      <div className="stocktake-color-group-body"><div className="stocktake-size-grid">
                        {rows.slice().sort((a,b)=>(a.size||'').localeCompare(b.size||'','ru',{numeric:true})).map(row=>{
                          const value=movementInput(mode,draftMap.get(String(row.variantId)))
                          const currentQuantity=int(row.quantity)
                          const after=value===''?currentQuantity:(mode==='transfer'?Math.max(0,currentQuantity-int(value)):previewQuantity(mode,currentQuantity,int(value)))
                          const targetBefore=mode==='transfer'?p.targetQuantity(row.variantId):0
                          const shortage=Math.max(0,int(row.reservedQuantity)-after)
                          return <StocktakeSizeCountCell key={String(row.variantId)} cellId={row.variantId}
                            size={row.size||'—'} currentQuantity={currentQuantity} value={value}
                            disabled={busy}
                            ariaLabel={activeGroup.productName+' '+color+' '+(row.size||'')+': '+names[mode].input+' · '+names[mode].detail}
                            onChange={raw=>{
                              if(raw!==''&&!/^\d{1,6}$/.test(raw))return
                              setLastScan(null);setScanNotice('');p.onQuantity(row,raw)
                            }}
                            onClear={()=>{setLastScan(null);p.onQuantity(row,'')}}>
                            {value!==''&&<span className="w6-stocktake-after">{mode==='transfer'? 'Здесь: ' : 'Будет: '}<b>{after}</b></span>}
                            {value!==''&&mode==='transfer'&&<span className="w7-transfer-after">Там: <b>{targetBefore} → {targetBefore+int(value)}</b></span>}
                            {value!==''&&shortage>0&&<span className="w6-stocktake-shortage">Резерв {int(row.reservedQuantity)} · не хватит {shortage}</span>}
                          </StocktakeSizeCountCell>
                        })}
                      {(mode === 'arrival' || mode==='manual_set') &&
                        <button type="button" className="stocktake-inline-add-trigger"
                          onClick={()=>{setNotice('');setInline(inline?.kind==='size'&&inline.positionKey===position.key&&inline.color===color?null:
                            {positionKey:position.key,color,kind:'size',size:'',quantity:mode==='manual_set'?'':'1'})}}>+ {rows[0]?.audienceType==='child'?'возраст':'размер'}</button>}
                      </div>
                      {inline?.kind==='size'&&inline.positionKey===position.key&&inline.color===color&&
                        <div className="stocktake-inline-add-panel w7-inline-arrival">
                          <div className="stocktake-inline-add-head"><strong>{mode==='arrival'?'Добавить размер при приходе':'Добавить новый размер'}</strong>
                            <button type="button" className="ghost compact" onClick={()=>setInline(null)}>×</button></div>
                          <>
                            {!rows[0]?.gender&&<label>Пол <select value={inline.gender||''} onChange={e=>setInline(v=>v&&({...v,gender:e.target.value}))}><option value="">Выберите пол</option><option value="ЖЕН">ЖЕН</option><option value="МУЖ">МУЖ</option><option value="БЕЗ ПОЛА">Без пола</option></select></label>}
                            <label>Размер
                              <select value={inline.size} onChange={e=>setInline(v=>v&&({...v,size:e.target.value}))}>
                                <option value="">Выберите размер</option>
                                {[...new Set(['БЕЗ РАЗМЕРА',...(rows[0]?.audienceType==='child'?p.childAgeSuggestions:p.sizeSuggestions)])]
                                  .filter(v=>!rows.some(r=>r.size===v)).map(v=><option key={v} value={v}>{v}</option>)}
                              </select></label>
                            <label>{mode==='manual_set'?'Фактический остаток':'Количество'} <input type="number" min={mode==='manual_set'?'0':'1'} max="999999" value={inline.quantity}
                              onChange={e=>setInline(v=>v&&({...v,quantity:e.target.value}))}/></label>
                            <button type="button" className="primary compact" onClick={()=>addInlineVariant(rows[0])}>{mode==='manual_set'?'Добавить в корректировку':'Добавить к приходу'}</button>
                          </>
                        </div>}
                      </div>
                    </div>)}
                  </div>
                  {(mode==='arrival'||mode==='manual_set')&&
                    <div className="stocktake-inline-position-footer">
                      <button type="button" className="ghost compact stocktake-inline-color-trigger"
                        onClick={()=>{setNotice('');setInline(inline?.kind==='color'&&inline.positionKey===position.key?null:
                          {positionKey:position.key,color:'',kind:'color',size:'',quantity:mode==='manual_set'?'':'1'})}}>+ цвет</button>
                      {inline?.kind==='color'&&inline.positionKey===position.key&&<div className="stocktake-inline-add-panel w7-inline-arrival">
                        <div className="stocktake-inline-add-head"><strong>Добавить новый цвет</strong>
                          <button type="button" className="ghost compact" onClick={()=>setInline(null)}>×</button></div>
                        <>
                          {!position.rows[0]?.gender&&<label>Пол <select value={inline.gender||''} onChange={e=>setInline(v=>v&&({...v,gender:e.target.value}))}><option value="">Выберите пол</option><option value="ЖЕН">ЖЕН</option><option value="МУЖ">МУЖ</option><option value="БЕЗ ПОЛА">Без пола</option></select></label>}
                          <label>Цвет <select value={inline.color} onChange={e=>setInline(v=>v&&({...v,color:e.target.value}))}>
                            <option value="">Выберите цвет</option>{[...new Set(['БЕЗ ЦВЕТА',...p.colorSuggestions])]
                              .filter(v=>!colors.has(v)).map(v=><option key={v} value={v}>{v}</option>)}
                          </select></label>
                          <label>Размер <select value={inline.size} onChange={e=>setInline(v=>v&&({...v,size:e.target.value}))}>
                            <option value="">Выберите размер</option>{[...new Set(['БЕЗ РАЗМЕРА',...(position.rows[0]?.audienceType==='child'?p.childAgeSuggestions:p.sizeSuggestions)])]
                              .map(v=><option key={v} value={v}>{v}</option>)}
                          </select></label>
                          <label>{mode==='manual_set'?'Фактический остаток':'Количество'} <input type="number" min={mode==='manual_set'?'0':'1'} max="999999" value={inline.quantity}
                            onChange={e=>setInline(v=>v&&({...v,quantity:e.target.value}))}/></label>
                          <button type="button" className="primary compact" onClick={()=>addInlineVariant(position.rows[0])}>{mode==='manual_set'?'Добавить в корректировку':'Добавить к приходу'}</button>
                        </>
                      </div>}
                    </div>}
                </section>
              })}
            </div>
            {mode==='arrival'&&isAdmin&&<div className="stocktake-current-product-actions stocktake-current-product-actions-v5">
              <button className="secondary compact" type="button" onClick={()=>setNewVariant(!newVariant)}>
                {newVariant?'− Скрыть добавление':' + Добавить новый вариант'}</button>
              <span>Если варианта нет в каталоге, его можно создать через форму прихода.</span>
            </div>}
          </section>:<div className="empty-state">Не удалось найти выбранный товар. Вернитесь к выбору.</div>}
        </div>
      </div>
      {mode==='arrival'&&isAdmin&&newVariant&&<div className="w6-stocktake-new-content">
        {newVariantWorkspace}
      </div>}
      <label className="w6-stocktake-reason">{mode==='transfer'?'Комментарий к перемещению (необязательно)':'Комментарий (необязательно)'}
        <input value={reason} onChange={e=>p.onReason(e.target.value)}
          placeholder="При необходимости поясните действие" />
      </label>
      {notice&&<div className="stocktake-inline-notice w6-notice-error" role="alert">{notice}</div>}
      <div className="stocktake-e-footer stocktake-e-footer-v4">
        <span>{changed ? 'Введено вариантов · '+changed : 'Пока нет изменений'}</span>
        <button className="primary compact stocktake-review-button" type="button" disabled={!ready||busy}
          onClick={review}>Проверить результат</button>
      </div>
    </> : <>
      <section className="stocktake-e-review-head">
        <div><span className="stocktake-step-kicker">Проверка результата</span><h4>{names[mode].title} · {sourceName(source)}</h4>
          <p>Всего {unitTotal} шт. · {changed} поз. Остатки изменятся после подтверждения.</p></div>
        <button className="secondary compact stocktake-review-back" type="button" disabled={busy}
          onClick={()=>setStage(chosen.length?'quantities':'select')}>← Исправить</button>
      </section>
       {partCount>1&&<p role="note">Сохранение по частям · {partCount}. Готовые части останутся в истории при обрыве связи.</p>}
       <div className="stocktake-e-review-list">
        {entries.map(({row,quantity})=>{
          const before=int(row.quantity),after=mode==='transfer'?Math.max(0,before-quantity):previewQuantity(mode,before,quantity)
          const reserved=int(row.reservedQuantity)
          return <div className="stocktake-e-review-row" key={String(row.variantId)}>
            <div className="stocktake-e-review-name"><strong>{row.productName}</strong>
              <span>{[positionLabel(row),row.color,row.size].filter(Boolean).join(' · ')}</span></div>
            <div className="stocktake-e-review-quantity"><span>По системе</span><strong>{before}</strong></div>
            <div className="stocktake-e-review-quantity"><span>{names[mode].input}</span><strong>{quantity}</strong></div>
            <div className="stocktake-e-review-quantity"><span>Будет</span><strong>{after}</strong>
              {after<reserved&&<small className="w6-stocktake-shortage">Резерв: {reserved}, нехватка {reserved-after}</small>}
              {mode==='transfer'&&<small className="w7-transfer-after">{sourceName(targetSource)}: {p.targetQuantity(row.variantId)} → {p.targetQuantity(row.variantId)+quantity}</small>}
              {(mode==='writeoff'||mode==='transfer')&&quantity>Math.max(0,before)&&<small className="w6-stocktake-shortage">Нужно подтвердить фактическую выдачу сверх учёта</small>}
            </div>
          </div>
        })}
        {mode==='arrival'&&extraArrival.rows>0&&<div className="stocktake-e-review-row">
          <div className="stocktake-e-review-name"><strong>Новые варианты</strong><span>Создание через форму прихода</span></div>
          <div className="stocktake-e-review-quantity"><strong>{extraArrival.rows} вариантов</strong></div>
          <div className="stocktake-e-review-quantity"><strong>+{extraArrival.totalQuantity} шт.</strong></div>
        </div>}
      </div>
      <label className="w6-stocktake-reason">{mode==='transfer'?'Комментарий к перемещению (необязательно)':'Комментарий (необязательно)'}
        <input value={reason} onChange={e=>p.onReason(e.target.value)} placeholder="При необходимости поясните действие" />
      </label>
      {notice&&<div className="stocktake-inline-notice w6-notice-error" role="alert">{notice}</div>}
      {saveError&&<div className="stocktake-inline-notice w6-notice-error w8-operation-save-error" role="alert">
        <strong>Не удалось подтвердить операцию</strong>
        <p>{saveError}</p>
        <button type="button" className="secondary compact" disabled={busy} onClick={p.onRefresh}>
          Обновить актуальные остатки
        </button>
      </div>}
      <div className="stocktake-e-review-actions"><button className="primary stocktake-finish-button" type="button"
        disabled={busy||!ready||(mode==='transfer'&&Boolean(blockedTransferSource))}
         onClick={()=>void (async()=>{
           if(!ready)return
           const saved=await p.onSave()
           if(saved===true){
             clearScans()
             if(mode==='arrival'){
               const units = entries.reduce((sum,item)=>sum+item.quantity,0)+extraArrival.totalQuantity
               setLastArrival({source,variants:entries.length+extraArrival.rows,units})
               setShowArrivalPrint(false)
               setStage('complete')
             } else {
               setStage('select');setSelected([]);setCurrent('')
             }
           }
         })()}>{busy?'Сохраняю…':names[mode].action}</button>
        <button className="secondary" type="button" disabled={busy} onClick={()=>setStage(chosen.length?'quantities':'select')}>Вернуться к вводу</button></div>
    </>)}
  </div>
}
