import {useEffect,useMemo,useState} from 'react'
import {activePromotion,emptyPromotionFilters,promotionKeys,promotionLabels,promotionDescription,promotionDate,type Promotion,type PromotionFilters,type PromotionVariant} from '../../../shared/promotions'
type Fetcher=(input:RequestInfo|URL,init?:RequestInit)=>Promise<Response>
type Product={id:number;name:string}
type Draft={id:number;productId:number;filters:PromotionFilters;price:string;endsOn:string;revision:number}
const fresh=():Draft=>({id:0,productId:0,filters:emptyPromotionFilters(),price:'',endsOn:'',revision:0})
const money=(n:number)=>n.toLocaleString('ru-RU')+' ₸'
export function PromotionsSection({apiFetch,canManage,askActionConfirmation}:{apiFetch:Fetcher;canManage:boolean;askActionConfirmation:(message:string)=>Promise<boolean>}){
 const [records,setRecords]=useState<Promotion[]>([])
 const [products,setProducts]=useState<Product[]>([])
 const [variants,setVariants]=useState<PromotionVariant[]>([])
 const [draft,setDraft]=useState<Draft|null>(null)
 const [archive,setArchive]=useState(false)
 const [query,setQuery]=useState('')
 const [busy,setBusy]=useState(false)
 const [loading,setLoading]=useState(true)
 const [catalogBusy,setCatalogBusy]=useState(false)
 const [error,setError]=useState('')
 const [catalogError,setCatalogError]=useState('')
 const [notice,setNotice]=useState('')
 async function request(path:string,init?:RequestInit){
  const r=await apiFetch('/api/promotions'+path,{cache:'no-store',...init})
  const d=await r.json()
  if(!r.ok||!d.ok)throw Error(d.message||'Не удалось загрузить акции.')
  return d
 }
 async function load(){
  setLoading(true);setError('')
  try{const d=await request(canManage?'?history=1':'');setRecords(d.records)}
  catch(e){setError(e instanceof Error?e.message:String(e))}
  finally{setLoading(false)}
 }
 useEffect(()=>{void load()},[canManage])
 useEffect(()=>{
  if(!canManage)return
  let alive=true
  request('/catalog').then(d=>{if(alive)setProducts(d.products)}).catch(e=>{if(alive)setCatalogError(e.message)})
  return ()=>{alive=false}
 },[canManage])
 const pid=draft?.productId||0
 useEffect(()=>{
  setVariants([]);setCatalogBusy(!!pid)
  if(!pid)return
  setCatalogError('')
  let alive=true
  request('/catalog?productId='+pid).then(d=>{if(alive)setVariants(d.variants)}).catch(e=>{if(alive)setCatalogError(e.message)}).finally(()=>{if(alive)setCatalogBusy(false)})
  return ()=>{alive=false}
 },[pid])
 const visible=records.filter(p=>(archive?!activePromotion(p):activePromotion(p))&&p.productName.toLocaleLowerCase('ru-RU').includes(query.trim().toLocaleLowerCase('ru-RU')))
 const matching=useMemo(()=>variants.filter(v=>promotionKeys.every(k=>!draft?.filters[k]||v[k]===draft.filters[k])),[variants,draft?.filters])
 const edit=(p:Promotion)=>{setError('');setNotice('');setDraft({id:p.id,productId:p.productId,filters:{...p.filters},price:String(p.price),endsOn:p.endsOn>=promotionDate()?p.endsOn:'',revision:p.revision})}
 async function save(){
  if(!draft||busy)return
  const price=Number(draft.price)
  if(!draft.productId||!draft.price.trim()||!Number.isSafeInteger(price)||price<=0){setError('Выберите товар и укажите цену.');return}
  setBusy(true);setError('');setNotice('')
  try{await request(draft.id?'/'+draft.id:'',{method:draft.id?'PATCH':'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...draft,price})});setDraft(null);setArchive(false);await load();setNotice('Акция сохранена.')}
  catch(e){setError(e instanceof Error?e.message:String(e))}
  finally{setBusy(false)}
 }
 async function deactivate(p:Promotion){
  if(busy)return
  if(!await askActionConfirmation('Архивировать акцию? Цены сохранённых заказов не изменятся.'))return
  setBusy(true);setError('');setNotice('')
  try{await request('/'+p.id,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({revision:p.revision,archiveOnly:true})});await load();setNotice('Акция архивирована.')}
  catch(e){setError(e instanceof Error?e.message:String(e))}
  finally{setBusy(false)}
 }
 return <article className="card wide sector-orders" aria-label="Акции">
  <div className="mini-panel-head"><div><h2>Акции</h2><p className="mini-panel-note">Акционные цены для новых розничных заказов.</p></div>
   {canManage&&<button className="primary" type="button" disabled={busy||!!draft||!products.length} onClick={()=>{setDraft(fresh());setError('');setNotice('')}}>Добавить акцию</button>}</div>
  {error&&<p className="error" role="alert">{error}</p>}{notice&&<p className="success" role="status">{notice}</p>}
  {canManage&&draft&&<form className="mini-panel" onSubmit={e=>{e.preventDefault();void save()}}>
   <div className="mini-panel-head"><h3>{draft.id?'Редактирование / восстановление':'Новая акция'}</h3></div>
   <div className="form-grid compact-form">
    <label className="wide-field"><span>Товар</span><select required value={draft.productId||''} onChange={e=>setDraft(d=>d?{...d,productId:Number(e.target.value),filters:emptyPromotionFilters()}:d)}><option value="">Выберите модель</option>{products.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
    {draft.productId>0&&promotionKeys.map(k=>{
     const choices=[...new Set(variants.filter(v=>promotionKeys.every(other=>other===k||!draft.filters[other]||v[other]===draft.filters[other])).map(v=>v[k]).filter(Boolean))]
     if(draft.filters[k]&&!choices.includes(draft.filters[k]))choices.push(draft.filters[k])
     return <label key={k}><span>{promotionLabels[k]}</span><select value={draft.filters[k]} disabled={catalogBusy} onChange={e=>setDraft(d=>d?{...d,filters:{...d.filters,[k]:e.target.value}}:d)}><option value="">Любой</option>{choices.map(v=><option key={v} value={v}>{k==='category'?(v==='CHILD'?'Детский':'Взрослый'):v}</option>)}</select></label>
    })}
    <label><span>Цена за штуку, ₸</span><input type="number" min="1" step="1" required value={draft.price} onChange={e=>setDraft(d=>d?{...d,price:e.target.value}:d)}/></label>
    <label><span>Действует до (необязательно)</span><input type="date" min={promotionDate()} value={draft.endsOn} onChange={e=>setDraft(d=>d?{...d,endsOn:e.target.value}:d)}/></label>
   </div>
   <p className="mini-panel-note">{promotionDescription(draft.filters)}{pid&&!catalogBusy?' · '+matching.length+' вариантов каталога':''}</p>
   {catalogError&&<p role="alert" className="error">{catalogError}</p>}
   <div className="actions"><button className="primary" disabled={busy||catalogBusy||!!catalogError||!draft.productId||promotionKeys.some(k=>!!draft.filters[k])&&!matching.length}>Сохранить</button><button type="button" className="secondary" disabled={busy} onClick={()=>setDraft(null)}>Отмена</button></div>
  </form>}
  <div className="actions">
   <input type="search" aria-label="Поиск акции" placeholder="Найти товар" value={query} onChange={e=>setQuery(e.target.value)}/>
   {canManage&&<><button type="button" className={'secondary'+(!archive?' is-active':'')} aria-pressed={!archive} onClick={()=>setArchive(false)}>Активные</button><button type="button" className={'secondary'+(archive?' is-active':'')} aria-pressed={archive} onClick={()=>setArchive(true)}>Архив / завершённые</button></>}
   <button type="button" className="secondary" disabled={loading||busy} onClick={()=>void load()}>Обновить</button>
  </div>
  {catalogError&&!draft&&<p role="alert" className="error">{catalogError}</p>}
  {loading?<p role="status">Загрузка акций…</p>:!visible.length?<p className="empty-state">Нет акций.</p>:<div className="table-shell"><table className="data-table"><thead><tr><th>Товар</th><th>Исполнения</th><th>Цена за шт.</th><th>Действует до</th>{canManage&&<th>Действия</th>}</tr></thead><tbody>
   {visible.map(p=><tr key={p.id}><td><strong>{p.productName}</strong></td><td>{promotionDescription(p.filters)}</td><td><strong>{money(p.price)}</strong></td><td>{p.endsOn||'Без срока'}{!activePromotion(p)&&<small> · {p.archived?'Архив':'Завершена'}</small>}</td>{canManage&&<td><div className="row-actions compact-actions"><button className="secondary compact" type="button" disabled={busy||!!draft} onClick={()=>edit(p)}>{activePromotion(p)?'Изменить':'Восстановить / изменить'}</button>{!p.archived&&<button className="secondary compact" type="button" disabled={busy||!!draft} onClick={()=>void deactivate(p)}>Архивировать</button>}</div></td>}</tr>)}
  </tbody></table></div>}
 </article>
}
