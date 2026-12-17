import {useState} from 'react'

// Desktop columns are opt-out. Never apply a compact phone preset to the larger table.
const labels = {manager:'Менеджер',client:'Клиент',city:'Город',items:'Товары',delivery:'Доставка / комментарий',
  payments:'Оплаты',total:'Сумма',received:'Получено',debt:'Долг',margin:'Себестоимость / прибыль',status:'Статус'}
type Name = keyof typeof labels
export function useDesktopColumns(actor?:number, wholesale?:boolean, noCost?:boolean) {
  const key = 'orders.design.columns.' + actor + (wholesale?'.wholesale':'.retail')
  const options = (Object.keys(labels) as Name[]).filter(id=>id==='manager'?!wholesale:id==='margin'?wholesale&&!noCost:true)
  const [state, setState] = useState<{key:string, columns:Name[]}>()
  function read() {
    try {
      const data = JSON.parse(localStorage.getItem(key)||'[]')
      return options.filter(id=>Array.isArray(data)&&data.includes(id))
    } catch { return [] }
  }
  const off = state?.key===key ? state.columns : read()
  function apply(columns: Name[]) {
    setState({key,columns})
    try { if (actor) localStorage.setItem(key,JSON.stringify(columns)) } catch { /* tab only */ }
  }
  return { hidden:off.join(' '), picker:<details className="b-fields">
    <summary>Столбцы · {options.length-off.length+2} из {options.length+2}</summary>
    <div>
      {options.map(id=><label key={id}><input type="checkbox" checked={!off.includes(id)}
        onChange={e=>apply(e.currentTarget.checked?off.filter(x=>x!==id):[...off,id])}/>{labels[id]}</label>)}
      <button className="secondary" type="button" onClick={()=>apply([])}>Показать все</button>
    </div>
  </details> }
}
