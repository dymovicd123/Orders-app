import { useEffect, useRef, useState } from 'react'
import { normalizeWarehouseBarcodeInput } from '../../../../shared/barcode-hid.ts'
import { WarehouseBarcodeCamera } from './WarehouseBarcodeCamera'
import { useWarehouseScanner, isOldLabel, replaceLabel } from '../useWarehouseScanner'
import './warehouseScan.css'
import type { ExchangeHistoryEntry, ReturnHistoryEntry } from '../../../app/types'
import { pendingReturnPhysicalItems, pendingExchangePhysicalItems, type ReceivingBarcodeIdentity, type PendingPhysicalItem, type ReceivingInbox, type ReceivingKind, type ReceivingDestination, type ReceivePhysicalItem } from './warehouseReceivingModel'
import { lookupReceivingBarcode, loadReceivingBarcodePage, appendReceivingBarcodePage, emptyReceivingBarcodePage, type ReceivingBarcodePage } from './warehouseReceivingBarcodeClient'
import './warehouseReceiving.css'

type Props = {
  mode: ReceivingKind
  onModeChange: (next: ReceivingKind) => void
  returnInbox: ReceivingInbox<ReturnHistoryEntry>
  exchangeInbox: ReceivingInbox<ExchangeHistoryEntry>
  loadReturns: (append?: boolean) => Promise<void>
  loadExchanges: (append?: boolean) => Promise<void>
  labelPrinter?: (item: {key:string;variantId:number;productName:string;variantLabel:string;source:'warehouse'|'boutique';quantity:number},close:()=>void)=>React.ReactNode
  askConfirmation?: (message:string)=>Promise<boolean>
  receiveItem: ReceivePhysicalItem
}

