import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { DdsDirectoryPanel } from './DdsDirectoryPanel'
import { DdsExpenseDetails } from './DdsExpenseDetails'
import { ddsDateLabel, ddsKindLabel, ddsMoney, ddsMonthLabel, ddsSignedAmount, type DdsEntry, type DdsReport } from './ddsTypes'
import './dds.css'

type Props={apiFetch:(url:string, init?:RequestInit)=>Promise<Response>;isAdmin:boolean}
type View='expenses'|'funds'|'report'|'directory'
const currentDay=()=>{
  const parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Almaty',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date())
  const part=(name:string)=>parts.find(value=>value.type===name)?.value||''
  return part('year')+'-'+part('month')+'-'+part('day')
}
const freshExpense=()=>({date:currentDay(),category:'',article:'',amount:'',comment:''})
const freshFunds=()=>({date:currentDay(),amount:'',comment:''})
const integerAmount=(value:string)=>Number.isSafeInteger(Number(value))&&Number(value)>0&&Number(value)<=1000000000
const validMonth=(value:string)=>/^20\d{2}-(0[1-9]|1[0-2])$/.test(value)

function DdsDialog({title,description,children,onClose}:{
  title:string;description:string;children:ReactNode;onClose:()=>void
}) {
  const ref=useRef<HTMLDivElement>(null)
  useEffect(()=>{
    const previous=document.activeElement instanceof HTMLElement?document.activeElement:null
    const area=ref.current
    const selectable=()=>Array.from(area?.querySelectorAll<HTMLElement>('input:not([disabled]),button:not([disabled]),select:not([disabled])')||[])
    selectable()[0]?.focus()
    const onKey=(event:KeyboardEvent)=>{
      if(event.key==='Escape'){event.preventDefault();onClose();return}
      if(event.key!=='Tab')return
      const items=selectable()
      if(!items.length)return
      const first=items[0],last=items[items.length-1]
      if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus()}
      else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus()}
    }
    document.addEventListener('keydown',onKey)
    return ()=>{document.removeEventListener('keydown',onKey);if(previous?.isConnected)previous.focus()}
  },[onClose])
  return <div className="dds-modal-shade" role="presentation">
    <div className="dds-modal" ref={ref} role="dialog" aria-modal="true" aria-label={title}>
      <div className="dds-modal-heading">
        <div><h3>{title}</h3><p>{description}</p></div>
        <button type="button" className="dds-icon-button" aria-label="Закрыть" onClick={onClose}>×</button>
      </div>
      {children}
    </div>
  </div>
}

function DdsTransactions({entries,isAdmin,saving,onReverse,onEdit,onViewEdits,short=false}:{
  entries:DdsEntry[];isAdmin:boolean;saving:boolean;onReverse:(id:number)=>void;
  onEdit:(entry:DdsEntry)=>void;onViewEdits:(entry:DdsEntry)=>void;short?:boolean
}) {
  if(entries.length===0) return <div className="dds-empty">
    <strong>Пока нет операций</strong><span>После первой записи история появится здесь.</span>
  </div>
  const visible=short?entries.slice(0,8):entries
  const days=new Map<string,DdsEntry[]>()
  for(const entry of visible){const rows=days.get(entry.businessDate)||[];rows.push(entry);days.set(entry.businessDate,rows)}
  return <div className="dds-timeline">
    {Array.from(days,([date,items])=><div className="dds-day" key={date}>
      <div className="dds-day-label">{ddsDateLabel(date)}</div>
      {items.map(entry=>{
        const signed=ddsSignedAmount(entry)
        const name=entry.article || (entry.kind==='funding'?'Пополнение средств':entry.kind.startsWith('balance_adjustment_')?'Корректировка остатка':'Исправление записи')
        return <div className="dds-transaction" key={entry.id}>
          <div className={'dds-transaction-icon '+(signed>=0?'is-in':'is-out')} aria-hidden="true">{signed>=0?'+':'−'}</div>
          <div className="dds-transaction-title">
            <strong>{name}</strong>
            <span>{ddsKindLabel[entry.kind]}{entry.category?' · '+entry.category:''}</span>
            {entry.comment&&<div className="dds-transaction-comment">
              <span>{entry.kind==='funding'?'Кому / назначение:':'Комментарий:'}</span>
              <strong>{entry.comment}</strong>
            </div>}
            {entry.kind.startsWith('balance_adjustment_')&&typeof entry.balanceBefore==='number'&&typeof entry.balanceAfter==='number'&&<small>{ddsMoney(entry.balanceBefore)} → {ddsMoney(entry.balanceAfter)}</small>}
            {Boolean(entry.reversed)&&<small className="dds-reversed">Исходная запись отменена</small>}
            {Boolean(entry.editedAt)&&<button type="button" className="dds-text-button dds-edit-history-link" onClick={()=>onViewEdits(entry)}>Исправлено · история изменений ({entry.editVersion})</button>}
          </div>
          <div className="dds-transaction-side">
            <strong className={signed>=0?'is-plus':'is-minus'}>{signed>=0?'+':'−'}{ddsMoney(Math.abs(signed))}</strong>
            {isAdmin&&(entry.kind==='funding'||entry.kind==='expense')&&!entry.reversed&&<div className="dds-transaction-controls">
              <button type="button" className="dds-text-button" disabled={saving} onClick={()=>onEdit(entry)}>Изменить</button>
              <button type="button" className="dds-text-button" disabled={saving} onClick={()=>onReverse(entry.id)}>Отменить</button>
            </div>}
          </div>
        </div>
      })}
    </div>)}
  </div>
}

