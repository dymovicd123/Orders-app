// @ts-nocheck -- view extracted from the legacy monolith; typed view-models are the next refactor stage.
import {ClientLookup} from '../../components/mobile/ClientLookup'
import {useStepBack,setHistoryStep} from '../../components/mobile/orderHistory'
import {MobileFold,usePhone} from '../../components/mobile/MobileWorkspace'
import {readDraft,saveDraft} from '../../components/mobile/orderDraft'
import {useEffect,useState,useRef} from 'react'
import {CreativePicker} from '../target/CreativePicker'
import type {Promotion} from '../../../shared/promotions'
import { DeliveryExpenseFields } from '../orders/DeliveryExpenseFields'
import {pickerKey,type OrderPickerChoice,type SourceKey} from '../orders/MainOrderSourcePicker'
import {appendScannedLine} from '../orders/saleScan'
import {MainClothingSourcePicker} from '../orders/MainClothingSourcePicker'
import {findExactExistingManualVariant} from '../orders/manualOrderCatalogPreview'
import {MainPickedOrderLine} from '../orders/MainPickedOrderLine'
import {MainWorkshopOrderModal,type WorkshopOrderFields,type ManualSource,type ManualOrderPreset} from '../orders/MainWorkshopOrderModal'
import '../../styles/188f-stock-trust.css'
type SectionContext = Record<string, any>

