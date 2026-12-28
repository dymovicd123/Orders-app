import { WarehouseBarcodeCamera } from './WarehouseBarcodeCamera'
import { StocktakeCameraScanGate } from '../stocktakeCameraScanGate'
import { OperationBarcodeQueue, type OperationScanEntry } from '../operationBarcodeQueue'
import { useEffect, useMemo, useRef, useState } from 'react'
import {usePhone} from '../../../components/mobile/MobileWorkspace'
import type { ReactNode } from 'react'
import { displayQuantityInput, previewQuantity, type UnifiedQuantityMode } from '../unifiedOperationMath'
import { StocktakeProductChoice, StocktakeSizeCountCell } from './StocktakeSharedInputs'
import { normalizeWarehouseBarcodeInput } from '../../../../shared/barcode-hid.ts'
import { resolveOperationBarcode, nextSharedSkuDraftQuantity, nextCountedOperationQuantity, type OperationBarcodeLookup } from '../operationBarcodeSelection'
import '../../../styles/193-unified-inventory-operations.css'

type Mode = UnifiedQuantityMode | 'transfer'
type Row = { id?: number; draftKey?:string; variantId: number | string; productId: number | string; productName: string; gender?: string; material?: string; length?: string; color?: string; size?: string; audienceType?: string; quantity?: number; reservedQuantity?: number }
type Group = { key: string; productId?: number; category?: 'adult' | 'child'; genderScope?: string; productName: string; rows: Row[] }
type Draft = { variantId?: number | string; draftKey?:string; createMissingVariant?:boolean;
  productId?:number|string;productName?:string;category?:'adult'|'child';gender?:string;
  material?:string;length?:string;color?:string;size?:string;
  quantity?: number; touched?: boolean }
