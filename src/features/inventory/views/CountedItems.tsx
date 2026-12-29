import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import './countedItems.css'

export type CountLine = {
  id: string
  name: string
  details: string
  quantity: number
  warning?: string
  locked?: boolean
}

type Props = {
  rows: CountLine[]
  recentId?: string
  undo?: ReactNode
  disabled: boolean
  absolute: boolean
  onChange: (id:string, next:string) => void
  expanded?: boolean
  extra?: number
}

// A projection of the operation draft or of the current revision facts.
// Never keep a second total or replay scan events when a quantity is changed.
export function CountedItems({rows, recentId, undo, disabled, absolute, onChange, expanded, extra}: Props) {
  const [showAll,setShowAll] = useState(false)
  const [query,setQuery] = useState('')
  const open = expanded || showAll
  const list = useRef<HTMLUListElement>(null)
  // A quantity edit can replace a draft entry at the end of the array.
  // Preserve the display order so a second tap still hits the same size.
  const order = useRef<string[]>([])
  const byId = new Map(rows.map(row=>[row.id,row]))
  const ordered: CountLine[] = []
  const last = recentId ? byId.get(recentId) : undefined
  if (last) {
    ordered.push(last)
    byId.delete(last.id)
  }
  for (const id of order.current) {
    const row = byId.get(id)
    if (row) ordered.push(row)
    byId.delete(id)
  }
  ordered.push(...byId.values())
  useLayoutEffect(()=>{order.current=ordered.map(row=>row.id)})
  useLayoutEffect(()=>{
    if (!recentId) return
    setQuery('')
    if (list.current) list.current.scrollTop=0
  },[recentId,last?.quantity])
  function adjust(id:string, value:string) {
    // Keep the same list in view when the +1 confirmation is dismissed.
    setShowAll(true)
    onChange(id,value)
  }
  const words = open ? query.toLowerCase().trim().split(/\s+/).filter(Boolean) : []
  const filtered = words.length ? ordered.filter(row=>{
    const text = (row.name+' '+row.details).toLowerCase()
    return words.every(word=>text.includes(word))
  }) : ordered
  const visible = open ? filtered : last ? ordered.slice(0,3) : []
  if (!rows.length && !extra) return null
  return <section className="count-batch" aria-label="Учтённые позиции">
    {!expanded && <div className="count-batch-head">
      <strong>В списке · {rows.length + (extra || 0)} поз.</strong>
      {(open || visible.length < rows.length) && <button type="button" className="count-link"
        aria-expanded={showAll} onClick={()=>{setShowAll(!showAll);setQuery('')}}>
        {open?'Свернуть':last?'Все позиции':'Показать позиции'}
      </button>}
    </div>}
    {open && (rows.length>5 || query) && <input type="search" autoComplete="off" aria-label="Поиск в подсчёте"
      placeholder="Название, цвет или размер" value={query} onChange={e=>setQuery(e.target.value)}/>}
    {visible.length>0 && <ul className="count-batch-list" ref={list}>
      {visible.map(row=>{
        const label = row.name+' · '+row.details
        const blocked = disabled || row.locked
        return <li key={row.id} className={last===row ? 'count-row wh-result' : 'count-row'}>
          <div className="count-info">
            <strong>{row.name}</strong>
            <span>{row.details}</span>
            {row.warning && <small className="count-warning">{row.warning}</small>}
          </div>
          <div className="count-adjust">
            <button type="button" aria-label={'Минус один · '+label} disabled={blocked || row.quantity<=0}
              onClick={()=>adjust(row.id,row.quantity===1&&!absolute?'':String(row.quantity-1))}>−</button>
            <b aria-label={row.quantity+' шт.'}>{row.quantity}</b>
            <button type="button" aria-label={'Плюс один · '+label} disabled={blocked || row.quantity>=999999}
              onClick={()=>adjust(row.id,String(row.quantity+1))}>+</button>
          </div>
          {last===row && <div className="count-confirm">
            <span role="status"><span className="count-sr">{label} · </span>✓ Учтено +1 · теперь {row.quantity} шт.</span>
            {undo}
          </div>}
          {absolute && row.quantity===0 && <div className="count-zero">
            <span>Факт — 0 шт.</span>
            <button type="button" disabled={blocked} className="count-link" onClick={()=>adjust(row.id,'')}>Снять отметку</button>
          </div>}
        </li>
      })}
    </ul>}
    {open && !filtered.length && !!words.length && <small>В списке нет совпадений</small>}
    {!!extra && <small>Новые варианты прихода · {extra} поз. Изменить их можно в форме добавления.</small>}
  </section>
}