export function CreateOrderSection({ ctx }: { ctx: SectionContext }) {
  const {
    apiFetch,
    wholesaleMode = false,
    wholesaleCreateEnabled = false,
    onReturnCrmDeal,
    addCreateItem,
    addCreatePayment,
    applyCreateProductPick,
    ChoicePills,
    createDraft,
    createOrderFromDraft,
    createPricing,
    createTotals,
    resetCreateOrderDraft,
    formatMoney,
    formatOrderItemDetails,
    formatOrderItemTitle,
    FriendlyNumberInput,
    ManagerPicker,
    normalizeAudienceTypeValue,
    normalizeSuggestion,
    orderBusy,
    orderPanelStyle,
    references,
    removeCreateItem,
    removeCreatePayment,
    renderOrderSizeSelect,
    renderOrderSourceAvailability,
    sectorStyle,
    setCreateDraft,
    setOrderPanel,
    SmartPickerInput,
    sourceLabel,
    suggestionValues,
    updateCreateDraft,
    updateCreateItem,
    updateCreatePayment,
  } = ctx

  const phone=usePhone()
  const [issue,setIssue]=useState('')
  const [volatile,setVolatile]=useState(false)
  const saving=useRef(false)
  const [resume,setResume]=useState(()=>readDraft(ctx.draftUserId,wholesaleMode,ctx.draftSource))
  const [mobileStep,setMobileStep]=useState(resume?.step||1)
  const initialDraft=useRef(createDraft)
  useEffect(()=>{
    if(!phone || (initialDraft.current===createDraft&&!resume) || orderBusy)return
    setVolatile(!saveDraft(ctx.draftUserId,wholesaleMode,createDraft,mobileStep,ctx.draftSource))
  },[ctx.draftUserId,createDraft,mobileStep,wholesaleMode,orderBusy])
  useStepBack(setMobileStep)
  function goStep(step:number){
    setIssue('')
    if(phone&&step>mobileStep){
      const error=!createDraft.customerName?.trim()?'Укажите имя клиента':!/\d/.test(createDraft.customerPhone||'')?'Укажите телефон':
        !wholesaleMode&&!createDraft.managerId?'Выберите менеджера':!wholesaleMode&&!createDraft.creativeChoice?'Укажите крео, «Без таргета» или «Неизвестно»':
        step>2&&!actualItems.length?'Добавьте товар':step===4&&createPricing?.blockers?.some(b=>['overpayment','invalid_payment'].includes(b.code))?'Проверьте способ и сумму каждой оплаты':''
      if(error){
        setIssue(error)
        if(step>mobileStep+1)goToProblem(error==='Добавьте товар'?2:error.startsWith('Проверьте')?3:1)
        return
      }
    }
    goToProblem(step)
  }
  function goToProblem(step:number){
    setHistoryStep(step,mobileStep)
    setMobileStep(step);requestAnimationFrame(()=>document.querySelector('.mobile-create-steps')?.scrollIntoView({block:'start',behavior:'auto'}))}
  const [workshopOpen,setWorkshopOpen]=useState(false)
  const [manualSource,setManualSource]=useState<ManualSource>('workshop')
  const [manualPreset,setManualPreset]=useState<ManualOrderPreset|null>(null)
  const [catalogChoices,setCatalogChoices]=useState<OrderPickerChoice[]>([])
  const [promotions,setPromotions]=useState<Promotion[]>([])
  const [promotionLoaded,setPromotionLoaded]=useState(false)
  const [promotionError,setPromotionError]=useState('')
  useEffect(()=>{
    if(wholesaleMode)return
    let alive=true
    apiFetch('/api/promotions',{cache:'no-store'}).then(async (r:Response)=>{const d=await r.json();if(!r.ok||!d.ok)throw Error(d.message||'Акции недоступны');if(alive){setPromotions(d.records||[]);setPromotionLoaded(true)}}).catch(()=>{if(alive)setPromotionError('Не удалось загрузить акции. Проверьте цену вручную.')})
    return ()=>{alive=false}
  },[wholesaleMode])
  const [workshopEditing,setWorkshopEditing]=useState<number|null>(null)
  const [notice,setNotice]=useState<{message:string;id:number}|null>(null)
  useEffect(()=>{
    if(!notice)return
    const timer=setTimeout(()=>setNotice(null),2200)
    return ()=>clearTimeout(timer)
  },[notice])
  const [browse,setBrowse]=useState(false)
  function showBasket(){
    setBrowse(false)
    if(window.matchMedia('(max-width:820px)').matches)requestAnimationFrame(()=>
      document.querySelector('.mobile-create-steps')?.scrollIntoView({block:'start',behavior:'instant'}))
  }
  const notify=(message:string)=>{setNotice({message,id:Date.now()});showBasket()}
  const deliveryTotal=(createDraft.deliveryExpenses||[]).reduce((sum:number,row:any)=>sum+(Number(row.amount)||0),0)
  const actualItems=createDraft.items.filter((item:any)=>item.catalogVariantId||String(item.productName||'').trim())
  const [editingIndex,setEditingIndex]=useState<number|null>(null)
  const [pickerPending,setPickerPending]=useState(false)
  const [pickerRevision,setPickerRevision]=useState(0)
  const allocated=new Map<string,number>()
  for(const item of createDraft.items){
    if(!item.catalogVariantId||item.sourceType==='workshop')continue
    const source=item.sourceType==='boutique'?'boutique':'warehouse'
    const key=pickerKey(source,item.catalogVariantId)
    allocated.set(key,(allocated.get(key)||0)+Math.max(0,Number(item.quantity)||0))
  }
  const startManual=(origin:ManualSource='workshop',preset?:ManualOrderPreset)=>{
    setEditingIndex(null);setManualSource(origin);setManualPreset(preset||null)
    setWorkshopEditing(null);setWorkshopOpen(true)
  }
  const editManual=(index:number)=>{setEditingIndex(null);setManualPreset(null);setManualSource(createDraft.items[index]?.sourceType||'workshop');setWorkshopEditing(index);setWorkshopOpen(true)}
  const saveWorkshop=(item:WorkshopOrderFields)=>{
    setCreateDraft((current:any)=>({
      ...current,
      items:workshopEditing!==null&&current.items[workshopEditing]
        ?current.items.map((old:any,index:number)=>index===workshopEditing?{...old,...item}:old)
        :[...current.items.filter((old:any)=>old.catalogVariantId||String(old.productName||'').trim()),item],
    }))
    notify(workshopEditing===null
      ?item.sourceType==='workshop'?'Товар в цех добавлен в заказ':'Товар добавлен в заказ'
      :'Позиция обновлена')
    setWorkshopOpen(false);setWorkshopEditing(null);setManualPreset(null)
  }
  const saveWorkshopMany=(items:WorkshopOrderFields[])=>{
    setCreateDraft((current:any)=>({...current,items:[...current.items.filter((old:any)=>old.catalogVariantId||String(old.productName||'').trim()),...items]}))
    notify('Добавлено позиций в цех: '+items.length);setWorkshopOpen(false);setWorkshopEditing(null);setManualPreset(null)
  }
  const chooseVariant=(choice:OrderPickerChoice,source:SourceKey|'workshop',fields:any,insufficient:boolean,keepPicking=false)=>{
    const previous=editingIndex===null?null:createDraft.items[editingIndex]
    const own=previous&&Number(previous.catalogVariantId)===choice.variantId&&previous.sourceType===source
      ?Math.max(0,Number(previous.quantity)||0):0
    const already=source==='workshop'?0:allocated.get(pickerKey(source,choice.variantId))||0
    const available=source==='workshop'?0:Math.max(0,choice[source].free-already+own)
    const item={
      ...(previous||{}),
      productName:choice.productName,catalogVariantId:choice.variantId,manualCatalogEntry:false,
      audienceType:choice.category==='child'?'ДЕТСКИЙ':'ВЗРОСЛЫЙ',
      gender:choice.gender,color:choice.color,material:choice.material,
      length:choice.length,size:choice.size,
      sourceType:source,quantity:fields.quantity,
      availableAtPick:source==='workshop'?undefined:available,
      physicalAtPick:source==='workshop'?undefined:choice[source].physical,
      reservedAtPick:source==='workshop'?undefined:choice[source].reserved,
      unitPrice:fields.unitPrice,
      catalogPriceSnapshot:choice.salePrice,
      promotionPrice:wholesaleMode?null:fields.promotionPrice??null,
      priceOrigin:choice.salePrice===null?'manual':fields.unitPrice===choice.salePrice?'catalog':'manual',
      priceNeedsConfirmation:false,
      shortageAcknowledged:source!=='workshop'&&(insufficient||fields.quantity>available),
      workshopComment:fields.comment||'',workshopUrgent:fields.urgent||false,
      workshopDueDate:fields.dueDate||'',workshopDueTime:fields.dueTime||'',
    }
    if(fields.scanned && editingIndex===null && source!=='workshop'){
      setCreateDraft((current:any)=>({...current,items:appendScannedLine(
        current.items.filter((i:any)=>i.catalogVariantId||String(i.productName||'').trim()),item)}))
      setBrowse(true)
      return
    }
    setCreateDraft((current:any)=>({
      ...current,
      items:editingIndex!==null&&current.items[editingIndex]
        ?current.items.map((existing:any,index:number)=>index===editingIndex?item:existing)
        :[...current.items.filter((existing:any)=>existing.catalogVariantId||String(existing.productName||'').trim()),item],
    }))
    if(keepPicking&&phone&&editingIndex===null){
      setBrowse(true)
      setNotice({message:choice.productName+' · '+choice.size+' добавлен в заказ',id:Date.now()})
    }else notify(editingIndex===null?'Товар добавлен в заказ':'Позиция обновлена')
    setEditingIndex(null)
  }

  return (
    <article className="card wide sector-orders mobile-create-workspace" data-mobile-step={mobileStep} id={wholesaleMode ? 'wholesale-create' : 'create'} style={{ ...sectorStyle('orders'), ...orderPanelStyle(wholesaleMode ? 'wholesale-create' : 'create') }}>
              <div className="mobile-create-steps">{resume&&<div className="mobile-resume" role="status">Черновик восстановлен<button type="button" disabled={orderBusy||pickerPending||editingIndex!==null||workshopOpen} onClick={()=>{if(!confirm("Очистить данные и начать заново?"))return;resetCreateOrderDraft();setResume(null);goStep(1);setPickerRevision(x=>x+1)}}>Начать заново</button></div>}{volatile&&<strong role="alert">Память недоступна. Оставьте форму открытой.</strong>}<div className="mobile-create-title"><strong>{wholesaleMode?'Новый оптовый заказ':'Новый заказ'}</strong><span>Шаг {mobileStep} из 4</span></div><div className="mobile-create-progress" role="group" aria-label="Шаги создания заказа">{['Клиент','Товары','Оплата','Проверка'].map((label,i)=><button type="button" key={label} aria-current={mobileStep===i+1?'step':undefined} disabled={orderBusy||pickerPending||editingIndex!==null||workshopOpen} onClick={()=>goStep(i+1)}><span>{i+1}</span>{label}</button>)}</div></div>
              <div className="create-hero">
                <div>
                  <div className="card-label">{wholesaleMode ? 'Новый оптовый заказ' : 'Новый заказ'}</div>
                  <div className="card-meta">Сначала заполните детали заказа, затем добавьте товары и оплаты.</div>
                </div>
                <div className="orders-workspace-kpis create-kpis">
                  <div>
                    <span>Товаров</span>
                    <strong>{actualItems.length}</strong>
                  </div>
                  <div>
                    <span>Оплат</span>
                    <strong>{createDraft.payments.filter((payment) => String(payment.method || '').trim() && Number(payment.amount || 0) > 0).length}</strong>
                  </div>
                  <div>
                    <span>Долг</span>
                    <strong>{formatMoney(createTotals.debtAmount)}</strong>
                  </div>
                </div>
              </div>
    
              {!wholesaleMode&&createDraft.crmLeadId&&<div className="order-step-card" style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:12,flexWrap:"wrap"}}><div><strong>Заказ из CRM · {createDraft.crmLeadName||"Сделка"}</strong><div className="card-meta">Связь сохранится после оформления заказа.</div></div><button type="button" className="secondary compact" disabled={orderBusy} onClick={()=>onReturnCrmDeal?.(createDraft.crmLeadId)}>Вернуться в сделку</button></div>}
              <section className="order-step-card" data-create-step="1" id="sale-client-details">
                <div className="order-step-head">
                  <div className="order-step-index">1</div>
                  <div>
                    <h3>Клиент и условия заказа</h3>
                    <p>Основные данные заказа. Итоговая цена теперь складывается из цен товарных позиций.</p>
                  </div>
                </div>
                {phone&&ctx.clientSearch&&!wholesaleMode&&!createDraft.crmLeadId&&<ClientLookup request={apiFetch} apply={item=>setCreateDraft(d=>({...d,customerName:item.name||'',customerPhone:item.phone||'',city:item.city||d.city}))}/>}
                <div className="form-grid edit-grid">
                  <label>
                    <span>Дата</span>
                    <input
                      type="date"
                      value={createDraft.orderDate}
                      onChange={(event) => updateCreateDraft('orderDate', event.target.value)}
                    />
                  </label>
                  {!wholesaleMode && <label>
                    <span>Менеджер <b className="required-mark">*</b></span>
                    <ManagerPicker
                      valueId={createDraft.managerId}
                      valueName={createDraft.managerName}
                      options={references?.managerOptions || []}
                      onChange={(manager) => setCreateDraft((draft) => ({ ...draft, managerId: manager?.id || 0, managerName: manager?.name || '' }))}
                    />
                  </label>}
                  <label>
                    <span>Имя клиента <b className="required-mark">*</b></span>
                    <input required autoComplete="off" value={createDraft.customerName || ''}
                      onChange={(event) => updateCreateDraft('customerName', event.target.value)}
                      placeholder="Введите имя клиента" />
                  </label>
                  <label>
                    <span>Телефон клиента <b className="required-mark">*</b></span>
                    <input
                      type="tel" inputMode="tel" required value={createDraft.customerPhone}
                      onChange={(event) => updateCreateDraft('customerPhone', event.target.value)}
                      placeholder="Например: +7 777 123 45 67"
                    />
                  </label>
                  {!wholesaleMode&&<CreativePicker apiFetch={apiFetch} channel="retail" value={createDraft.creativeChoice||''} onChange={value=>setCreateDraft(draft=>({...draft,creativeChoice:value}))} disabled={orderBusy}/>}
                  <label>
                    <span>Город</span>
                    <SmartPickerInput
                      value={createDraft.city}
                      onChange={(value) => updateCreateDraft('city', value)}
                      placeholder="Город или населённый пункт"
                      options={suggestionValues.cities}
                    />
                  </label>
                  <label>
                    <span>Доставка</span>
                    <SmartPickerInput
                      value={createDraft.deliveryType}
                      onChange={(value) => updateCreateDraft('deliveryType', value)}
                      placeholder="Выберите доставку"
                      options={suggestionValues.deliveryTypes}
                    />
                  </label>
                  <MobileFold title="Комментарий и план оплаты" initial={!!(createDraft.comment||createDraft.orderPaymentMethod)}>
                  <label>
                    <span>Планируемый способ оплаты</span>
                    <SmartPickerInput
                      value={createDraft.orderPaymentMethod}
                      onChange={(value) => updateCreateDraft('orderPaymentMethod', value)}
                      placeholder="Как клиент будет оплачивать заказ"
                      strictOptions options={suggestionValues.paymentMethods}
                    />
                    <small>Оплату внесите на шаге «Оплата». Здесь указывается только намерение клиента.</small>
                  </label>
                  <label className="wide-field">
                    <span>Комментарий</span>
                    <input
                      value={createDraft.comment}
                      onChange={(event) => updateCreateDraft('comment', event.target.value)}
                      placeholder="Необязательно: адрес, пожелание, уточнение"
                    />
                  </label>
                  </MobileFold>
                </div>
              </section>
              <section className="order-step-card" data-create-step="2">
                <div className="order-step-head order-step-head-split">
                  <div className="order-step-head-main">
                    <div className="order-step-index">2</div>
                    <div>
                      <h3>Товары в заказе</h3>
                      <p>Укажите количество и цену, по которой клиент купил товар. Предложенную цену можно изменить.</p>
                    </div>
                  </div>
                  
                </div>
                {phone&&notice&&<div className="phone-read" role="status">✓ {notice.message}</div>}<div className="main-sale-workspace" data-basket={actualItems.length>0&&!browse&&editingIndex===null&&!pickerPending}>
                  {actualItems.length>0&&editingIndex===null&&<button type="button" className="secondary mobile-basket-toggle"
                    disabled={pickerPending} onClick={()=>{setBrowse(!browse);if(browse)showBasket()}}>
                    {browse?'← В заказ · '+actualItems.length:'+ Добавить ещё товар'}
                  </button>}
                  <div className="main-sale-picker-pane">
                    {!wholesaleMode&&promotionError&&<p className="mini-panel-note" role="status">{promotionError}</p>}
                    <MainClothingSourcePicker promotions={wholesaleMode?[]:promotions} key={pickerRevision} allowNextSize={phone} wholesaleMode={wholesaleMode} allocated={allocated} onCommit={chooseVariant} onManual={startManual}
                      onUndoScan={(index,qty)=>qty===1?removeCreateItem(index):updateCreateItem(index,'quantity',qty-1)}
                      scanItems={createDraft.items} scanDisabled={orderBusy||workshopOpen||(phone&&mobileStep!==2)}
                      scanPrices={wholesaleMode||promotionLoaded?'ready':promotionError?'failed':'loading'}
                      onVariantsLoaded={setCatalogChoices}
                      onPendingChange={setPickerPending}
                      editing={editingIndex===null||!createDraft.items[editingIndex]?null:{index:editingIndex,item:createDraft.items[editingIndex]}}
                      onCancelEdit={()=>setEditingIndex(null)}/>
                  </div>
                  <aside className="main-sale-basket" aria-label="Состав заказа">
                    <div className="main-sale-basket-head">
                      <h3>В заказе</h3>
                      <span>{actualItems.length} поз.</span>
                    </div>
                    {actualItems.length===0&&
                      <p className="main-sale-basket-empty">Пока нет товаров. Выбранные позиции появятся здесь.</p>}
                  {createDraft.items.map((item:any,index:number)=>(
                    !item.catalogVariantId&&!String(item.productName||'').trim()?null:
                    <div className="main-sale-basket-entry" key={`basket-item-${index}`}>
                      <div className="main-basket-title">
                        <strong>{String(item.productName||'').trim()}</strong>
                        <span className={`main-basket-source source-${item.sourceType||'workshop'}`}>{sourceLabel(item.sourceType||'workshop')}</span>
                      </div>
                      <p className="main-basket-details">
                        {[
                          item.gender==='ЖЕН'?'Женский':item.gender==='МУЖ'?'Мужской':item.gender||'',
                          String(item.material||'').trim().toUpperCase()==='СТАНДАРТ'?'':item.material||'',item.color||'',
                          item.length?(String(item.length).trim().toUpperCase()==='СТАНДАРТ'?'':item.length):'',
                          ['БЕЗ РАЗМЕРА','БЕЗРАЗМЕРА','Б/Р'].includes(String(item.size||'').trim().toUpperCase())
                            ?'Без размера'
                            :(String(item.audienceType).toUpperCase()==='ДЕТСКИЙ'?'Возраст ':'Размер ')+(item.size||'не указан'),
                        ].filter(Boolean).join(' · ')}
                      </p>
                      {!item.catalogVariantId&&item.sourceType!=='workshop'&&
                        <p className="main-basket-catalog-note">{catalogChoices.length===0
                           ?'Товар указан вручную. Проверим его наличие при сохранении.'
                           :findExactExistingManualVariant(item,catalogChoices)
                             ?'Такой вариант уже есть в каталоге. При сохранении проверим наличие в выбранном месте.'
                             :'Точный вариант не найден. После сохранения потребуется уточнить товар и наличие.'}</p>}
                      {item.workshopUrgent&&<span className="main-basket-urgent">Срочно · {item.workshopDueDate||'срок не указан'}</span>}
                      {!wholesaleMode&&item.promotionPrice!=null&&<small className="main-basket-catalog-note">Акция: {formatMoney(item.promotionPrice)}{Number(item.unitPrice)!==item.promotionPrice?' · цена изменена':''}</small>}
                      <div className="main-basket-price">
                        <span>{Number(item.quantity)||1} шт. × {item.unitPrice==null?'Цена не указана':formatMoney(Number(item.unitPrice))}</span>
                        <strong>{item.unitPrice==null?'—':formatMoney(Number(item.unitPrice||0)*Number(item.quantity||0))}</strong>
                      </div>
                      {item.workshopComment&&item.sourceType==='workshop'&&<p className="main-basket-comment">Цеху: {item.workshopComment}</p>}
                      <div className="main-basket-actions">
                        <button type="button" className="secondary compact" onClick={()=>{
                          if(item.catalogVariantId){setEditingIndex(index);goStep(2)}
                          else editManual(index)
                        }}>Изменить товар</button>
                        <button type="button" className="ghost danger compact" onClick={()=>{removeCreateItem(index);setEditingIndex(null)}}>Убрать</button>
                      </div>
                      {item.catalogVariantId&&<details className="main-basket-editor">
                        <summary>Изменить количество и цену</summary>
                        <MainPickedOrderLine item={item} index={index} update={updateCreateItem} formatMoney={formatMoney}/>
                      </details>}
                    </div>
                  ))}
                  <div className="main-sale-basket-total"><span>Итого</span>
                    <strong>{formatMoney(Number(createTotals.totalAmount)||0)}</strong>
                  </div>
                  <button type="button" className="primary" style={{width:'100%'}}
                    disabled={editingIndex!==null||pickerPending}
                    onClick={()=>{if(window.matchMedia('(max-width:820px)').matches)goStep(3);else document.getElementById('sale-payments')?.scrollIntoView({behavior:'smooth',block:'start'})}}>
                    Перейти к оплатам
                  </button>
                  </aside>
                </div>
                
              </section>
    
              <section className="order-step-card" data-create-step="3" id="sale-payments">
                <div className="order-step-head order-step-head-split">
                  <div className="order-step-head-main">
                    <div className="order-step-index">3</div>
                    <div>
                      <h3>Оплаты</h3>
                      <p>Можно добавить несколько способов оплаты, включая КАСПИ МАГАЗИН. Неоплаченная часть останется в долге.</p>
                    </div>
                  </div>
                  {phone&&<div className="phone-read" aria-live="polite">
                    <span>Заказ <b>{createPricing?.totalAmount===null?'—':formatMoney(createTotals.totalAmount)}</b></span>
                    <span>Получено <b>{formatMoney(createTotals.receivedAmount)}</b></span>
                    <span>Долг <b>{createPricing?.debtAmount===null?'—':formatMoney(createTotals.debtAmount)}</b></span>
                  </div>}
                  <button className="secondary compact" type="button" onClick={addCreatePayment}>+ Добавить оплату</button>
                </div>
                <div className="stack">
                    {createDraft.payments.map((payment, index) => (
                      <div className="mini-item order-payment-card" key={`create-payment-${index}`}>
                        <div className="mini-item-head"><strong>Оплата {index + 1}</strong><button className="ghost danger compact" type="button" onClick={() => removeCreatePayment(index)}>Удалить</button></div>
                        <div className="subgrid order-payment-grid">
                          <label><span>Дата</span><input aria-label={'Дата оплаты '+(index+1)} type="date" value={payment.paymentDate} onChange={(event) => updateCreatePayment(index, 'paymentDate', event.target.value)} /></label>
                          <label><span>Способ оплаты</span>{phone?<select aria-label={'Способ оплаты '+(index+1)} value={payment.method||''} onChange={e=>updateCreatePayment(index,'method',e.target.value)}><option value="">Выберите</option>{suggestionValues.paymentMethods.map(v=><option key={v}>{v}</option>)}</select>:<SmartPickerInput value={payment.method} onChange={(value) => updateCreatePayment(index, 'method', value)} placeholder="Выберите способ" strictOptions options={suggestionValues.paymentMethods} />}</label>
                          <label><span>Полученная сумма</span><FriendlyNumberInput aria-label={'Полученная сумма '+(index+1)} type="number" min="0" value={payment.amount ?? 0} onChange={(event) => updateCreatePayment(index, 'amount', Number(event.target.value))} /></label>
                          {phone&&payment.method&&!Number(payment.amount)&&<p role="status">Сумма не введена. Оплата не учтена.</p>}
                          {phone&&createTotals.debtAmount>0&&payment.method&&<button className="secondary" type="button" onClick={()=>updateCreatePayment(index,'amount',Number(payment.amount||0)+Number(createTotals.debtAmount))}>Внести остаток · {formatMoney(createTotals.debtAmount)}</button>}
                        </div>
                      </div>
                    ))}
                  </div>
              </section>
              <section className="order-step-card" data-create-step="3">
                <MobileFold title={deliveryTotal?'Расход на доставку · '+formatMoney(deliveryTotal):'Добавить расход на доставку'} initial={deliveryTotal>0}>
                <DeliveryExpenseFields step={4} entries={createDraft.deliveryExpenses||[]} methods={suggestionValues.paymentMethods}
                  defaultDate={createDraft.orderDate} disabled={orderBusy}
                  onChange={entries=>updateCreateDraft('deliveryExpenses',entries)}/>
                </MobileFold>
              </section>
              <section className="order-step-card" data-create-step="4">
                <div className="order-step-head">
                  <div className="order-step-index">5</div>
                  <div>
                    <h3>Проверка заказа</h3>
                    <div className="mobile-order-review"><strong>{createDraft.customerName} · {createDraft.customerPhone}</strong>
                      <span>{[createDraft.city,createDraft.deliveryType,createDraft.orderDate].filter(Boolean).join(' · ')}</span>
                      <div className="phone-buttons"><button className="secondary compact" type="button" disabled={orderBusy} onClick={()=>goStep(1)}>Данные</button><button className="secondary compact" type="button" disabled={orderBusy} onClick={()=>goStep(3)}>Оплата</button></div>
                    </div>
                    <p>Перед сохранением сверьте цены позиций и оплаты. Итог заказа и долг рассчитываются автоматически.</p>
                  </div>
                </div>
                <div className="editor-summary order-check-panel">
                  <div className="editor-summary-head">
                    <div>
                      <strong>Итог по заказу</strong>
                      <span>Первичная оплата и долг определяются автоматически, вручную выбирать ничего не нужно.</span>
                    </div>
                    <span className={`status-pill ${createPricing?.status !== 'ready' || createTotals.debtAmount > 0 ? 'status-warning' : 'status-online'}`}>
                      {createPricing?.status !== 'ready' ? 'Нужно проверить' : createTotals.debtAmount <= 0 ? 'Оплата совпала' : 'Есть долг'}
                    </span>
                  </div>
                  <div className="editor-summary-grid">
                    <div>
                      <span>Итого по позициям</span>
                      <strong>{createPricing?.totalAmount === null ? '—' : formatMoney(createTotals.totalAmount)}</strong>
                    </div>
                    <div>
                      <span>Получено</span>
                      <strong>{formatMoney(createTotals.receivedAmount)}</strong>
                    </div>
                    <div>
                      <span>Долг</span>
                      <strong>{createPricing?.debtAmount === null ? '—' : formatMoney(createTotals.debtAmount)}</strong>
                    </div>
                    <div>
                      <span>Позиции</span>
                      <strong>{actualItems.length}</strong>
                    </div>
                    <div className="delivery-expense-summary">
                      <span>Расход на доставку</span>
                      <strong>{deliveryTotal>0?formatMoney(deliveryTotal):'Не указан'}</strong>
                    </div>
                  </div>
                </div>
    
                <div className="order-create-item-summary">
                  <div className="order-create-item-summary-head">
                    <strong>Состав заказа</strong>
                    <span>{actualItems.length} поз. · {actualItems.reduce((sum:any,item:any) => sum + Math.max(0, Number(item.quantity || 0)), 0)} шт.</span>
                  </div>
                  <div className="order-create-item-summary-list">
                    {actualItems.map((item:any, index:number) => (
                      <div className="order-create-item-summary-row order-summary-card" key={`create-summary-${index}`}>
                        <span className="order-create-item-summary-index">{index + 1}</span>
                        <div className="order-summary-card-body">
                          <strong>{String(item.productName || '').trim() || 'Товар не указан'}</strong>
                          {formatOrderItemDetails(item) ? <span>{formatOrderItemDetails(item)}</span> : <small>Характеристики пока не заполнены</small>}
                        </div>
                        <div className="order-summary-card-side">
                          <span className={`order-create-item-summary-source source-${item.sourceType || 'warehouse'}`}>{sourceLabel(item.sourceType || 'warehouse')}</span>
                          <strong>× {Math.max(0, Number(item.quantity || 0))}</strong>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
    
                {createPricing?.status === 'blocked' ? (
                  <div className="order-manager-required" role="alert">
                    {(createPricing.blockers || []).map((blocker:any, index:number) => <div key={index}>{
                      blocker.code === 'invalid_payment' ? 'Оплата '+(Number(blocker.paymentIndex)+1)+': укажите корректную сумму и выберите способ оплаты из справочника.'
                        : blocker.code === 'overpayment' ? 'Сумма оплат превышает итог заказа.'
                        : blocker.code === 'empty_items' ? 'Добавьте хотя бы один товар.'
                        : blocker.code === 'invalid_quantity' ? 'Позиция '+(Number(blocker.itemIndex)+1)+': проверьте количество.'
                        : 'Позиция '+(Number(blocker.itemIndex)+1)+': проверьте цену продажи.'
                    }</div>)}
                  </div>
                ) : null}

                {!wholesaleMode && !Number(createDraft.managerId || 0) ? (
                  <div className="order-manager-required" role="alert">
                    Выберите менеджера. Без менеджера заказ сохранить нельзя.
                  </div>
                ) : null}

                <div className="actions order-create-actions form-bottom-actions">
                  <button
                    className="primary"
                    onClick={async()=>{
                      if(saving.current||orderBusy)return
                      if(phone&&createTotals.debtAmount>0&&!confirm('После сохранения останется долг '+formatMoney(createTotals.debtAmount)+'. Сохранить заказ?'))return
                      saving.current=true
                      try{await createOrderFromDraft()}finally{saving.current=false}
                    }}
                    disabled={(wholesaleMode && !wholesaleCreateEnabled) || orderBusy || (!wholesaleMode && !Number(createDraft.managerId || 0)) || !String(createDraft.customerName || '').trim() || !/\d/.test(String(createDraft.customerPhone || '')) || (!wholesaleMode&&!createDraft.creativeChoice) || editingIndex!==null || pickerPending || workshopOpen}
                    title={wholesaleMode && !wholesaleCreateEnabled ? 'Создание оптовых заказов пока недоступно' : !wholesaleMode && !Number(createDraft.managerId || 0) ? 'Сначала выберите менеджера' : !String(createDraft.customerName || '').trim() ? 'Укажите имя клиента' : !/\d/.test(String(createDraft.customerPhone || '')) ? 'Укажите номер телефона клиента' : !wholesaleMode&&!createDraft.creativeChoice ? 'Выберите крео или рекламный источник' : undefined}
                  >
                    {orderBusy ? 'Создаю...' : 'Сохранить заказ'}
                  </button>
                  <button className="secondary" type="button" disabled={orderBusy} onClick={()=>{if(phone&&!confirm("Очистить введённые данные?"))return;setEditingIndex(null);setPickerPending(false);setPickerRevision(x=>x+1);setWorkshopOpen(false);setWorkshopEditing(null);setManualPreset(null);setNotice(null);goStep(1);setResume(null);resetCreateOrderDraft()}}>
                    Очистить форму
                  </button>
                  <button className="secondary back-action" type="button" onClick={() => setOrderPanel(wholesaleMode ? 'wholesale-list' : 'list')} disabled={orderBusy}>
                    Назад к таблице
                  </button>
                </div>
              </section>
              <div className="mobile-create-footer">{issue&&<strong role="alert" className="phone-step-error">{issue}</strong>}<div><small>Итого</small><strong>{createPricing?.totalAmount===null?'—':formatMoney(createTotals.totalAmount)}</strong></div>{mobileStep>1&&<button type="button" className="secondary" disabled={orderBusy||pickerPending||editingIndex!==null||workshopOpen} onClick={()=>goStep(mobileStep-1)}>Назад</button>}{mobileStep<4&&<button type="button" className="primary" disabled={orderBusy||pickerPending||editingIndex!==null||workshopOpen} onClick={()=>goStep(mobileStep+1)}>Далее</button>}</div>
              {workshopOpen&&<MainWorkshopOrderModal
                initial={workshopEditing===null?null:createDraft.items[workshopEditing]}
                source={manualSource}
                preset={workshopEditing===null?manualPreset:null}
                suggestions={suggestionValues}
                catalogVariants={catalogChoices}
                promotions={wholesaleMode?[]:promotions}
                onClose={()=>{setWorkshopOpen(false);setWorkshopEditing(null);setManualPreset(null)}}
                onSave={saveWorkshop} onSaveMany={workshopEditing===null?saveWorkshopMany:undefined}/>}
              {notice&&!phone&&<div className="main-sale-toast" role="status" aria-live="polite" key={notice.id}>
                <span aria-hidden="true">✓</span>{notice.message}
              </div>}
            </article>
  )
}