export function WarehouseReceivingWorkspace({
  askConfirmation, mode, onModeChange, returnInbox, exchangeInbox, loadReturns, loadExchanges, receiveItem, labelPrinter,
}: Props) {
  const [destinations, setDestinations] = useState<Record<string, ReceivingDestination>>({})
  const [receivingKey, setReceivingKey] = useState<string | null>(null)
  const area=useRef<HTMLElement>(null)
  const [printOpen,setPrintOpen]=useState(false)
  const [feedback, setFeedback] = useState('')
  const [barcodeInput, setBarcodeInput] = useState('')
  const [cameraOpen,setCameraOpen] = useState(false)
  const [barcodeMatch, setBarcodeMatch] = useState<ReceivingBarcodeIdentity | null>(null)
  const [barcodeError, setBarcodeError] = useState('')
  const [barcodeBusy, setBarcodeBusy] = useState(false)
  const barcodeBusyRef = useRef(false)
  const barcodeAbortRef=useRef<AbortController|null>(null)
  const barcodeEpochRef=useRef(0)
  const lastBarcodeRef=useRef('')
  const modeRef=useRef(mode)
  modeRef.current=mode
  const [barcodePages,setBarcodePages]=useState<Record<ReceivingKind,ReceivingBarcodePage>>({
    return:emptyReceivingBarcodePage(),exchange:emptyReceivingBarcodePage(),
  })
  useEffect(()=>()=>{barcodeEpochRef.current++;barcodeAbortRef.current?.abort()},[])
  const [receivedForLabels, setReceivedForLabels] = useState<{
    key: string; variantId: number; productName: string; variantLabel: string;
    source: 'warehouse' | 'boutique'; quantity: number
  } | null>(null)

  const inbox = mode === 'return' ? returnInbox : exchangeInbox
  const returnItems = pendingReturnPhysicalItems(returnInbox.rows)
  const exchangeItems = pendingExchangePhysicalItems(exchangeInbox.rows)
  const allItems = mode === 'return' ? returnItems : exchangeItems
  const returnMatches = barcodeMatch ? barcodePages.return.items : returnItems
  const exchangeMatches = barcodeMatch ? barcodePages.exchange.items : exchangeItems
  const visibleItems = mode === 'return' ? returnMatches : exchangeMatches
  const activeBarcodePage=barcodePages[mode]
  const total = Math.max(0, Number(returnInbox.pendingQuantity || 0))
    + Math.max(0, Number(exchangeInbox.pendingQuantity || 0))
  const isRefreshing = returnInbox.busy || exchangeInbox.busy

  const refreshAll = async () => {
    await Promise.allSettled([loadReturns(false), loadExchanges(false)])
  }
  const beginBarcodeRequest=()=>{
    const epoch=++barcodeEpochRef.current
    barcodeAbortRef.current?.abort()
    const controller=new AbortController()
    barcodeAbortRef.current=controller
    const timer=window.setTimeout(()=>controller.abort(),15000)
    barcodeBusyRef.current=true;setBarcodeBusy(true)
    return {epoch,controller,timer}
  }
  const finishBarcodeRequest=(epoch:number,timer:number)=>{
    window.clearTimeout(timer)
    if(epoch===barcodeEpochRef.current){
      barcodeAbortRef.current=null;barcodeBusyRef.current=false;setBarcodeBusy(false)
    }
  }
  const scan = async (raw = barcodeInput) => {
    if (barcodeBusyRef.current || receivingKey || !raw.trim()) return
    if(isOldLabel(raw)){clearBarcodeSearch();setBarcodeError(replaceLabel);return}
    const {epoch,controller,timer}=beginBarcodeRequest()
    setBarcodeError('');setBarcodeMatch(null)
    setBarcodePages({return:emptyReceivingBarcodePage(),exchange:emptyReceivingBarcodePage()})
    try {
      const match=await lookupReceivingBarcode(raw,controller.signal)
      const results=await Promise.allSettled([
        loadReceivingBarcodePage('return',match,0,controller.signal),
        loadReceivingBarcodePage('exchange',match,0,controller.signal),
      ])
      if(epoch!==barcodeEpochRef.current)return
      const page=(result:PromiseSettledResult<ReceivingBarcodePage>):ReceivingBarcodePage=>result.status==='fulfilled'?result.value:
        {...emptyReceivingBarcodePage(),error:'Не удалось проверить очередь. Повторите поиск.'}
      const pages={return:page(results[0]),exchange:page(results[1])}
      setBarcodePages(pages);setBarcodeMatch(match);setBarcodeInput('');lastBarcodeRef.current=raw
      const current=modeRef.current,other=current==='return'?'exchange':'return'
      if(!pages[current].items.length&&!pages[current].error&&!pages[current].hasMore&&pages[other].items.length)onModeChange(other)
    } catch (error) {
      if(epoch===barcodeEpochRef.current)setBarcodeError(controller.signal.aborted?'Не удалось завершить поиск. Повторите.':error instanceof Error ? error.message : 'Код не распознан.')
    } finally {
      finishBarcodeRequest(epoch,timer)
    }
  }
  const searchMore=async(kind:ReceivingKind)=>{
    if(!barcodeMatch||barcodeBusyRef.current||receivingKey)return
    const previous=barcodePages[kind]
    const {epoch,controller,timer}=beginBarcodeRequest()
    try{
      const next=await loadReceivingBarcodePage(kind,barcodeMatch,previous.after,controller.signal)
      if(epoch===barcodeEpochRef.current)setBarcodePages(current=>({...current,[kind]:appendReceivingBarcodePage(previous,next)}))
    }catch{
      if(epoch===barcodeEpochRef.current)setBarcodePages(current=>({...current,[kind]:{...previous,error:'Не удалось загрузить результаты. Повторите поиск.'}}))
    }finally{finishBarcodeRequest(epoch,timer)}
  }
  const scanFromCamera = (found: string) => {
    if (barcodeBusyRef.current || receivingKey) return false
    void scan(found)
    return true
  }
  const clearBarcodeSearch = () => {
    barcodeEpochRef.current++;barcodeAbortRef.current?.abort();barcodeAbortRef.current=null
    barcodeBusyRef.current=false;setBarcodeBusy(false)
    setBarcodeMatch(null);setBarcodeError('');setBarcodeInput('')
    lastBarcodeRef.current=''
    setBarcodePages({return:emptyReceivingBarcodePage(),exchange:emptyReceivingBarcodePage()})
  }
  useWarehouseScanner(area,!cameraOpen&&!printOpen,raw=>void scan(raw),mode)
  const receive = async (item: PendingPhysicalItem) => {
    if (receivingKey || barcodeBusyRef.current || !item.operationItemId || item.quantity <= 0) return
    setFeedback('')
    setPrintOpen(false);setReceivedForLabels(null)
    setReceivingKey(item.key)
    try {
      if(item.quantity>1 && !await askConfirmation?.(
        'Заказ '+item.externalId+' · '+item.productName+' · '+item.characteristics+'\nПолучены все '+item.quantity+' шт.? Если пришла только часть, отмените приёмку. Позиция останется в ожидании.'
      ))return
      const accepted = await receiveItem({
        operationType: item.kind,
        operationId: item.operationId,
        operationItemId: item.operationItemId,
        destination: destinations[item.key] || item.defaultDestination,
        productName: item.productName,
        externalId: item.externalId,
        onBarcodePreparationReady: details => setReceivedForLabels({
          key: item.key, productName: item.productName,
          variantLabel: item.characteristics, ...details,
        }),
      })
      if (accepted) {
        setFeedback(`Приёмка «${item.productName}» зарегистрирована. Очередь обновлена.`)
        await refreshAll()
        clearBarcodeSearch()
      } else {
        setFeedback('Приёмка не подтверждена. Проверьте сообщение об ошибке и повторите после уточнения.')
      }
    } finally {
      setReceivingKey(null)
    }
  }

  return (
    <div className="warehouse-receiving" id="warehouse-receiving">
      <div className="warehouse-receiving-header">
        <div>
          <span className="card-label">Физическое получение</span>
          <h2>Приёмка товаров</h2>
          
        </div>
        <div className="warehouse-receiving-summary">
          <span>Всего ожидают</span>
          <strong>{total} шт.</strong>
        </div>
      </div>
      <div className="warehouse-receiving-tabs" role="tablist" aria-label="Вид приёмки">
        <button type="button" role="tab" aria-selected={mode === 'return'} aria-controls="warehouse-receiving-list"
          className={mode === 'return' ? 'is-active' : ''} onClick={() => { setFeedback(''); setReceivedForLabels(null); onModeChange('return') }}>
          Возвраты {returnInbox.pendingQuantity > 0 ? <b>{returnInbox.pendingQuantity}</b> : null}
        </button>
        <button type="button" role="tab" aria-selected={mode === 'exchange'} aria-controls="warehouse-receiving-list"
          className={mode === 'exchange' ? 'is-active' : ''} onClick={() => { setFeedback(''); setReceivedForLabels(null); onModeChange('exchange') }}>
          Обмены {exchangeInbox.pendingQuantity > 0 ? <b>{exchangeInbox.pendingQuantity}</b> : null}
        </button>
        <button type="button" className="warehouse-receiving-refresh secondary compact" onClick={() => {if(barcodeMatch&&lastBarcodeRef.current)void scan(lastBarcodeRef.current);else void refreshAll()}}
          disabled={isRefreshing || barcodeBusy || receivingKey !== null}>
          {isRefreshing ? 'Обновляю…' : 'Обновить очередь'}
        </button>
      </div>
      <div id="warehouse-receiving-list" role="tabpanel" className="warehouse-receiving-panel">
        <div className="warehouse-receiving-intro">
          <strong>{mode === 'return' ? 'Приёмка возвратов' : 'Приёмка вещей по обменам'}</strong>
          <p>Подтверждайте только полученные вещи. Остаток изменится после приёмки.</p>
        </div>
        <section ref={area} className="wh-scan" aria-label="Поиск ожидающей приёмки по штрихкоду">
          <div className="wh-line"><strong>{mode==='return'?'Найти возврат по штрихкоду':'Найти обмен по штрихкоду'}</strong></div>
          <form className="warehouse-receiving-barcode-form wh-entry" onSubmit={event=>{event.preventDefault();void scan()}}>
            <input aria-label="Штрихкод ожидаемого товара" autoComplete="off" spellCheck={false}
              placeholder="Сканер или ввод кода"
              value={barcodeInput} onChange={event=>setBarcodeInput(event.target.value)}
              onKeyDown={event=>{
                if(event.key==='Tab'&&!event.nativeEvent.isComposing&&normalizeWarehouseBarcodeInput(event.currentTarget.value)){
                  event.preventDefault();event.currentTarget.form?.requestSubmit()
                }
              }}
              disabled={barcodeBusy || receivingKey !== null}/>
            <button type="submit" className="secondary compact" disabled={barcodeBusy || receivingKey !== null || !barcodeInput.trim()}>
              {barcodeBusy ? 'Ищу…' : 'Найти'}
            </button>
            <button type="button" className="secondary compact warehouse-scan-camera-action" disabled={barcodeBusy||receivingKey!==null} onClick={()=>setCameraOpen(true)}>Камера</button>
            {barcodeMatch || barcodeError || barcodeBusy ? <button type="button" className="secondary compact" onClick={clearBarcodeSearch}
              disabled={receivingKey !== null}>Показать все</button> : null}
          </form>
          <small>Скан покажет подходящие заказы. Приёмку подтвердите отдельно.</small>
          {cameraOpen?<WarehouseBarcodeCamera title="Найти возврат или обмен" onRead={scanFromCamera} onClose={()=>setCameraOpen(false)}/>:null}
          {barcodeError ? <p className="warehouse-receiving-error" role="alert">{barcodeError}</p> : null}
          {barcodeMatch ? <div className="warehouse-receiving-barcode-result" role="status">
            <strong>{[barcodeMatch.productName,barcodeMatch.color,barcodeMatch.size].filter(Boolean).join(' · ')}</strong>
            <div className="warehouse-receiving-barcode-switches">
              <button type="button" className={mode==='return'?'is-active':''} onClick={()=>onModeChange('return')}>Возвраты · {returnMatches.length}{barcodePages.return.hasMore?'+':''}</button>
              <button type="button" className={mode==='exchange'?'is-active':''} onClick={()=>onModeChange('exchange')}>Обмены · {exchangeMatches.length}{barcodePages.exchange.hasMore?'+':''}</button>
            </div>
            <small>Сверьте номер заказа, клиента, характеристики и количество перед приёмкой.</small>
            {activeBarcodePage.error?<small role="alert">{activeBarcodePage.error}</small>:null}
          </div> : null}
        </section>
        {feedback ? <p className="warehouse-receiving-feedback" role="status">{feedback}</p> : null}
        {receivedForLabels && labelPrinter && (printOpen ?
          labelPrinter(receivedForLabels,()=>setPrintOpen(false)) :
          <div className="warehouse-receiving-label-next">
            <strong>{receivedForLabels.productName} · {receivedForLabels.variantLabel} · {receivedForLabels.quantity} шт.</strong>
            <button className="secondary compact" type="button" onClick={()=>setPrintOpen(true)}>Распечатать этикетки</button>
          </div>)}

        {inbox.error ? <div className="warehouse-receiving-error" role="alert">
          {inbox.error}
          <button type="button" className="secondary compact" onClick={() => void (mode === 'return' ? loadReturns(false) : loadExchanges(false))}>
            Повторить загрузку
          </button>
        </div> : null}
        {inbox.busy && !inbox.rows.length ? <div className="warehouse-receiving-loading" role="status">Загружаю ожидающие товары…</div> : null}
        {visibleItems.length ? <div className="warehouse-receiving-list">
          {visibleItems.map(item => {
            const destination = destinations[item.key] || item.defaultDestination
            const busy = receivingKey !== null || barcodeBusy || returnInbox.busy || exchangeInbox.busy
            return <article key={item.key} className="warehouse-receiving-card">
              <div className="warehouse-receiving-card-main">
                <div className="warehouse-receiving-product-line">
                  <strong>{item.productName} × {item.quantity}</strong>
                  <span className={`warehouse-receiving-operation is-${item.kind}`}>
                    {item.kind === 'return' ? `Возврат №${item.operationId}` : `Обмен №${item.operationId}`}
                  </span>
                </div>
                <div className="warehouse-receiving-context">
                  <div><small>Заказ</small><strong>{item.externalId}</strong></div>
                  <div><small>Клиент</small><strong>{item.customer || 'Не указан'}</strong></div>
                  <div><small>Менеджер</small><strong>{item.manager || 'Не указан'}</strong></div>
                  <div><small>Дата {item.kind === 'return' ? 'возврата' : 'обмена'}</small><strong>{item.date || '—'}</strong></div>
                  {item.city ? <div><small>Город</small><strong>{item.city}</strong></div> : null}
                </div>
                <p className="warehouse-receiving-characteristics">{item.characteristics}</p>
              </div>
              <div className="warehouse-receiving-actions">
                <label>
                  <span>Куда принять</span>
                  <select value={destination} disabled={busy}
                    onChange={event => setDestinations(current => ({ ...current,
                      [item.key]: event.target.value as ReceivingDestination }))}>
                    <option value="warehouse">Склад</option>
                    <option value="boutique">Бутик</option>
                    <option value="no_stock">Не добавлять в остаток</option>
                  </select>
                </label>
                <button type="button" className="primary" disabled={busy || item.quantity <= 0}
                  onClick={() => void receive(item)}>
                  {receivingKey === item.key ? 'Принимаю…' : item.quantity>1?'Принять '+item.quantity+' шт.':'Принять товар'}
                </button>
              </div>
            </article>
          })}
        </div> : barcodeMatch
          ? <div className="warehouse-receiving-empty">{activeBarcodePage.error?'Поиск не завершён. Можно повторить или показать все товары.':activeBarcodePage.hasMore?'На этой странице совпадений нет. Проверьте следующие результаты.':'Нет совпадений в ожидающей приёмке. Проверьте другую вкладку или выберите товар вручную.'}</div>
          : !inbox.busy && !inbox.error && inbox.pendingQuantity === 0
          ? <div className="warehouse-receiving-empty">Сейчас нет вещей, ожидающих приёмки по {mode === 'return' ? 'возвратам' : 'обменам'}.</div>
          : null}
        {!allItems.length && !barcodeMatch && !inbox.busy && !inbox.error && inbox.pendingQuantity > 0
          ? <div className="warehouse-receiving-empty">Позиции есть в очереди. Загрузите следующую страницу.</div> : null}
        {barcodeMatch&&(activeBarcodePage.hasMore||activeBarcodePage.error)?<button type="button" className="secondary warehouse-receiving-more" disabled={barcodeBusy||receivingKey!==null} onClick={()=>void searchMore(mode)}>{barcodeBusy?'Ищу…':activeBarcodePage.error?'Повторить поиск':'Найти ещё'}</button>:null}
        {!barcodeMatch&&inbox.hasMore
          ? <button type="button" className="secondary warehouse-receiving-more"
              disabled={inbox.busy || receivingKey !== null}
              onClick={() => void (mode === 'return' ? loadReturns(true) : loadExchanges(true))}>
              {inbox.busy ? 'Загружаю…' : 'Загрузить ещё ожидающие'}
            </button> : null}
      </div>
    </div>
  )
}
