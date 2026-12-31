import {useEffect,useState} from 'react'
type Match={id:number;name?:string;phone?:string;city?:string}
type Props={request:(url:string)=>Promise<Response>;apply:(client:Match)=>void}
export function ClientLookup({request,apply}:Props) {
  const [query,setQuery]=useState(''), [items,setItems]=useState<Match[]>([]), [info,setInfo]=useState('')
  useEffect(()=>{
    let canceled=false
    const q=query.trim()
    setItems([])
    setInfo(q.length<3?'Введите хотя бы три символа':'Ищу…')
    if(q.length<3)return
    const timer=setTimeout(async()=>{
      try{
        const res=await request('/api/clients?mode=all&limit=6&offset=0&q='+encodeURIComponent(q))
        if(!res.ok)throw new Error()
        const data=await res.json() as {clients:Match[]}
        if(!canceled){setItems(data.clients);setInfo(data.clients.length?'':'Совпадений нет. Заполните имя и телефон ниже.')}
      }catch{if(!canceled)setInfo('Поиск недоступен. Введите данные вручную.')}
    },330)
    return ()=>{canceled=true;clearTimeout(timer)}
  },[query])
  return <details className="phone-list-summary"><summary>Найти клиента</summary>
    <input type="search" placeholder="Имя или телефон" aria-label="Имя или телефон" value={query} onChange={e=>setQuery(e.target.value)}/>
    <small role="status">{info}</small>
    {items.map(item=><button key={item.id} className="secondary" type="button" onClick={e=>{
      apply(item);setQuery('');e.currentTarget.closest('details')?.removeAttribute('open')
    }}>{item.name||'Без имени'} · {item.phone||'Нет телефона'}</button>)}
  </details>
}
