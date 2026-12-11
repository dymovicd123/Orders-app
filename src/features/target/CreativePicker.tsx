import {useEffect,useState} from 'react'
import type {CreativeOption,CreativeChannel} from '../../../shared/creativeMetrics'
export type CreativeFetcher=(input:RequestInfo|URL,init?:RequestInit)=>Promise<Response>
export async function creativeRequest<T>(apiFetch:CreativeFetcher,path:string,init:RequestInit={}):Promise<T>{
 const res=await apiFetch(path,{cache:'no-store',...init}),data=await res.json()
 if(!res.ok||!data.ok)throw Error(data.message||'Не удалось загрузить крео.')
 return data as T
}
export function CreativeSelect({options,value,onChange,disabled=false,required=false}:{options:CreativeOption[];value:string;onChange:(v:string)=>void;disabled?:boolean;required?:boolean}){
 return <select aria-label="Рекламный источник" required={required} value={value} disabled={disabled} onChange={e=>onChange(e.target.value)}>
 {required&&<option value="" disabled>Выберите крео или источник</option>}
 <option value="unknown">Неизвестно</option><option value="organic">Без таргета</option>
 {value.startsWith('creative:')&&!options.some(c=>'creative:'+c.id===value)&&<option value={value} disabled>Крео недоступно — выберите источник заново</option>}
 {options.map(c=><option key={c.id} value={'creative:'+c.id} disabled={Boolean(c.archived)&&value!=='creative:'+c.id}>{c.name}{c.archived?' (архив)':''}</option>)}
 </select>
}
export function CreativePicker({apiFetch,channel,value,onChange,disabled}:{apiFetch:CreativeFetcher;channel:CreativeChannel;value:string;onChange:(v:string)=>void;disabled?:boolean}){
 const [options,setOptions]=useState<CreativeOption[]>([]),[error,setError]=useState(''),[reload,setReload]=useState(0)
 useEffect(()=>{let alive=true;setError('');setOptions([]);void creativeRequest<{options:CreativeOption[]}>(apiFetch,'/api/creative-options?channel='+channel).then(d=>{if(alive)setOptions(d.options)}).catch(e=>{if(alive)setError(e.message)})
 return()=>{alive=false}},[apiFetch,channel,reload])
 useEffect(()=>{const refresh=()=>setReload(v=>v+1);window.addEventListener('focus',refresh);return()=>window.removeEventListener('focus',refresh)},[])
 return <label><span>Крео / рекламный источник <b className="required-mark">*</b></span><CreativeSelect required options={options} value={value} onChange={onChange} disabled={disabled}/><span><button type="button" className="secondary compact" disabled={disabled} onClick={()=>setReload(v=>v+1)}>Обновить крео</button></span>{error&&<small role="alert">{error}</small>}</label>
}
export function OrderCreativeCorrection({apiFetch,orderId,onSaved}:{apiFetch:CreativeFetcher;orderId:number;onSaved?:()=>void}){
 const [data,setData]=useState<{choice:string;revision:number;options:CreativeOption[];readOnly:boolean}|null>(null),[value,setValue]=useState('unknown'),[error,setError]=useState(''),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[reload,setReload]=useState(0)
 const path='/api/orders/'+orderId+'/creative'
 useEffect(()=>{let alive=true;setData(null);setNotice('');setError('');void creativeRequest<{choice:string;revision:number;options:CreativeOption[];readOnly:boolean}>(apiFetch,path).then(d=>{if(alive){if(!Array.isArray(d.options)||typeof d.choice!=='string'||!Number.isInteger(d.revision))throw Error('Не удалось загрузить рекламный источник.');setData(d);setValue(d.choice)}}).catch(e=>{if(alive)setError(e.message)});return()=>{alive=false}},[apiFetch,path,reload])
 const save=async()=>{if(!data||busy||data.readOnly)return;setBusy(true);setError('');setNotice('');try{const saved=await creativeRequest<{choice:string;revision:number}>(apiFetch,path,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({choice:value,revision:data.revision})});setData(d=>d?{...d,choice:saved.choice,revision:saved.revision}:d);setNotice('Источник сохранён.');onSaved?.()}catch(e){setError(e instanceof Error?e.message:'Ошибка сохранения.')}finally{setBusy(false)}}
 return <section className="mini-panel"><h3>Рекламный источник</h3>{data?<><CreativeSelect options={data.options} value={value} onChange={setValue} disabled={busy||data.readOnly}/>{!data.readOnly&&<div className="actions"><button type="button" className="primary compact" disabled={busy||(value===data.choice&&data.revision>0)} onClick={()=>void save()}>Сохранить источник</button><button type="button" className="secondary compact" disabled={busy} onClick={()=>setReload(v=>v+1)}>Обновить</button></div>}</>:!error?<p>Загрузка источника…</p>:<button type="button" className="secondary" onClick={()=>setReload(v=>v+1)}>Повторить</button>}{error&&<p role="alert" className="error">{error}</p>}{notice&&<p role="status" className="success">{notice}</p>}</section>
}