export function DdsWorkspace({apiFetch,isAdmin}:Props) {
  const [view,setView]=useState<View>('expenses')
  const [month,setMonth]=useState(()=>currentDay().slice(0,7))
  const [data,setData]=useState<DdsReport|null>(null)
  const [reportRevision,setReportRevision]=useState(0)
  const [loading,setLoading]=useState(false)
  const [saving,setSaving]=useState(false)
  const [exporting,setExporting]=useState(false)
  const [error,setError]=useState('')
  const [notice,setNotice]=useState('')
  const [expense,setExpense]=useState(freshExpense)
  const [funds,setFunds]=useState(freshFunds)
  const [adjustment,setAdjustment]=useState<{expected:number;actual:string;reason:string}|null>(null)
  const [reverseId,setReverseId]=useState<number|null>(null)
  const [reverseReason,setReverseReason]=useState('')
  const [editEntry,setEditEntry]=useState<DdsEntry|null>(null)
  const [editAudit,setEditAudit]=useState<{entryId:number;edits:Array<{editVersion:number;changedAt:string;reason:string;oldAmount:number;newAmount:number;oldBusinessDate:string;newBusinessDate:string;oldCategory:string;newCategory:string;oldArticle:string;newArticle:string;oldComment:string;newComment:string}>}|null>(null)
  const [editDraft,setEditDraft]=useState({date:'',amount:'',category:'',article:'',comment:'',reason:''})
  const [historyEntries,setHistoryEntries]=useState<DdsEntry[]>([])
  const [historyCursor,setHistoryCursor]=useState<{beforeDate:string;beforeId:number}|null>(null)
  const [historyHasMore,setHistoryHasMore]=useState(false)
  const [historyBusy,setHistoryBusy]=useState(false)
  const [historyThroughDate,setHistoryThroughDate]=useState('')
  const historyToken=useRef(0)
  const historyLoadingRef=useRef(false)
  const editRequestRef=useRef<{fingerprint:string;id:string}|null>(null)
  const readToken=useRef(0)
  const requestRef=useRef<{fingerprint:string;id:string}|null>(null)
  const savingRef=useRef(false)

  const closeReversal=useCallback(()=>setReverseId(null),[])
  const refresh=useCallback(async(forMonth:string)=>{
    const token=++readToken.current
    setLoading(true)
    try{
      const response=await apiFetch('/api/dds?month='+encodeURIComponent(forMonth))
      const payload=await response.json() as DdsReport & {message?:string}
      if(!response.ok||!payload.ok)throw new Error(payload.message||'Не удалось загрузить ДДС.')
      if(token===readToken.current){setData(payload);setReportRevision(value=>value+1);setError('')}
    }catch(failure){
      if(token===readToken.current)setError(failure instanceof Error?failure.message:'Не удалось загрузить ДДС.')
    }finally{if(token===readToken.current)setLoading(false)}
  },[apiFetch])
  useEffect(()=>{void refresh(month);return()=>{readToken.current++}},[month,refresh])

  const loadHistory=useCallback(async(reset:boolean,throughDate:string,cursor?:{beforeDate:string;beforeId:number}|null)=>{
    if(historyLoadingRef.current&&!reset)return
    const token=++historyToken.current
    historyLoadingRef.current=true
    setHistoryBusy(true)
    try{
      const q=new URLSearchParams()
      if(throughDate)q.set('throughDate',throughDate)
      if(!reset&&cursor){q.set('beforeDate',cursor.beforeDate);q.set('beforeId',String(cursor.beforeId))}
      const response=await apiFetch('/api/dds/entries?'+q.toString())
      const body=await response.json() as {ok:boolean;entries:DdsEntry[];hasMore:boolean;
        nextCursor:{beforeDate:string;beforeId:number}|null;message?:string}
      if(!response.ok||!body.ok)throw new Error(body.message||'Не удалось загрузить историю ДДС.')
      if(token===historyToken.current){
        setHistoryEntries(previous=>reset?body.entries:[...previous,...body.entries.filter(row=>!previous.some(old=>old.id===row.id))])
        setHistoryCursor(body.nextCursor)
        setHistoryHasMore(body.hasMore)
      }
    }catch(cause){
      if(token===historyToken.current)setError(cause instanceof Error?cause.message:'Не удалось загрузить историю ДДС.')
    }finally{
      if(token===historyToken.current){setHistoryBusy(false);historyLoadingRef.current=false}
    }
  },[apiFetch])
  useEffect(()=>{void loadHistory(true,'');return()=>{historyToken.current++}},[loadHistory])
  const openEditAudit=async(entry:DdsEntry)=>{
    if(!canManage)return
    setError('')
    try{
      const response=await apiFetch('/api/dds/entries/'+entry.id+'/edits')
      const value=await response.json() as {ok:boolean;message?:string;edits:NonNullable<typeof editAudit>['edits']}
      if(!response.ok||!value.ok)throw new Error(value.message||'Не удалось загрузить изменения.')
      setEditAudit({entryId:entry.id,edits:value.edits})
    }catch(err){setError(err instanceof Error?err.message:'Не удалось загрузить историю изменений.')}
  }

  const startEdit=(entry:DdsEntry)=>{
    setEditEntry(entry)
    editRequestRef.current=null
    setEditDraft({date:entry.businessDate,amount:String(entry.amount),category:entry.category,
      article:entry.article,comment:entry.comment,reason:''})
    setError('')
  }
  const closeEdit=()=>{if(!saving){setEditEntry(null);editRequestRef.current=null}}
  const saveEdit=async(event:FormEvent)=>{
    event.preventDefault()
    if(!editEntry||savingRef.current||!canManage||!integerAmount(editDraft.amount)||editDraft.reason.trim().length<3)return
    const payload={businessDate:editDraft.date,amount:Number(editDraft.amount),category:editDraft.category,
      article:editDraft.article,comment:editDraft.comment.trim(),reason:editDraft.reason.trim(),
      expectedVersion:editEntry.editVersion||0}
    const fingerprint=editEntry.id+JSON.stringify(payload)
    if(!editRequestRef.current||editRequestRef.current.fingerprint!==fingerprint)
      editRequestRef.current={fingerprint,id:crypto.randomUUID()}
    savingRef.current=true;setSaving(true);setError('');setNotice('')
    try{
      const response=await apiFetch('/api/dds/entries/'+editEntry.id,{method:'PATCH',
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({...payload,requestId:editRequestRef.current.id})})
      const body=await response.json() as {ok:boolean;message?:string}
      if(!response.ok||!body.ok)throw new Error(body.message||'Не удалось исправить запись.')
      editRequestRef.current=null
      setEditEntry(null)
      await Promise.all([refresh(month),loadHistory(true,historyThroughDate)])
      setNotice('Запись исправлена. Предыдущие значения сохранены в истории изменений.')
    }catch(cause){setError(cause instanceof Error?cause.message:'Не удалось исправить запись.')}
    finally{savingRef.current=false;setSaving(false)}
  }

  const accurate=data?.month===month?data:null
  const canManage=isAdmin||Boolean(accurate?.permissions?.canEdit)
  const closeAdjustment=useCallback(()=>{if(!savingRef.current)setAdjustment(null)},[])
  const editCategory=accurate?.directory.find(group=>group.name===editDraft.category)
  const category=accurate?.directory.find(group=>group.name===expense.category&&group.active)
  const needsComment=expense.category.startsWith('Зарплата')||expense.article==='Прочее'
  const insufficientFunds=Boolean(accurate&&integerAmount(expense.amount)&&Number(expense.amount)>accurate.currentBalance)
  const canSaveExpense=Boolean(accurate&&!insufficientFunds&&expense.date&&integerAmount(expense.amount)&&category&&
    category.articles.some(article=>article.active&&article.name===expense.article)&&(!needsComment||expense.comment.trim()))
  const shownCategories=useMemo(()=>accurate?.categories.filter(group=>group.articles.length>0)||[],[accurate])
  const maxCategory=Math.max(1,...shownCategories.map(x=>Math.abs(x.total)))

  async function post(path:string,payload:Record<string,unknown>) {
    if(savingRef.current)return false
    const fingerprint=path+JSON.stringify(payload)
    if(!requestRef.current||requestRef.current.fingerprint!==fingerprint)
      requestRef.current={fingerprint,id:crypto.randomUUID()}
    savingRef.current=true;setSaving(true);setError('');setNotice('')
    try{
      const response=await apiFetch(path,{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({...payload,requestId:requestRef.current.id})})
      const result=await response.json() as {ok:boolean;message?:string}
      if(!response.ok||!result.ok)throw new Error(result.message||'Не удалось сохранить операцию.')
      requestRef.current=null
      await Promise.all([refresh(month),loadHistory(true,historyThroughDate)])
      return true
    }catch(failure){
      setError(failure instanceof Error?failure.message:'Не удалось сохранить. Повторите действие.')
      return false
    }finally{savingRef.current=false;setSaving(false)}
  }
  async function saveExpense(event:FormEvent){
    event.preventDefault()
    if(!canSaveExpense)return
    const date=expense.date
    const result=await post('/api/dds/expenses',{
      businessDate:date,category:expense.category,article:expense.article,
      amount:Number(expense.amount),comment:expense.comment.trim()
    })
    if(result){
      setExpense(freshExpense())
      if(month!==date.slice(0,7))setMonth(date.slice(0,7))
      setNotice('Расход сохранён. Остаток обновлён.')
    }
  }
  async function saveFunds(event:FormEvent){
    event.preventDefault()
    if(!canManage||!integerAmount(funds.amount)||!funds.date)return
    const result=await post('/api/dds/funds',{
      businessDate:funds.date,amount:Number(funds.amount),comment:funds.comment.trim()
    })
    if(result){
      setFunds(freshFunds())
      if(month!==funds.date.slice(0,7))setMonth(funds.date.slice(0,7))
      setNotice('Пополнение сохранено.')
    }
  }
  async function saveAdjustment(event:FormEvent){
    event.preventDefault()
    if(!adjustment||!canManage||savingRef.current||!adjustment.actual.trim())return
    const actual=Number(adjustment.actual)
    if(!Number.isSafeInteger(actual)||actual<0||actual===adjustment.expected||Math.abs(actual-adjustment.expected)>1000000000)return
    if(await post('/api/dds/balance-adjustments',{expectedBalance:adjustment.expected,actualBalance:actual,reason:adjustment.reason.trim()})){
      setAdjustment(null);setNotice('Остаток скорректирован.')
    }
  }
  async function reverseEntry(){
    if(!canManage||!reverseId||reverseReason.trim().length<3)return
    if(await post('/api/dds/entries/'+reverseId+'/reverse',{comment:reverseReason.trim()})){
      setReverseId(null);setReverseReason('');setNotice('Исправление сохранено в истории.')
    }
  }
  async function addDirectoryCategory(name:string){
    const success=await post('/api/dds/directory/categories',{name})
    if(success)setNotice('Категория «'+name+'» сохранена.')
    return success
  }
  async function addDirectoryArticle(categoryId:number,name:string){
    const success=await post('/api/dds/directory/categories/'+categoryId+'/articles',{name})
    if(success)setNotice('Статья «'+name+'» сохранена.')
    return success
  }
  async function changeDirectoryCategory(categoryId:number,active:boolean){
    const success=await post('/api/dds/directory/categories/'+categoryId+'/active',{active})
    if(success)setNotice(active?'Категория снова доступна.':'Категория скрыта из новых расходов.')
    return success
  }
  async function changeDirectoryArticle(articleId:number,active:boolean){
    const success=await post('/api/dds/directory/articles/'+articleId+'/active',{active})
    if(success)setNotice(active?'Статья снова доступна.':'Статья скрыта из новых расходов.')
    return success
  }
  async function exportXlsx(){
    if(!accurate||loading||exporting)return
    if(accurate.entries.length>=2000){setError('В истории более 2000 записей. Неполный отчёт скачивать нельзя.');return}
    setExporting(true);setError('')
    try{
      const {buildDdsXlsx}=await import('./ddsExcel')
      const bytes=buildDdsXlsx(accurate)
      const blob=new Blob([new Uint8Array(bytes)],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'})
      const url=URL.createObjectURL(blob)
      const link=document.createElement('a')
      link.href=url;link.download='ДДС-'+accurate.month+'.xlsx'
      document.body.appendChild(link);link.click();link.remove()
      window.setTimeout(()=>URL.revokeObjectURL(url),1000)
    }catch(failure){setError(failure instanceof Error?failure.message:'Не удалось подготовить Excel-отчёт.')}
    finally{setExporting(false)}
  }
  const transactions=accurate?.entries||[]

  return <section className="dds-workspace">
    <div className="dds-page-header">
      <div><p className="dds-eyebrow">УЧЁТ РАСХОДОВ</p><h2>Движение денежных средств</h2></div>
      <button className="secondary compact" type="button" disabled={loading||saving} onClick={()=>void refresh(month)}>Обновить</button>
    </div>
    <div className="dds-wallet">
      <div><span>Доступный остаток</span><strong>{data?ddsMoney(data.currentBalance):'—'}</strong>
        <small>{data&&data.currentBalance<0?'Накопленный минус. Проверьте операции и поступления.':'Общие средства для расходов'}</small></div>
      {canManage&&<div className="dds-section-tools">
        <button type="button" className="secondary dds-add-funds desktop-funds" onClick={()=>setView('funds')}>+ Пополнить баланс</button>
        <button type="button" className="secondary" disabled={!accurate||saving||loading} onClick={()=>{if(accurate){setError('');setNotice('');setAdjustment({expected:accurate.currentBalance,actual:'',reason:''})}}}>Корректировка остатка</button>
      </div>}
    </div>

    {error&&<div className="dds-alert is-error" role="alert">{error}</div>}
    {notice&&<div className="dds-alert is-success" role="status">{notice}</div>}

    <div className="dds-switch" role="tablist" aria-label="Разделы ДДС">
      <button type="button" role="tab" aria-selected={view==='expenses'} className={view==='expenses'?'is-active':''}
        onClick={()=>setView('expenses')}>Расходы</button>
      {canManage&&<button type="button" role="tab" aria-selected={view==='funds'} className={view==='funds'?'is-active':''}
        onClick={()=>setView('funds')}>Поступления</button>}
      <button type="button" role="tab" aria-selected={view==='report'} className={view==='report'?'is-active':''}
        onClick={()=>setView('report')}>Отчёт за месяц</button>
      {canManage&&<button type="button" role="tab" aria-selected={view==='directory'} className={view==='directory'?'is-active':''}
        onClick={()=>setView('directory')}>Справочник</button>}
    </div>

    {view==='expenses'&&<>
      <form className="dds-primary-form" onSubmit={event=>void saveExpense(event)}>
        <div className="dds-section-title"><div><h3>Записать расход</h3><p>Выберите, на что были потрачены деньги.</p></div></div>
        <div className="dds-form-grid">
          <label>Сумма, ₸<input className="dds-money-field" required type="number" min="1" max="1000000000" step="1"
            value={expense.amount} placeholder="0" onChange={e=>setExpense(s=>({...s,amount:e.target.value}))}/></label>
          <label>Дата расхода<input required type="date" max={currentDay()} value={expense.date}
            onChange={e=>setExpense(s=>({...s,date:e.target.value}))}/></label>
          <label>Категория<select required value={expense.category}
            onChange={e=>setExpense(s=>({...s,category:e.target.value,article:''}))}>
            <option value="">Выберите категорию</option>
            {accurate?.directory.filter(group=>group.active).map(group=><option key={group.id} value={group.name}>{group.name}</option>)}
          </select></label>
          <label>Статья<select required disabled={!category} value={expense.article}
            onChange={e=>setExpense(s=>({...s,article:e.target.value}))}>
            <option value="">Выберите статью</option>
            {category?.articles.filter(article=>article.active).map(article=><option key={article.id} value={article.name}>{article.name}</option>)}
          </select></label>
          <label className="dds-wide">Комментарий{needsComment?' *':''}<input maxLength={500}
            value={expense.comment} placeholder="Например, упаковка 20 заказов"
            onChange={e=>setExpense(s=>({...s,comment:e.target.value}))}/></label>
        </div>
        {insufficientFunds&&<p className="dds-alert is-error" role="status">Недостаточно денег в ДДС. Пополните остаток перед расходом.</p>}
        <div className="dds-form-footer">
          <span>После расхода останется: <strong>{data&&expense.amount?ddsMoney(data.currentBalance-Number(expense.amount)):data?ddsMoney(data.currentBalance):'—'}</strong></span>
          <button type="submit" className="primary" disabled={!canSaveExpense||saving||loading}>{saving?'Сохраняю…':'Сохранить расход'}</button>
        </div>
      </form>

      <section className="dds-section">
        <div className="dds-section-title">
          <div><h3>История операций</h3><p>Последние записи по датам. Загружайте более ранние без ограничения одним месяцем.</p></div>
          <div className="dds-section-tools">
            <label className="dds-history-jump">Показать до даты<input type="date" aria-label="История до даты" max={currentDay()} value={historyThroughDate}
              onChange={e=>{setHistoryThroughDate(e.target.value);void loadHistory(true,e.target.value)}}/></label>
            <button className="secondary compact" type="button" onClick={()=>setView('report')}>Весь отчёт</button>
          </div>
        </div>
        {historyBusy&&!historyEntries.length?<p className="dds-muted" role="status">Загружаю операции…</p>:
          <DdsTransactions entries={historyEntries} isAdmin={canManage} saving={saving}
            onEdit={startEdit} onViewEdits={entry=>void openEditAudit(entry)} onReverse={id=>{setReverseId(id);setReverseReason('')}}/>}
        {historyHasMore&&<button type="button" className="secondary compact dds-load-more" disabled={historyBusy||saving}
          onClick={()=>void loadHistory(false,historyThroughDate,historyCursor)}>
          {historyBusy?'Загружаю…':'Загрузить более ранние записи'}
        </button>}
      </section>
    </>}

    {canManage&&view==='funds'&&<div className="dds-funding-page">
      <form className="dds-primary-form dds-funding-form" onSubmit={event=>void saveFunds(event)}>
        <div className="dds-section-title"><div>
          <h3>Пополнить баланс</h3>
          <p>Добавьте сумму, выделенную на расходы. Пополнять можно в любое время.</p>
        </div></div>
        <div className="dds-form-grid">
          <label>Сумма, ₸<input className="dds-money-field" required type="number" min="1" max="1000000000" step="1"
            value={funds.amount} placeholder="0" onChange={e=>setFunds(current=>({...current,amount:e.target.value}))}/></label>
          <label>Дата пополнения<input required type="date" max={currentDay()} value={funds.date}
            onChange={e=>setFunds(current=>({...current,date:e.target.value}))}/></label>
          <label className="dds-wide">Кому и на что выделены деньги
            <input maxLength={500} value={funds.comment}
              placeholder="Например, Асия — упаковка и доставка заказов"
              onChange={e=>setFunds(current=>({...current,comment:e.target.value}))}/>
          </label>
        </div>
        <div className="dds-form-footer">
          <span>После пополнения будет: <strong>{data?ddsMoney(data.currentBalance+Number(funds.amount||0)):'—'}</strong></span>
          <button type="submit" className="primary" disabled={saving||loading||!integerAmount(funds.amount)}>
            {saving?'Сохраняю…':'Добавить деньги'}
          </button>
        </div>
      </form>
      <section className="dds-section">
        <div className="dds-section-title">
          <div><h3>История пополнений</h3><p>Даты, суммы и назначение выделенных средств.</p></div>
          <input type="month" aria-label="Месяц пополнений" max={currentDay().slice(0,7)} value={month}
            onChange={e=>{if(validMonth(e.target.value))setMonth(e.target.value)}}/>
        </div>
        <DdsTransactions entries={transactions.filter(entry=>entry.kind==='funding'||entry.kind==='reversal_funding')}
          isAdmin={canManage} saving={saving} onEdit={startEdit} onViewEdits={entry=>void openEditAudit(entry)} onReverse={id=>{setReverseId(id);setReverseReason('')}}/>
      </section>
    </div>}

    {canManage&&view==='directory'&&
      <DdsDirectoryPanel categories={accurate?.directory||[]} busy={saving||loading}
        onAddCategory={addDirectoryCategory} onAddArticle={addDirectoryArticle}
        onSetCategoryActive={changeDirectoryCategory} onSetArticleActive={changeDirectoryArticle}/>}

    {view==='report'&&<div className="dds-month-report">
      <div className="dds-report-heading">
        <div><p className="dds-eyebrow">МЕСЯЧНЫЙ ОТЧЁТ</p><h3>{ddsMonthLabel(month)}</h3>
          <p>Все пополнения и расходы с разбивкой по статьям.</p></div>
        <div className="dds-report-actions">
          <input type="month" aria-label="Месяц отчёта" value={month} max={currentDay().slice(0,7)}
            onChange={e=>{if(validMonth(e.target.value))setMonth(e.target.value)}}/>
          <button className="primary" type="button" disabled={!accurate||loading||exporting||transactions.length>=2000}
            onClick={()=>void exportXlsx()}>{exporting?'Создаю файл…':'Скачать Excel (.xlsx)'}</button>
        </div>
      </div>
      {loading&&!accurate?<p className="dds-muted" role="status">Загружаю отчёт…</p>:<>
        <div className="dds-kpis">
          {[
            {label:'На начало месяца',value:accurate?.openingBalance},
            {label:'Пополнено',value:accurate?.monthAdded},
            {label:'Израсходовано',value:accurate?.monthSpent},
            ...(accurate?.monthAdjusted?[{label:'Корректировки',value:accurate.monthAdjusted}]:[]),
            {label:'На конец месяца',value:accurate?.closingBalance},
          ].map((item)=><div className={'dds-kpi '+(item.label==='На конец месяца'?'is-closing':'')} key={item.label}>
            <span>{item.label}</span><strong>{typeof item.value==='number'?ddsMoney(item.value):'—'}</strong>
          </div>)}
        </div>

        <section className="dds-section">
          <div className="dds-section-title"><div><h3>На что потратили деньги</h3><p>Раскройте категорию и нажмите «Подробно», чтобы увидеть расходы.</p></div>
            <strong className="dds-report-total">{accurate?ddsMoney(accurate.monthSpent):'—'}</strong></div>
          {!shownCategories.length?<div className="dds-empty"><strong>Расходов пока нет</strong>
            <span>Категории появятся после внесения расходов.</span></div>:
            <div className="dds-category-list">{shownCategories.map((group,index)=><details className="dds-category" key={group.name}>
              <summary><span className="dds-category-index">{String(index+1).padStart(2,'0')}</span>
                <span className="dds-category-main"><strong>{group.name}</strong><span className="dds-bar">
                  <span style={{width:Math.min(100,Math.abs(group.total)/maxCategory*100)+'%'}}/></span></span>
                <strong className="dds-category-money">{ddsMoney(group.total)}</strong>
                <span className="dds-category-arrow" aria-hidden="true">⌄</span></summary>
              <div className="dds-category-articles">
                {group.articles.map(article=><DdsExpenseDetails key={reportRevision+':article:'+article.name}
                  apiFetch={apiFetch} month={month} category={group.name} article={article.name} total={article.amount}/>)}
                <DdsExpenseDetails key={reportRevision+':all'} apiFetch={apiFetch} month={month} category={group.name} total={group.total}/>
              </div>
            </details>)}</div>}
          {accurate&&accurate.monthSpent>0&&accurate.categories.some(g=>g.name==='Прочее'&&g.total>accurate.monthSpent*.05)&&
            <p className="dds-warning">На категорию «Прочее» приходится больше 5% расходов. Рекомендуемый ориентир — до 3–5%.</p>}
        </section>
        <section className="dds-section">
          <div className="dds-section-title"><div><h3>История операций</h3><p>Расходы, пополнения и исправления за {ddsMonthLabel(month)}.</p></div>
            <span className="dds-counter">{transactions.length} записей</span></div>
          <DdsTransactions entries={transactions} isAdmin={canManage} saving={saving}
            onEdit={startEdit} onViewEdits={entry=>void openEditAudit(entry)} onReverse={id=>{setReverseId(id);setReverseReason('')}}/>
          {transactions.length>=2000&&<p className="dds-warning">Отчёт содержит более 2000 записей. Выгрузка отключена, чтобы не выдать неполные данные.</p>}
        </section>
      </>}
    </div>}

    {canManage&&adjustment!==null&&<DdsDialog title="Корректировка остатка" description="Укажите фактическую сумму денег в ДДС." onClose={closeAdjustment}>
      <form className="dds-modal-form" onSubmit={event=>void saveAdjustment(event)}>
        <div className="dds-modal-preview"><span>Текущий остаток</span><strong>{ddsMoney(adjustment.expected)}</strong></div>
        <label>Фактический остаток, ₸<input required type="number" min="0" step="1" value={adjustment.actual}
          onChange={e=>setAdjustment(v=>v?{...v,actual:e.target.value}:v)}/></label>
        <label>Комментарий (необязательно)<input maxLength={500} value={adjustment.reason}
          onChange={e=>setAdjustment(v=>v?{...v,reason:e.target.value}:v)}/></label>
        {adjustment.actual.trim()&&Number.isSafeInteger(Number(adjustment.actual))&&<div className="dds-modal-preview"><span>Изменение остатка</span><strong>{Number(adjustment.actual)-adjustment.expected>0?'+':''}{ddsMoney(Number(adjustment.actual)-adjustment.expected)}</strong></div>}
        {error&&<div className="dds-alert is-error" role="alert">{error}</div>}
        <div className="dds-modal-actions">
          <button type="button" className="secondary" disabled={saving} onClick={()=>setAdjustment(null)}>Назад</button>
          <button type="submit" className="primary" disabled={saving||!adjustment.actual.trim()||!Number.isSafeInteger(Number(adjustment.actual))||Number(adjustment.actual)<0||Number(adjustment.actual)===adjustment.expected||Math.abs(Number(adjustment.actual)-adjustment.expected)>1000000000}>Сохранить</button>
        </div>
      </form>
    </DdsDialog>}
    {canManage&&editAudit!==null&&<DdsDialog title={'История исправлений · запись №'+editAudit.entryId}
      description="Предыдущие значения не удаляются. Каждое исправление сохраняется отдельно."
      onClose={()=>setEditAudit(null)}>
      <div className="dds-edit-audit-list">
        {editAudit.edits.map((row)=><div key={row.editVersion} className="dds-edit-audit-item">
          <strong>Версия {row.editVersion} · {new Date(row.changedAt).toLocaleString('ru-RU')}</strong>
          <span>Причина: {row.reason}</span>
          <span>Сумма: {ddsMoney(row.oldAmount)} → {ddsMoney(row.newAmount)}</span>
          <span>Дата: {ddsDateLabel(row.oldBusinessDate)} → {ddsDateLabel(row.newBusinessDate)}</span>
          {row.oldCategory!==row.newCategory||row.oldArticle!==row.newArticle?<span>
            Статья: {row.oldCategory} / {row.oldArticle} → {row.newCategory} / {row.newArticle}
          </span>:null}
          {row.oldComment!==row.newComment?<span>Комментарий: {row.oldComment||'—'} → {row.newComment||'—'}</span>:null}
        </div>)}
        {editAudit.edits.length===100?<p className="dds-warning">Показаны 100 последних исправлений.</p>:null}
      </div>
    </DdsDialog>}

    {canManage&&editEntry!==null&&<DdsDialog title="Изменить запись ДДС"
      description="Сумма, дата и категория будут исправлены в учёте. Старые значения сохранятся в журнале."
      onClose={closeEdit}>
      <form className="dds-modal-form" onSubmit={event=>void saveEdit(event)}>
        <div className="dds-modal-preview"><span>Запись №{editEntry.id} · {ddsKindLabel[editEntry.kind]}</span>
          <strong>{ddsMoney(editEntry.amount)}</strong></div>
        <label>Дата операции<input type="date" max={currentDay()} required value={editDraft.date}
          onChange={e=>setEditDraft(v=>({...v,date:e.target.value}))}/></label>
        <label>Сумма, ₸<input type="number" min="1" max="1000000000" step="1" required
          value={editDraft.amount} onChange={e=>setEditDraft(v=>({...v,amount:e.target.value}))}/></label>
        {editEntry.kind==='expense'&&<>
          <label>Категория<select required value={editDraft.category}
            onChange={e=>setEditDraft(v=>({...v,category:e.target.value,article:''}))}>
            {accurate?.directory.filter(group=>group.active||group.name===editDraft.category).map(group=>
              <option key={group.id} value={group.name}>{group.name}</option>)}</select></label>
          <label>Статья<select required value={editDraft.article}
            onChange={e=>setEditDraft(v=>({...v,article:e.target.value}))}>
            <option value="">Выберите статью</option>
            {editCategory?.articles.filter(article=>article.active||article.name===editDraft.article).map(article=>
              <option key={article.id} value={article.name}>{article.name}</option>)}</select></label>
        </>}
        <label>Комментарий<input maxLength={500} value={editDraft.comment}
          onChange={e=>setEditDraft(v=>({...v,comment:e.target.value}))}/></label>
        <label>Причина исправления *<input required minLength={3} maxLength={500}
          placeholder="Например: неверно указана сумма" value={editDraft.reason}
          onChange={e=>setEditDraft(v=>({...v,reason:e.target.value}))}/></label>
        <p className="dds-muted">Изменение даты переносит запись в соответствующий месяц отчёта. Исправление суммы пересчитывает баланс.</p>
        {error?<div className="dds-alert is-error" role="alert">{error}</div>:null}
        <div className="dds-modal-actions"><button type="button" className="secondary" onClick={closeEdit}>Назад</button>
          <button type="submit" className="primary" disabled={saving||!integerAmount(editDraft.amount)||editDraft.reason.trim().length<3}>
            {saving?'Сохраняю…':'Сохранить исправление'}</button></div>
      </form>
    </DdsDialog>}

    {canManage&&reverseId!==null&&<DdsDialog title="Отменить запись?" description="Исходная запись останется в истории, остаток пересчитается автоматически." onClose={closeReversal}>
      <div className="dds-modal-form">
        <label>Причина отмены<input autoFocus required minLength={3} maxLength={500} value={reverseReason}
          placeholder="Почему запись ошибочна?" onChange={e=>setReverseReason(e.target.value)}/></label>
        <div className="dds-modal-actions"><button type="button" className="secondary" onClick={closeReversal}>Назад</button>
          <button type="button" className="primary" disabled={saving||reverseReason.trim().length<3}
            onClick={()=>void reverseEntry()}>Подтвердить отмену</button></div>
      </div>
    </DdsDialog>}
  </section>
}
