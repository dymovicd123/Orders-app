import {useState} from 'react'

const labels = {
  manager:'Менеджер', client:'Контакт', city:'Город', items:'Товары', delivery:'Доставка',
  payments:'Оплаты', total:'Сумма', received:'Получено', debt:'Долг', margin:'Прибыль', status:'Статус',
}
export type Column = keyof typeof labels
export type ColumnMode = 'main' | 'finance' | 'delivery' | 'all' | 'custom'
const presets = [['main','Основное'],['finance','Финансы'],['delivery','Доставка'],['all','Все']] as const
export function useOrderColumns(channel:string,uid?:number,hideMargin=false) {
  const key = 'orders.mobile.columns.v2.'+(uid||0)+'.'+channel
  const options = (Object.keys(labels) as Column[]).filter(c => (!hideMargin||c!=='margin')&&c !== (channel==='wholesale'?'manager':'margin'))
  const [mode, setMode] = useState<ColumnMode>(()=>{
    if(uid)try {const x=localStorage.getItem(key+'.mode');if(x&&['main','finance','delivery','custom','all'].includes(x))return x as ColumnMode}catch{}
    return 'main'
  })
  const [columns, setColumns] = useState<Column[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(key)||'null')
      const valid = options.filter(c=>Array.isArray(saved) && saved.includes(c))
      if (valid.length && valid.length<=3) return valid
    } catch { /* Preferences are optional. */ }
    return ['total','status']
  })
  const [editing,setEditing]=useState(false)
  const [swap,setSwap]=useState<Column|null>(null)
  const choose=(next:ColumnMode)=>{
    setMode(next);setEditing(false);setSwap(null)
    if(uid)try{localStorage.setItem(key+'.mode',next)}catch{}
  }
  function apply(next:Column[]){
    setColumns(next);setMode('custom');setSwap(null)
    try{localStorage.setItem(key,JSON.stringify(next));if(uid)localStorage.setItem(key+'.mode','custom')}catch{}
  }
  const picker=<div className="mobile-order-mode" role="group" aria-label="Столбцы заказов">
    {presets.map(([id,label])=><button key={id} type="button" className="secondary compact" aria-label={label} aria-pressed={mode===id} onClick={()=>choose(id)}>{id==='main'||id==='finance'?<><span className="mode-title">{label}</span><span className="mode-short">{id==='main'?'Обзор':'Деньги'}</span></>:label}</button>)}
    <button type="button" className="secondary compact" aria-label="Настроить столбцы" aria-expanded={editing} aria-pressed={mode==='custom'} onClick={()=>setEditing(!editing)}>
      <span>Поля</span><svg aria-hidden="true" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" viewBox="0 0 20 20"><rect x="2" y="3" width="16" height="14" rx="2"/><path d="M8 3v14M13 3v14"/></svg>
    </button>
    {editing && <fieldset className="mobile-columns"><legend>Столбцы рядом с заказом · {columns.length} из 3</legend>
      {options.map(col => <label key={col}><input type="checkbox" checked={columns.includes(col)}
        disabled={columns.includes(col)&&columns.length===1}
        onChange={()=>{
          if(columns.length===3&&!columns.includes(col)){setSwap(col);return}
          apply(options.filter(c=>c===col?!columns.includes(c):columns.includes(c)))
        }}/>{labels[col]}</label>)}
      {swap&&<div className="column-swap" role="group" aria-label="Заменить поле"><strong>Что заменить на «{labels[swap]}»?</strong>{columns.map(col=><button className="secondary" key={col} type="button" onClick={()=>apply(columns.map(c=>c===col?swap:c))}>{labels[col]}</button>)}<button type="button" className="secondary" onClick={()=>setSwap(null)}>Отмена</button></div>}
      <button type="button" className="primary" disabled={!!swap} onClick={()=>choose('custom')}>Показать выбранные</button>
    </fieldset>}
  </div>
  return {mode,columns,picker}
}
