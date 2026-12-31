import {useId,useLayoutEffect,useRef,useState,type ComponentPropsWithoutRef} from 'react'
import {usePhone} from './MobileWorkspace'

// Keep the original table and each editable cell mounted. Tables with matching
// headers (for example, days in a month) share the user's choice of metrics.
type Pair=[number,number]
const key='orders:comparison'
export function CompareTable(props:ComponentPropsWithoutRef<'table'>){
  const phone=usePhone()
  const ref=useRef<HTMLTableElement>(null)
  const [pair,choose]=useState<Pair>([0,0])
  const [titles,setTitles]=useState<string[]>([])
  const [empty,setEmpty]=useState(false)
  const [all,setAll]=useState(false)
  const id='compare'+useId().replace(/[^a-zA-Z0-9]/g,'')
  const stamp=titles.join('|')
  useLayoutEffect(()=>{
    const table=ref.current
    if(!phone||!table)return
    const row=table.tHead?.rows[0]
    const headers=row&&table.tHead?.rows.length===1?Array.from(row.cells):[]
    const labels=headers.map(c=>c.textContent?.trim()||'')
    const body=table.tBodies[0]
    const noData=!!body&&(!body.rows.length||body.rows.length===1&&body.rows[0].cells[0]?.colSpan===labels.length)
    setEmpty(noData)
    if(labels.join('|')===stamp)return
    setTitles(labels)
    const cols=labels.slice(1).map((label,i)=>({col:i+2,rank:/^продажи$|сумма|оплачено|остаток|бюджет|прибыль|выручка/i.test(label)?0:/поступило|долг|количество|обращени|итого/i.test(label)?1:2}))
    if(labels.includes('Принято')&&labels.includes('Менеджер')) {
      for(const col of cols)col.rank=labels[col.col-1]==='Менеджер'?-2:labels[col.col-1]==='Принято'?-1:col.rank
    }
    cols.sort((a,b)=>a.rank-b.rank)
    choose([cols[0]?.col||2,cols[1]?.col||3]);setAll(false)
  },[phone,props.children,stamp])
  useLayoutEffect(()=>{
    if(!phone||!stamp)return
    const sync=(e:Event)=>{
      const d=(e as CustomEvent).detail
      if(d.stamp===stamp){choose(d.pair);setAll(d.all)}
    }
    window.addEventListener(key,sync)
    return ()=>window.removeEventListener(key,sync)
  },[phone,stamp])
  const select=(next:Pair,full:boolean)=>window.dispatchEvent(new CustomEvent(key,{detail:{stamp,pair:next,all:full}}))
  const ordered:Pair=pair[0]<=pair[1]?pair:[pair[1],pair[0]]
  const active=phone&&titles.length>=4
  const compact=active&&!all
  const dates=compact?titles.flatMap((label,i)=>/^дата(?:\s|$)|^день$/iu.test(label)?['#'+id+' tbody tr>td:nth-child('+(i+1)+'):not([colspan])']:[]).join(','):''
  const hide=compact?titles.map((_,i)=>i+1).filter(c=>c!==1&&!pair.includes(c)).map(c=>'#'+id+' tr>:nth-child('+c+'):not([colspan])').join(','):''
  return <>
    {active&&!empty&&<div className="compare-choices">
      {!all&&ordered.map((c,i)=><select aria-label={'Показатель '+(i+1)} key={i} value={c} onChange={e=>{
        const n=Number(e.target.value),next:Pair=[...ordered]
        if(next[1-i]===n)next[1-i]=c
        next[i]=n;select(next,false)
      }}>{titles.slice(1).map((label,j)=><option key={j} value={j+2}>{label||'Поле '+(j+2)}</option>)}</select>)}
      <button type="button" className="secondary" aria-pressed={all} onClick={()=>select(pair,!all)}>{all?'К сравнению':'Все'}</button>
    </div>}
    {dates&&<style>{dates+'{padding-inline:1px;font-size:12px;letter-spacing:-.35px;word-break:normal}'}</style>}
    {hide&&<style>{hide+'{display:none}'}</style>}
    <table {...props} ref={ref} id={props.id||id} data-compare={compact?empty?'empty':'metrics':undefined}/>
  </>
}