type Props = {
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
  arrival: { title: 'Приход', action: 'Оформить приход', input: 'Пришло', detail: 'Введите количество поступивших вещей: оно прибавится к остатку.' },
  writeoff: { title: 'Списание', action: 'Подтвердить списание', input: 'Списать', detail: 'Введите количество списываемых вещей: оно вычтется из остатка.' },
  manual_set: { title: 'Корректировка', action: 'Сохранить корректировку', input: 'Фактически', detail: 'Введите итоговый остаток, как в выборочной ревизии.' },
  transfer: { title: 'Перемещение', action: 'Подтвердить перемещение', input: 'Переместить', detail: 'Укажите количество для переноса между складом и бутиком. Резервы заказов не переписываются.' },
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
  const groups=useMemo(()=>baseGroups.map(group=>({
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
  const [showArrivalPrint, setShowArrivalPrint] = useState(false)
  const [lastArrival, setLastArrival] = useState<{ source: 'warehouse' | 'boutique'; variants: number; units: number } | null>(null)
  const resultHeadingRef = useRef<HTMLHeadingElement | null>(null)
  const observedArrivalCompletion = useRef<string | null>(null)
  const phone=usePhone()
  const [showScanner,setShowScanner]=useState(false)
  const [cameraOpen,setCameraOpen]=useState(false)
  const [countScans,setCountScans]=useState(false)
  const operationGateRef=useRef(new StocktakeCameraScanGate())
  const correctionUnitsRef=useRef(new Set<string>())
  const [scanCode, setScanCode] = useState('')
  const [matchedSkuId, setMatchedSkuId] = useState<number | null>(null)
  const [skuQuantityDraft, setSkuQuantityDraft] = useState('')
  const skuQuantityRef = useRef<HTMLInputElement>(null)
  const scanInputRef = useRef<HTMLInputElement>(null)
  const scanContextRef = useRef('')
  type ScannedUnit = { code: string; unitId: string; variantId: number; name: string }
  const [scannedUnits, setScannedUnits] = useState<ScannedUnit[]>([])
  const [scanBusy, setScanBusy] = useState(false)
  const [scanPending,setScanPending]=useState(0)
  const [scanPaused,setScanPaused]=useState(false)
  const [scanInputError,setScanInputError]=useState('')
  const scanQueueRef=useRef(new OperationBarcodeQueue())
  const scanAbortRef=useRef<AbortController|null>(null)
  const [scanError, setScanError] = useState('')
  const [scanNotice, setScanNotice] = useState('')
  const scanRunningRef = useRef(false)
  const scansRef = useRef<ScannedUnit[]>([])
  const scanEpochRef=useRef(0)
  const clearQueuedScans = () => {
    scanEpochRef.current++
    scanAbortRef.current?.abort();scanAbortRef.current=null
    scanRunningRef.current=false;scanQueueRef.current.clear()
    setScanBusy(false);setScanPending(0);setScanPaused(false);setScanInputError('');setScanError('')
    setCameraOpen(false)
  }
  useEffect(()=>{
    const warn=(event:BeforeUnloadEvent)=>{if(scanQueueRef.current.size){event.preventDefault();event.returnValue=''}}
    window.addEventListener('beforeunload',warn)
    return ()=>window.removeEventListener('beforeunload',warn)
  },[])
  const clearScans = () => {
    clearQueuedScans()
    operationGateRef.current.reset();correctionUnitsRef.current.clear();
    scansRef.current=[];setScannedUnits([]);setScanCode('');setScanNotice('');setScanError('')
    setMatchedSkuId(null);setSkuQuantityDraft('')
  }
  scanContextRef.current = mode + ':' + source + ':' + targetSource
  useEffect(() => {
    clearScans()
    return ()=>{scanEpochRef.current++;scanAbortRef.current?.abort()}
  }, [mode, source, targetSource])
  const chosen = useMemo(() => selected.map(key => groups.find(group => group.key === key))
    .filter((g): g is Group => Boolean(g)), [selected, groups])
  const activeGroup = chosen.find(g => g.key === current) || chosen[0] || null
  const draftMap = useMemo(() => new Map(draft.filter(item => item.variantId || item.draftKey)
    .map(item => [String(item.draftKey || item.variantId), item])), [draft])
  const allRows = useMemo(() => new Map(groups.flatMap(g => g.rows.map(r => [String(r.variantId), r] as const))), [groups])
  const draftMapRef=useRef(draftMap)
  draftMapRef.current=draftMap
  const groupsRef=useRef(groups)
  groupsRef.current=groups
  const continuousScan=mode==='transfer'||mode==='writeoff'||countScans
  const matchedSkuRow = matchedSkuId ? allRows.get(String(matchedSkuId)) : undefined
  const scannedSkuMin = matchedSkuId ? scansRef.current.filter(unit=>unit.variantId===matchedSkuId).length : 0
  const entries = useMemo(() => draft.filter(item => (item.variantId || item.draftKey) &&
    (mode === 'manual_set' ? item.touched : int(item.quantity) > 0))
    .map(item => ({ row: allRows.get(String(item.draftKey || item.variantId)), quantity: int(item.quantity) }))
    .filter((item): item is { row: Row; quantity: number } => Boolean(item.row)), [draft, allRows, mode])
  const changed = entries.length + (mode === 'arrival' ? extraArrival.rows : 0)
  const unselected = useMemo(() => groups.filter(g => g.productName.toLocaleLowerCase('ru').includes(startSearch.toLocaleLowerCase('ru').trim())).slice(0,180),[groups,startSearch])
  const searchableChosen = chosen.filter(g => g.productName.toLocaleLowerCase('ru').includes(productSearch.toLocaleLowerCase('ru').trim()))
  const groupIndex = chosen.findIndex(g => g.key === activeGroup?.key)
  const filledGroup = (g: Group) => g.rows.filter(r => movementInput(mode,draftMap.get(String(r.variantId))) !== '').length
  const ready = changed > 0
  useEffect(() => {
    const completed = p.arrivalCompletion
    if (mode !== 'arrival' || !completed?.operationId ||
      observedArrivalCompletion.current === completed.operationId) return
    observedArrivalCompletion.current = completed.operationId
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
    if (scanQueueRef.current.size) {setNotice('Завершите или очистите очередь сканов.');return}
    const remove = selected.includes(key)
    if(remove) {
      const g = groups.find(item => item.key === key)
      const filled = (g?.rows || []).filter(row => movementInput(mode,draftMap.get(String(row.variantId))) !== '')
      if(filled.length && !(await p.askActionConfirmation('Убрать товар и очистить ' + filled.length + ' введённых значений?'))) return
      if(scanQueueRef.current.size) return
      for(const row of filled) p.onQuantity(row,'')
    }
    setSelected(old => remove ? old.filter(k => k !== key) : [...old,key])
    if(!remove) setCurrent(key)
  }
  async function setSource(next: 'warehouse' | 'boutique') {
    if(next === source)return
    if (scanQueueRef.current.size) {setNotice('Завершите или очистите очередь сканов.');return}
    if(mode === 'arrival' && extraArrival.rows>0 &&
      !(await p.askActionConfirmation('Есть несохранённые новые варианты прихода. При смене точки они будут очищены. Продолжить?'))) return
    if(scanQueueRef.current.size) return
    p.onSource(next)
    setNotice('')
  }
  async function reset() {
    if((changed||scanQueueRef.current.size) && !(await p.askActionConfirmation('Очистить все несохранённые количества и сканы?')))return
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

  async function scanOperationUnit(entry: OperationScanEntry) {
    if (scanRunningRef.current || busy || loading || error || stage==='review' || stage==='complete' || matchedSkuId!==null) return
    const code=entry.code
    const context=scanContextRef.current
    const epoch=scanEpochRef.current
    const controller=new AbortController()
    scanAbortRef.current=controller
    const timeout=window.setTimeout(()=>controller.abort(),12000)
    let succeeded=false
    scanRunningRef.current=true;setScanBusy(true);setScanError('');setScanNotice('')
    try {
      const response=await fetch('/api/barcodes/lookup?code='+encodeURIComponent(code),{
        method:'GET',credentials:'same-origin',cache:'no-store',signal:controller.signal,
      })
      const data=await response.json() as OperationBarcodeLookup
      if (context !== scanContextRef.current || epoch !== scanEpochRef.current) return
      if (!response.ok) throw new Error(data.message||'Не удалось найти код товара.')
      if (mode==='arrival' && data.barcodeType!=='sku') {
        throw new Error('При приходе сканирование используется только для поиска по общему SKU. Новые вещи приходят без индивидуальных меток; выберите вариант вручную или отсканируйте общий код.')
      }
      const match=resolveOperationBarcode(code,data,source)
      const group=groupsRef.current.find(group=>group.rows.some(row=>Number(row.variantId)===match.variantId))
      const row=group?.rows.find(row=>Number(row.variantId)===match.variantId)
      if (!group||!row) throw new Error('Вариант не найден в списке выбранной точки. Обновите остатки или выберите товар вручную.')
      succeeded=true
      if (match.kind==='sku') {
        if (mode==='writeoff'||mode==='transfer') {
          // One explicit shared SKU scan represents one physical piece only in
          // outbound operations. It edits the draft; no inventory moves until
          // the existing review/confirmation and server-side stock checks.
          const currentQuantity=int(draftMapRef.current.get(String(match.variantId))?.quantity)
          const nextQuantity=nextSharedSkuDraftQuantity(mode,currentQuantity)
          if(nextQuantity===null)return
          p.onQuantity(row,String(nextQuantity))
          setMatchedSkuId(null);setSkuQuantityDraft('')
          setSelected(current=>current.includes(group.key)?current:[...current,group.key])
          setCurrent(group.key);setStage('quantities')
          setScanNotice(row.productName+' · +1 · в операции '+nextQuantity+' шт.')
          return
        }
        if (countScans && (mode==='arrival'||mode==='manual_set')) {
          const nextQuantity=nextCountedOperationQuantity(mode,draftMapRef.current.get(String(match.variantId)))
          p.onQuantity(row,String(nextQuantity))
          setSelected(current=>current.includes(group.key)?current:[...current,group.key])
          setCurrent(group.key);setStage('quantities')
          setScanNotice(row.productName+' · +1 · '+nextQuantity+' шт.')
          return
        }
        setMatchedSkuId(match.variantId)
        const existingDraft=draftMap.get(String(match.variantId))
        const existing=int(existingDraft?.quantity)
        setSkuQuantityDraft(mode==='manual_set' && existingDraft?.touched ? String(existing) : existing>0?String(existing):'')
        setSelected(current=>current.includes(group.key)?current:[...current,group.key])
        setCurrent(group.key);setStage('quantities')
        setScanNotice(mode==='manual_set'
          ? 'Вариант найден. Укажите фактический остаток: скан общего SKU не меняет количество.'
          : mode==='arrival'
            ? 'Вариант найден. Укажите, сколько единиц поступило. Скан ничего не добавляет к приходу.'
            : 'Вариант найден. Введите итоговое количество для этой операции — один скан не прибавляет вещь.')
        if (entry.origin==='camera') window.requestAnimationFrame(()=>skuQuantityRef.current?.focus())
        return
      }
      if (mode==='manual_set') {
        if (countScans) {
          if (correctionUnitsRef.current.has(match.unitId)) {
            setScanNotice('Эта вещь уже учтена.');return
          }
          const nextQuantity=nextCountedOperationQuantity(mode,draftMapRef.current.get(String(match.variantId)))
          p.onQuantity(row,String(nextQuantity))
          correctionUnitsRef.current.add(match.unitId)
          setSelected(current=>current.includes(group.key)?current:[...current,group.key])
          setCurrent(group.key);setStage('quantities')
          setScanNotice(row.productName+' · +1 · '+nextQuantity+' шт.')
          return
        }
        // Individual labels identify a variant here, but only the operator's confirmed
        // final count changes stock. This operation has no physical-unit movement ledger.
        setMatchedSkuId(match.variantId)
        const existingDraft=draftMap.get(String(match.variantId))
        setSkuQuantityDraft(existingDraft?.touched ? String(int(existingDraft.quantity)) : '')
        setSelected(current=>current.includes(group.key)?current:[...current,group.key])
        setCurrent(group.key);setStage('quantities')
        setScanNotice('Индивидуальная метка нашла вариант. Укажите весь фактический остаток, включая вещи без этикеток. Скан не прибавляет количество.')
        if (entry.origin==='camera') window.requestAnimationFrame(()=>skuQuantityRef.current?.focus())
        return
      }
      if (scansRef.current.some(unit=>unit.unitId===match.unitId||unit.code===code)) {
        setScanNotice('Эта вещь уже отсканирована. Повторный код не добавлен.');return
      }
      if (scansRef.current.length>=60) throw new Error('Не больше 60 сканированных вещей за операцию.')
      const scannedQty=scansRef.current.filter(unit=>unit.variantId===match.variantId).length
      const desired=Math.max(int(draftMapRef.current.get(String(match.variantId))?.quantity),scannedQty)+1
      p.onQuantity(row,String(desired))
      const next=[...scansRef.current,{code,unitId:match.unitId,variantId:match.variantId,name:match.productName||row.productName}]
      scansRef.current=next;setScannedUnits(next)
      setMatchedSkuId(null);setSkuQuantityDraft('')
      setSelected(current=>current.includes(group.key)?current:[...current,group.key])
      setCurrent(group.key);setStage('quantities')
      setScanNotice('Индивидуальная вещь учтена в количестве. Проверьте результат перед подтверждением.')
    } catch(cause) {
      succeeded=false
      if (context===scanContextRef.current && epoch===scanEpochRef.current)
        setScanError(controller.signal.aborted?'Нет ответа. Повторите поиск.':cause instanceof Error?cause.message:'Не удалось прочитать код.')
    } finally {
      window.clearTimeout(timeout)
      if (context===scanContextRef.current && epoch===scanEpochRef.current) {
        scanAbortRef.current=null
        scanRunningRef.current=false;setScanBusy(false)
        if (succeeded) {
          scanQueueRef.current.finish(entry)
          setScanPending(scanQueueRef.current.size)
        } else setScanPaused(true)
      }
    }
  }

  function queueScan(raw:string,origin:OperationScanEntry['origin']) {
    if (busy||loading||error||stage==='review'||stage==='complete') return false
    if (origin==='camera' && (scanRunningRef.current||scanQueueRef.current.size||matchedSkuId!==null)) return false
    const result=scanQueueRef.current.add(raw,origin)
    if (result!=='accepted') {
      if (result==='invalid') setScanInputError('Штрихкод не распознан.')
      if (result==='full') setScanInputError('Очередь заполнена. Дождитесь обработки и повторите последний скан.')
      return false
    }
    setScanInputError('')
    setScanPending(scanQueueRef.current.size)
    return true
  }
  function submitScanInput(raw:string) {
    if (queueScan(raw,'input')) {
      // Clear at capture, NOT after the asynchronous lookup. CR+LF or Enter+Tab
      // from a scanner cannot consume the previous value a second time.
      if (scanInputRef.current) scanInputRef.current.value=''
      setScanCode('')
    } else if (raw.trim()) scanInputRef.current?.select()
  }
  function scanFromCamera(found: string) {
    return queueScan(found,'camera')
  }
  useEffect(()=>{
    if (scanBusy||scanPaused||busy||loading||error||matchedSkuId!==null||stage==='review'||stage==='complete') return
    const entry=scanQueueRef.current.first()
    if (entry) void scanOperationUnit(entry)
  },[scanPending,scanBusy,scanPaused,busy,loading,error,matchedSkuId,stage,mode,source,targetSource])
  function skipFailedScan() {
    if (scanRunningRef.current||!scanPaused) return
    const entry=scanQueueRef.current.first()
    if (entry) scanQueueRef.current.finish(entry)
    setScanPending(scanQueueRef.current.size);setScanPaused(false);setScanError('')
  }
  async function cancelScanQueue() {
    if (scanQueueRef.current.size && !(await p.askActionConfirmation('Очистить только необработанные сканы? Уже введённые количества сохранятся.'))) return
    clearQueuedScans()
    setScanCode('')
  }

  function applySkuQuantity() {
    if (!matchedSkuRow || !matchedSkuId || busy || loading) return
    if (!/^(0|[1-9][0-9]{0,5})$/.test(skuQuantityDraft.trim())) {
      setScanError(mode==='manual_set'
        ? 'Укажите целый фактический остаток от 0 до 999999. Ноль установит остаток в ноль.'
        : 'Укажите целое количество от 0 до 999999. Ноль убирает вариант из операции.')
      return
    }
    const quantity=Number(skuQuantityDraft.trim())
    if (quantity < scannedSkuMin) {
      setScanError('Нельзя указать меньше '+scannedSkuMin+' шт.: столько индивидуальных вещей уже отсканировано.')
      return
    }
    p.onQuantity(matchedSkuRow,String(quantity))
    setScanNotice(mode==='manual_set'
      ? 'Фактический остаток '+quantity+' шт. внесён в черновик. Остатки изменятся только после подтверждения.'
      : quantity===0 ? 'Количество очищено. Остатки не меняются.'
      : 'Для варианта установлено '+quantity+' шт. Можно искать следующий товар или проверить результат.')
    setScanError('')
    setMatchedSkuId(null);setSkuQuantityDraft('')
    window.requestAnimationFrame(()=>scanInputRef.current?.focus())
  }

  function review() {
    if (scanQueueRef.current.size || scanRunningRef.current) {setNotice('Завершите или очистите очередь сканов.');return}
    setCameraOpen(false)
    if (mode === 'arrival' && extraArrival.validationError) {setNotice(extraArrival.validationError);return}
    if (matchedSkuId !== null) {setNotice('Сначала примените количество найденного SKU или нажмите «Отмена».');return}
    const mismatch=scannedUnits.find(unit=>int(draftMap.get(String(unit.variantId))?.quantity) <
      scannedUnits.filter(row=>row.variantId===unit.variantId).length)
    if(mismatch){setNotice('Количество меньше числа отсканированных вещей. Исправьте количество или уберите лишнюю метку.');return}
    if(!changed){setNotice('Введите количество хотя бы в одной ячейке.');return}
    const limit=mode==='transfer'?60:100
    if(changed>limit){setNotice('В одну '+(mode==='transfer'?'перемещение':'операцию')+' допускается не более '+limit+' вариантов. Разделите список.');return}
    setNotice('');setStage('review')
  }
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
        <button type="button" className="secondary" onClick={() => {
          setShowArrivalPrint(false)
          p.onFinishArrivalResult?.()
          setStage('select')
          setSelected([])
          setCurrent('')
        }}>Завершить без печати</button>
      </div>
      {!p.arrivalPrintAvailable ? <p className="inventory-arrival-result-note" role="note">
        Печатный список для этого прихода сейчас недоступен. Приход уже сохранён;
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
    data-unified-operation={mode}>
    <div className="stocktake-e-head"><div><h3>{names[mode].title}</h3><p>{names[mode].detail}</p></div></div>
    <div className="stocktake-e-start stocktake-e-start-v5 w6-operation-switch">
      <div className="stocktake-start-modes stocktake-start-modes-v5">
        {([['arrival','Приход','Прибавить к остатку'],['writeoff','Списание','Вычесть из остатка'],
          ['manual_set','Корректировка','Установить фактический остаток'],['transfer','Перемещение','Между точками']] as const)
          .filter(([key]) => key !== 'arrival' || isAdmin).map(([key,label,hint]) =>
            <button type="button" key={key} className={'stocktake-start-mode '+(mode === key?'is-active':'')}
              disabled={busy||scanPending>0} onClick={async () => {
                if(key === mode)return
                if(scanQueueRef.current.size){setNotice('Завершите или очистите очередь сканов.');return}
                if(changed && !(await p.askActionConfirmation('Сменить операцию? Неотправленные данные этого режима будут очищены.')))return
                if(scanQueueRef.current.size) return
                p.onMode(key)
              }}><strong>{label}</strong><span>{hint}</span></button>)}
      </div>
    </div>

    {(mode==='transfer'||mode==='writeoff'||mode==='manual_set'||mode==='arrival') && stage!=='review' && stage!=='complete' && <>
    {phone&&<button className="secondary operation-scan-toggle" type="button" aria-expanded={showScanner} disabled={scanPending>0||scanBusy||busy} onClick={()=>{setShowScanner(v=>!v);setCameraOpen(false)}}><strong>Сканирование{scannedUnits.length?' · '+scannedUnits.length:''}</strong><span aria-hidden="true">{showScanner?'−':'+'}</span></button>}
    {(!phone||showScanner)&&<section className="operation-barcode-area" aria-label="Поиск товара по штрихкоду">
      <div className="operation-barcode-head"><strong>Найти товар по штрихкоду</strong><span>Источник: {sourceName(source)}{mode==='manual_set'||mode==='arrival'?'':` · индивидуальных вещей: ${scannedUnits.length}`}</span></div>
      {(mode==='arrival'||mode==='manual_set')?<div className="operation-scan-modes" role="group" aria-label="Режим сканирования">
        <button type="button" className={countScans?'secondary compact':'primary compact'} aria-pressed={!countScans} disabled={scanPending>0||scanBusy||busy||matchedSkuId!==null} onClick={()=>{setCameraOpen(false);setCountScans(false)}}>Найти товар</button>
        <button type="button" className={countScans?'primary compact':'secondary compact'} aria-pressed={countScans} disabled={scanPending>0||scanBusy||busy||matchedSkuId!==null} onClick={()=>{setCameraOpen(false);setCountScans(true)}}>Считать поштучно</button>
      </div>:null}
      <details className="operation-help"><summary>Как учитывается сканирование</summary><p className="operation-barcode-explain">{mode==='arrival'
        ? 'Поиск находит товар; подсчёт добавляет +1 к количеству прихода. Вещи без этикеток добавляйте вручную.'
        : mode==='manual_set'
          ? 'Поиск находит вариант; подсчёт начинает фактическое количество с нуля. Уже введённое фактическое количество можно продолжить считать или исправить вручную.'
          : 'Каждый скан общего SKU добавит +1 только в черновик. Индивидуальная метка также учтёт одну вещь без повтора. Количество всегда можно исправить вручную. Остатки изменятся лишь после подтверждения.'}</p></details>
      <form className="operation-barcode-form" onSubmit={event=>{event.preventDefault();submitScanInput(scanInputRef.current?.value??scanCode)}}>
        <input ref={scanInputRef} aria-label={mode==='arrival'?'Общий штрихкод SKU для прихода':'Штрихкод товара — общий SKU или индивидуальный'} value={scanCode} onChange={event=>setScanCode(event.target.value)}
          onKeyDown={event=>{
            if (event.key==='Enter'&&event.repeat) {event.preventDefault();return}
            if ((event.key==='Enter'||event.key==='Tab')&&!event.nativeEvent.isComposing&&normalizeWarehouseBarcodeInput(event.currentTarget.value)){
              event.preventDefault();submitScanInput(event.currentTarget.value)
            }
          }}
          autoComplete="off" spellCheck={false} placeholder="Штрихкод" disabled={busy||loading||!!error}/>
        <button type="submit" className="secondary compact" disabled={busy||loading||!!error||!scanCode.trim()}>
          {continuousScan?'Учесть код':'Найти по коду'}
        </button>
        <button type="button" className="secondary compact warehouse-scan-camera-action" disabled={scanPending>0||scanBusy||busy||loading||!!error||matchedSkuId!==null} onClick={()=>{setScanNotice('');setCameraOpen(true)}}>Камера</button>
      </form>
      {scanPending>0&&<div className="operation-scan-queue" role="status">
        <strong>В очереди: {scanPending}</strong>
        {scanPaused?<small>Проверка остановлена: {scanQueueRef.current.first()?.code}</small>:<small>{matchedSkuId!==null?'Ожидает ввода количества':scanBusy?'Обрабатываю…':'Ожидает обработки'}</small>}
        <div className="operation-scan-queue-actions">
          {scanPaused&&<><button type="button" className="secondary compact" onClick={()=>{setScanPaused(false);setScanError('')}}>Повторить</button><button type="button" className="secondary compact" onClick={skipFailedScan}>Пропустить код</button></>}
          <button type="button" className="secondary compact" onClick={()=>void cancelScanQueue()}>Очистить очередь</button>
        </div>
      </div>}
      {scanInputError&&<div className="stocktake-barcode-error" role="alert">{scanInputError}</div>}
      {cameraOpen?<WarehouseBarcodeCamera key={mode+':'+source+':'+targetSource} gate={continuousScan?operationGateRef.current:undefined} busy={scanPending>0||scanBusy||busy||loading||!!error} onRead={scanFromCamera} onClose={()=>setCameraOpen(false)} feedback={<>{scanNotice?<div className="stocktake-barcode-notice" role="status">Последний скан · {scanNotice}</div>:null}{scanError?<div className="stocktake-barcode-error" role="alert">{scanError}</div>:null}{scanPaused?<button type="button" className="secondary compact" onClick={()=>setCameraOpen(false)}>Проверить очередь</button>:null}</>}/>:null}
      {matchedSkuId !== null && <div className="operation-sku-match" role="group" aria-label="Количество найденного варианта">
        {matchedSkuRow ? <>
          <div className="operation-sku-match-info">
            <span className="operation-sku-match-kicker">Найден вариант по штрихкоду</span>
            <strong>{matchedSkuRow.productName}</strong>
            <span>{[matchedSkuRow.color,matchedSkuRow.size,positionLabel(matchedSkuRow)].filter(Boolean).join(' · ')}</span>
            <small>По системе в {sourceName(source).toLocaleLowerCase('ru')}: {int(matchedSkuRow.quantity)} шт. · уже введено: {int(draftMap.get(String(matchedSkuId))?.quantity)} шт.</small>
            {scannedSkuMin>0&&<small>Индивидуальных меток этого варианта: {scannedSkuMin} шт. (входят в количество)</small>}
          </div>
          <form className="operation-sku-match-form" onSubmit={event=>{event.preventDefault();applySkuQuantity()}}>
            <label>{mode==='manual_set'?'Фактический остаток':mode==='arrival'?'Всего пришло':mode==='transfer'?'Всего переместить':'Всего списать'}
              <input ref={skuQuantityRef} type="text" inputMode="numeric" pattern="[0-9]*" autoComplete="off"
                placeholder="0" value={skuQuantityDraft} onFocus={event=>event.currentTarget.select()}
                onChange={event=>{if(/^[0-9]{0,6}$/.test(event.target.value)){setSkuQuantityDraft(event.target.value);setScanError('')}}}
                disabled={busy||loading} aria-label="Итоговое количество для найденного варианта"/>
            </label>
            <div className="operation-sku-match-buttons">
              <button type="submit" className="primary compact" disabled={busy||loading}>Применить количество</button>
              <button type="button" className="secondary compact" disabled={busy||loading} onClick={()=>{
                setMatchedSkuId(null);setSkuQuantityDraft('');setScanError('')
                window.requestAnimationFrame(()=>scanInputRef.current?.focus())
              }}>Отмена</button>
            </div>
          </form>
        </> : <p>Вариант больше не доступен в списке. Обновите остатки и повторите поиск.</p>}
      </div>}
      {scannedUnits.length>0 && <div className="operation-barcode-selected">{scannedUnits.map(unit=>
        <div key={unit.unitId} className="operation-barcode-item">
          <span><strong>{unit.name}</strong><small>{unit.code}</small></span>
          <button type="button" className="ghost compact" disabled={busy} onClick={()=>{
            const next=scansRef.current.filter(item=>item.unitId!==unit.unitId)
            scansRef.current=next;setScannedUnits(next)
            const row=groups.flatMap(g=>g.rows).find(row=>Number(row.variantId)===unit.variantId)
            if(row)p.onQuantity(row,String(Math.max(0,int(draftMap.get(String(unit.variantId))?.quantity)-1)))
            setScanNotice('Код убран из операции.')
          }}>Убрать</button>
        </div>)}</div>}
      <small className="operation-tip">{mode==='arrival'
        ? 'Приход сохраняется только после подтверждения.'
        : mode==='manual_set'
          ? 'Фактическое количество включает и вещи без этикеток.'
          : 'Сканированные вещи входят в указанное количество. Остальные можно указать вручную. Никаких изменений остатков до подтверждения.'}</small>
      {scanError&&<div className="stocktake-barcode-error" role="alert">{scanError}</div>}
      {scanNotice&&<div className="stocktake-barcode-notice" role="status">{scanNotice}</div>}
    </section>}</>}
    <div className="w7-operation-location">
      <div><strong>{mode==='transfer'?'Откуда → куда':'Точка операции'}</strong>
        <small>{mode==='transfer'?'Числа будут вычтены из первой точки и добавлены во вторую.':'Можно вернуться к другой точке без потери уже введённых чисел.'}</small></div>
      <div className="stocktake-source-switch stocktake-source-switch-v5" role="tablist" aria-label={mode==='transfer'?'Откуда перемещаем':'Место операции'}>
        {(['warehouse','boutique'] as const).map(key => <button type="button" role="tab" key={key}
          aria-selected={source === key} className={source === key?'is-active':''} disabled={busy||scanPending>0}
          onClick={async () => {
             if (key === source || scanQueueRef.current.size) return
             if (mode === 'transfer') {
               if (changed && !(await p.askActionConfirmation('Сменить направление? Введённые количества перемещения будут очищены.'))) return
               if(scanQueueRef.current.size) return
               p.onSwap()
             } else await setSource(key)
           }}>{sourceName(key)}</button>)}
      </div>
      {mode==='transfer' && <div className="w7-transfer-target">
        <span aria-hidden="true">→</span>
        <strong>{sourceName(targetSource)}</strong>
        <button type="button" className="secondary compact" disabled={busy||scanPending>0} onClick={async()=>{if(changed&&!(await p.askActionConfirmation('Сменить направление? Введённые количества перемещения будут очищены.')))return;if(scanQueueRef.current.size)return;p.onSwap()}}>⇄ Поменять направление</button>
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
    {!loading && !error && (stage === 'select' ? <>
      <section className="stocktake-e-start stocktake-e-start-v5">
        <div className="stocktake-start-intro">
          <span className="stocktake-step-kicker">Новая операция</span>
          <h4>Какие товары хотите {mode === 'arrival'?'принять':mode === 'writeoff'?'списать':mode==='transfer'?'переместить':'исправить'}?</h4>
          <p>Выберите один или несколько товаров, как в выборочной ревизии.</p>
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
              <button className="ghost compact" type="button" disabled={scanPending>0} onClick={async () => {
                if(scanQueueRef.current.size)return
                if(changed && !(await p.askActionConfirmation('Очистить выбранные товары и числа?')))return
                if(scanQueueRef.current.size)return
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
      <section className="stocktake-e-active-head">
        <div><span className="stocktake-step-kicker">{sourceName(source)}</span>
          <h4>{names[mode].title} · товаров {chosen.length}</h4>
          <p>{names[mode].detail}</p></div>
        <div className="stocktake-e-head-actions">
          <button className="secondary compact" type="button" onClick={() => setStage('select')}>Изменить выбор товаров</button>
          <button className="secondary compact" type="button" onClick={reset} disabled={busy}>Очистить</button>
        </div>
      </section>
      <div className="stocktake-sticky-progress">
        <div className="stocktake-sticky-progress-main">
          <strong>Заполнено {entries.length} из {chosen.reduce((n,g)=>n+g.rows.length,0)} вариантов</strong>
          <span>{mode==='manual_set'
            ? 'Пустые поля ничего не меняют. Введённый 0 устанавливает остаток в ноль.'
            : mode==='arrival'
              ? 'Пустые поля ничего не меняют. Введите количество поступивших вещей.'
              : mode==='writeoff'
                ? 'Пустые поля ничего не меняют. Введите количество выбывших вещей.'
                : 'Пустые поля ничего не меняют. Введите число вещей, переносимых в другую точку.'}</span>
        </div>
        <div className="stocktake-sticky-progress-bar"><i style={{width:
          (chosen.reduce((n,g)=>n+g.rows.length,0) ? Math.round(entries.length/chosen.reduce((n,g)=>n+g.rows.length,0)*100) : 0)+'%'}}/></div>
        <button className="primary compact stocktake-review-button" type="button" disabled={!changed||busy||scanPending>0}
          onClick={review}>Проверить результат</button>
      </div>
      {mode==='manual_set'&&<div className="w8-correction-hint">
        Как в выборочной ревизии: «+ размер» и «+ цвет» добавляют отсутствующие варианты. Их количество — итоговый фактический остаток. Пустая ячейка ничего не меняет.
      </div>}
      <div className="stocktake-counting-rule">{mode === 'arrival'
        ? 'Впишите, сколько поступило. По системе указан текущий остаток. Пустые поля ничего не меняют.'
        : mode === 'writeoff'
          ? 'Впишите, сколько нужно списать. По системе указан текущий остаток. Пустые поля ничего не меняют.'
          : mode==='transfer'
            ? 'Впишите, сколько вещей перемещаете. Система покажет остатки в обеих точках; пустое поле ничего не меняет.'
            : 'Впишите фактический остаток, как в ревизии. Пустое поле ничего не меняет, введённый 0 обнуляет остаток.'}
        {' '}После ввода показываем, сколько будет в точке.</div>
      <div className="stocktake-counting-shell">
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
              <div><span>Товар {groupIndex+1} из {chosen.length}</span><h4>{activeGroup.productName}</h4>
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
                            disabled={busy||scanBusy}
                            ariaLabel={activeGroup.productName+' '+color+' '+(row.size||'')+': '+names[mode].input}
                            onChange={raw=>{if(raw!==''&&!/^\d{1,6}$/.test(raw))return;p.onQuantity(row,raw)}}
                            onClear={()=>p.onQuantity(row,'')}>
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
        <button className="primary compact stocktake-review-button" type="button" disabled={!changed||busy||scanPending>0}
          onClick={review}>Проверить результат</button>
      </div>
    </> : <>
      <section className="stocktake-e-review-head">
        <div><span className="stocktake-step-kicker">Проверка результата</span><h4>{names[mode].title} · {sourceName(source)}</h4>
          <p>Проверьте числа до сохранения. Остатки пока не изменялись.</p></div>
        <button className="secondary compact stocktake-review-back" type="button" disabled={busy}
          onClick={()=>setStage(chosen.length?'quantities':'select')}>← Исправить</button>
      </section>
      {scannedUnits.length>0&&<div className="operation-barcode-review">
         Индивидуальных вещей: {scannedUnits.length}. Они входят в указанное количество и не списываются дважды.
       </div>}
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
           const saved=await p.onSave(scannedUnits.map(unit=>unit.code))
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
