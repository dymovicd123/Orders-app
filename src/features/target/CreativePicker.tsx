import '../../styles/target-creatives.css'
import {useEffect,useRef,useState} from 'react'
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
type OrderCreativeData={choice:string;revision:number;options:CreativeOption[];readOnly:boolean}
type CorrectionProps={apiFetch:CreativeFetcher;orderId:number;onSaved?:()=>void;onPendingChange?:(pending:boolean)=>void;onBusyChange?:(busy:boolean)=>void;disabled?:boolean;inline?:boolean}
export function OrderCreativeCorrection({apiFetch,orderId,onSaved,onPendingChange,onBusyChange,disabled=false,inline=false}:CorrectionProps){
 const [data,setData]=useState<OrderCreativeData|null>(null),[value,setValue]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[reload,setReload]=useState(0)
 const saving=useRef(false)
 const path='/api/orders/'+orderId+'/creative'
 useEffect(()=>{let alive=true;setData(null);setValue('');setNotice('');setError('');void creativeRequest<OrderCreativeData>(apiFetch,path).then(d=>{if(alive){if(!Array.isArray(d.options)||typeof d.choice!=='string'||!Number.isInteger(d.revision))throw Error('Не удалось загрузить рекламный источник.');setData(d);setValue(d.revision===0?'':d.choice)}}).catch(e=>{if(alive)setError(e.message)});return()=>{alive=false}},[apiFetch,path,reload])
 const original=data?.revision===0?'':data?.choice||''
 const dirty=!!data&&value!==original
 useEffect(()=>{onPendingChange?.(dirty||busy);return()=>onPendingChange?.(false)},[dirty,busy,onPendingChange])
 useEffect(()=>{onBusyChange?.(busy);return()=>onBusyChange?.(false)},[busy,onBusyChange])
 const save=async()=>{
  if(!data||saving.current||data.readOnly||disabled||!value||!dirty)return
  saving.current=true;setBusy(true);setError('');setNotice('')
  try{
   const saved=await creativeRequest<{choice:string;revision:number}>(apiFetch,path,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({choice:value,revision:data.revision})})
   setData(d=>d?{...d,choice:saved.choice,revision:saved.revision}:d);setValue(saved.choice);setNotice('Крео сохранено.');onSaved?.()
  }catch(e){setError(e instanceof Error?e.message:'Не удалось сохранить крео.')}
  finally{saving.current=false;setBusy(false)}
 }
 return <div className={inline?'creative-editor-field':'stack'}>
  <label><span>Крео / рекламный источник</span>
   {data?<CreativeSelect required options={data.options} value={value} onChange={setValue} disabled={busy||disabled||data.readOnly}/>:<select disabled aria-label="Крео / рекламный источник"><option>{error?'Не удалось загрузить':'Загрузка…'}</option></select>}
  </label>
  {data?.revision===0&&!dirty&&<small>Источник ранее не указан.</small>}
  {data&&!data.readOnly&&<div className="actions">
   <button type="button" className="primary compact" disabled={busy||disabled||!value||!dirty} onClick={()=>void save()}>{busy?'Сохраняю…':'Сохранить крео'}</button>
   {dirty?<button type="button" className="secondary compact" disabled={busy||disabled} onClick={()=>{setValue(original);setError('');setNotice('')}}>Отменить выбор</button>:<button type="button" className="secondary compact" disabled={busy||disabled} onClick={()=>setReload(v=>v+1)}>Обновить крео</button>}
  </div>}
  {!data&&error&&<button type="button" className="secondary compact" disabled={disabled} onClick={()=>setReload(v=>v+1)}>Повторить</button>}
  {data?.readOnly&&<small>Архивный заказ доступен только для просмотра.</small>}
  {inline&&dirty&&<small>Сохраните крео или отмените выбор перед сохранением остальных изменений.</small>}
  {error&&<p role="alert" className="error">{error}</p>}{notice&&<p role="status" className="success">{notice}</p>}
 </div>
}
export function OrderCreativeCorrectionModal({apiFetch,orderId,orderRef,onClose,onSaved}:{apiFetch:CreativeFetcher;orderId:number;orderRef:string;onClose:()=>void;onSaved:()=>void}){
 const ref=useRef<HTMLDialogElement>(null)
 const [busy,setBusy]=useState(false)
 useEffect(()=>{const dialog=ref.current;if(!dialog)return;const previous=document.activeElement as HTMLElement|null;if(!dialog.open)dialog.showModal();return()=>{if(dialog.open)dialog.close();if(previous?.isConnected)previous.focus({preventScroll:true})}},[])
 return <dialog ref={ref} className="modal-card" aria-labelledby="creative-correction-title" onCancel={event=>{event.preventDefault();if(!busy)onClose()}} onClick={event=>{if(event.target===event.currentTarget&&!busy)onClose()}} style={{width:'min(520px, calc(100vw - 32px))',maxHeight:'85dvh',overflow:'auto',margin:'auto',padding:20,color:'inherit',background:'var(--card, #fff)'}}>
  <style>{'dialog[aria-labelledby="creative-correction-title"]::backdrop{background:rgba(15,23,42,.55)}'}</style>
  <div className="modal-head"><div><h3 id="creative-correction-title">Изменить крео</h3><span>{orderRef}</span></div><button type="button" className="secondary compact" disabled={busy} onClick={onClose}>Закрыть</button></div>
  <OrderCreativeCorrection apiFetch={apiFetch} orderId={orderId} onBusyChange={setBusy} onSaved={onSaved}/>
 </dialog>
}
