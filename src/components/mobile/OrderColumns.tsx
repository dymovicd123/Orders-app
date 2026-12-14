import {useState} from 'react'

const labels = {
  manager:'Менеджер', client:'Контакт', city:'Город', items:'Товары', delivery:'Доставка',
  payments:'Оплаты', total:'Сумма', received:'Получено', debt:'Долг', margin:'Прибыль', status:'Статус',
}
export type Column = keyof typeof labels
export type ColumnMode = 'main' | 'finance' | 'delivery' | 'all' | 'custom'
const presets = [['main','Основное'],['finance','Финансы'],['delivery','Доставка'],['all','Все']] as const
export function useOrderColumns(channel:string) {
  const key = 'orders.mobile.columns.v1.'+channel
  const options = (Object.keys(labels) as Column[]).filter(c => c !== (channel==='wholesale'?'manager':'margin'))
  const [mode, setMode] = useState<ColumnMode>('main')
  const [columns, setColumns] = useState<Column[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(key)||'null')
      const valid = options.filter(c=>Array.isArray(saved) && saved.includes(c))
      if (valid.length && valid.length<=3) return valid
    } catch { /* Preferences are optional. */ }
    return ['total','status']
  })
  const [editing,setEditing]=useState(false)
  const choose=(next:ColumnMode)=>{setMode(next);setEditing(false)}
  const picker=<div className="mobile-order-mode" role="group" aria-label="Столбцы заказов">
    {presets.map(([id,label])=><button key={id} type="button" className="secondary compact" aria-pressed={mode===id} onClick={()=>choose(id)}>{label}</button>)}
    <button type="button" className="secondary compact" aria-label="Настроить столбцы" aria-expanded={editing} aria-pressed={mode==='custom'} onClick={()=>setEditing(!editing)}>
      <svg aria-hidden="true" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" viewBox="0 0 20 20"><rect x="2" y="3" width="16" height="14" rx="2"/><path d="M8 3v14M13 3v14"/></svg>
    </button>
    {editing && <fieldset className="mobile-columns"><legend>Столбцы рядом с заказом · {columns.length} из 3</legend>
      {options.map(col => <label key={col}><input type="checkbox" checked={columns.includes(col)}
        disabled={columns.includes(col)?columns.length===1:columns.length>=3}
        onChange={()=>{
          const next=options.filter(c => c===col?!columns.includes(c):columns.includes(c))
          setColumns(next)
          setMode('custom')
          try { localStorage.setItem(key,JSON.stringify(next)) } catch { /* in memory */ }
        }}/>{labels[col]}</label>)}
      <button type="button" className="primary" onClick={()=>choose('custom')}>Показать выбранные</button>
    </fieldset>}
  </div>
  return {mode,columns,picker}
}
