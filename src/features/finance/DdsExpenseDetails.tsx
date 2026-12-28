import {useCallback,useEffect,useId,useRef,useState} from 'react'
import {ddsDateLabel,ddsMoney,type DdsExpenseDetailPage,type DdsExpenseDetailCursor} from './ddsTypes'

type Props={
  apiFetch:(url:string,init?:RequestInit)=>Promise<Response>
  month:string
  category:string
  article?:string
  total:number
}

export function DdsExpenseDetails({apiFetch,month,category,article,total}:Props) {
  const [open,setOpen]=useState(false)
  const [page,setPage]=useState<DdsExpenseDetailPage|null>(null)
  const [loading,setLoading]=useState(false)
  const [error,setError]=useState('')
  const token=useRef(0)
  const inFlight=useRef(false)
  const id=useId()

  const load=useCallback(async(cursor:DdsExpenseDetailCursor|null=null,previous:DdsExpenseDetailPage|null=null)=>{
    if(inFlight.current)return
    const request=++token.current
    inFlight.current=true
    setLoading(true)
    setError('')
    try {
      const params=new URLSearchParams({month,category})
      if(article!==undefined)params.set('article',article)
      if(cursor){params.set('beforeDate',cursor.beforeDate);params.set('beforeId',String(cursor.beforeId))}
      const response=await apiFetch('/api/dds/expense-details?'+params.toString())
      const result=await response.json() as DdsExpenseDetailPage&{message?:string}
      if(!response.ok||!result.ok)throw Error(result.message||'Не удалось загрузить подробности.')
      if(result.month!==month||result.category!==category||result.article!==(article??null)||!Array.isArray(result.entries))throw Error('Получен неверный отчёт. Обновите подробности.')
      if(token.current!==request)return
      if(previous){
        const oldIds=new Set(previous.entries.map(row=>row.id))
        if(previous.total!==result.total||previous.count!==result.count||result.entries.some(row=>oldIds.has(row.id)))
          throw Error('Расходы изменились. Загрузите подробности заново.')
        setPage({...result,entries:[...previous.entries,...result.entries]})
      }else setPage(result)
    }catch(reason){
      if(token.current===request)setError(reason instanceof Error?reason.message:'Не удалось загрузить подробности.')
    }finally {
      if(token.current===request){inFlight.current=false;setLoading(false)}
    }
  },[apiFetch,month,category,article])

  useEffect(()=>{
    if(!open)return
    setPage(null)
    void load()
    return ()=>{token.current++;inFlight.current=false}
  },[open,load])

  const isCategory=article===undefined
  return <div className={'dds-expense-detail'+(isCategory?' is-category-detail':'')}>
    <button type="button" className="dds-expense-detail-toggle" aria-expanded={open} aria-controls={id}
      onClick={()=>setOpen(v=>!v)}>
      <span className="dds-expense-detail-name">{isCategory?'Все расходы категории':article||'Без статьи'}</span>
      {!isCategory&&<strong className="dds-expense-detail-amount">{ddsMoney(total)}</strong>}
      <span className="dds-expense-detail-action">{open?'Свернуть':'Подробно'} <span aria-hidden="true" className="dds-expense-detail-arrow">⌄</span></span>
    </button>
    {open&&<div className="dds-expense-detail-body" id={id}>
      {loading&&!page&&<p className="dds-muted" role="status">Загружаю расходы…</p>}
      {error&&<div className="dds-expense-detail-error" role="alert"><span>{error}</span><button className="secondary compact" type="button" disabled={loading} onClick={()=>{setPage(null);void load()}}>Повторить</button></div>}
      {page&&<>
        {page.total!==total&&<p className="dds-warning">Суммы изменились после загрузки отчёта. Обновите общий отчёт.</p>}
        {page.entries.length===0?<p className="dds-muted">Нет операций за этот месяц.</p>:<>
          <div className="dds-expense-detail-head" aria-hidden="true"><span>Дата</span><span>Комментарий / кому</span><span>Сумма</span></div>
          <ul className="dds-expense-detail-list" aria-label={isCategory?'Расходы категории':'Расходы по статье '+article}>
            {page.entries.map(row=><li key={row.id} className="dds-expense-detail-row">
              <time dateTime={row.businessDate}>{ddsDateLabel(row.businessDate)}</time>
              <div className="dds-expense-detail-comment">
                {isCategory&&<strong className="dds-expense-detail-article">{row.article||'Без статьи'}</strong>}
                <span>{(row.kind==='reversal_expense'?row.originalComment:row.comment)||'Без комментария'}</span>
                {row.kind==='reversal_expense'&&<small className="dds-expense-detail-reversal">Отмена расхода{row.comment?' · '+row.comment:''}</small>}
                {row.kind==='expense'&&row.reversedOn&&<small className="dds-expense-detail-reversal">Отменён {ddsDateLabel(row.reversedOn)}</small>}
              </div>
              <strong className={'dds-expense-detail-value'+(row.amount<0?' is-reversal':'')}>{ddsMoney(row.amount)}</strong>
            </li>)}
          </ul>
        </>}
        <div className="dds-expense-detail-footer"><span>{page.entries.length<page.count?'Показано '+page.entries.length+' из '+page.count:page.count+' операций'}</span><strong>Итого: {ddsMoney(page.total)}</strong></div>
        {page.hasMore&&page.nextCursor&&<button type="button" className="secondary compact dds-expense-detail-more" disabled={loading||Boolean(error)} onClick={()=>void load(page.nextCursor,page)}>{loading?'Загружаю…':'Показать ещё'}</button>}
      </>}
    </div>}
  </div>
}
