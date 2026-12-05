import {useEffect,useState} from 'react'
import {profitFields,calculateBusinessProfit,parseProfitAmount,profitPeriodNote} from '../../../shared/business-profit.ts'
import type {ProfitField,ProfitInputs,ProfitPeriod,ProfitClosing} from '../../../shared/business-profit.ts'
const fmt=(n:number|null)=>n===null?'—':(n/100).toLocaleString('ru-RU',{maximumFractionDigits:2})+' ₸'
const sourceMoney=(n:number|null)=>n===null?'—':fmt(n*100)
const blank=()=>Object.fromEntries(profitFields.map(f=>[f.key,''])) as Record<ProfitField,string>
const formFrom=(closing:ProfitClosing|null)=>closing?Object.fromEntries(profitFields.map(f=>[f.key,String(closing.amounts[f.key]/100)])) as Record<ProfitField,string>:blank()
export function ProfitClosingWorkspace({startDate,endDate}:{startDate:string;endDate:string}){
 const [data,setData]=useState<ProfitPeriod|null>(null),[loading,setLoading]=useState(false),[error,setError]=useState(''),[version,setVersion]=useState(0)
 const [values,setValues]=useState(blank),[note,setNote]=useState(''),[confirmed,setConfirmed]=useState(false),[saving,setSaving]=useState(false),[exporting,setExporting]=useState(false)
 const [requestId,setRequestId]=useState(''),[selected,setSelected]=useState<number|null>(null)
 const url='/api/reports/business-profit?'+new URLSearchParams({startDate,endDate})
 useEffect(()=>{
  const ctrl=new AbortController();setData(null);setLoading(true);setError('');setConfirmed(false);setSelected(null);setRequestId('')
  void fetch(url,{credentials:'same-origin',cache:'no-store',signal:ctrl.signal}).then(async r=>{const j=await r.json();if(!r.ok||!j.ok)throw Error(j.message||'Не удалось загрузить период.');if(!ctrl.signal.aborted){setData(j);setValues(formFrom(j.closing));setNote('')}}).catch(e=>{if(!ctrl.signal.aborted)setError(String(e.message||e))}).finally(()=>{if(!ctrl.signal.aborted)setLoading(false)})
  return ()=>ctrl.abort()
 },[url,version])
 const ready=data&&data.startDate===startDate&&data.endDate===endDate?data:null
 const amounts=Object.fromEntries(profitFields.flatMap(f=>{const n=parseProfitAmount(values[f.key]);return n===undefined?[]:[[f.key,n]]})) as ProfitInputs
 const result=calculateBusinessProfit(amounts)
 const historical=ready?.history.find(h=>h.id===selected)||ready?.closing||null
 const candidates:Partial<Record<ProfitField,number|null>>=ready?{revenue:ready.sources.shipmentRevenue,delivery:ready.sources.delivery,operating:ready.sources.dds.reduce((n,r)=>n+r.amount,0),advertising:ready.sources.advertisingKztMinor===null?null:ready.sources.advertisingKztMinor/100,workshop:ready.sources.workshopCharged}:{}
 const change=(key:ProfitField,value:string)=>{setValues(v=>({...v,[key]:value}));setConfirmed(false);setRequestId('')}
 async function save(){
  if(!ready||!ready.completePeriod||!result||!confirmed||!note.trim()||saving)return
  const id=requestId||crypto.randomUUID();setRequestId(id);setSaving(true);setError('')
  try{const r=await fetch(url,{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({amounts,requestId:id,expectedRevision:ready.closing?.revision||0,note,confirmed,sources:ready.sources})});const j=await r.json();if(!r.ok||!j.ok)throw Error(j.message||'Не удалось сохранить отчёт.');setData(j);setValues(formFrom(j.closing));setConfirmed(false);setNote('');setRequestId('');setSelected(null)}catch(e){setError(e instanceof Error?e.message:'Не удалось сохранить отчёт.')}finally{setSaving(false)}
 }
 async function download(kind:'docx'|'xlsx'){
  if(!ready||!historical||exporting)return
  setExporting(true);setError('')
  try{const args={startDate,endDate,closing:historical};const blob=kind==='xlsx'?new Blob([new Uint8Array((await import('../inventory/views/warehouseReportExcel')).buildProfitClosingXlsx(args))],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}):await (await import('../inventory/views/warehouseReportDocument')).buildProfitClosingDocx(args);const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='Чистая-прибыль-'+endDate+'-v'+historical.revision+'.'+kind;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000)}catch(e){setError(e instanceof Error?e.message:'Не удалось выгрузить отчёт.')}finally{setExporting(false)}
 }
 return <section className="profit-closing"><div className="business-performance-header"><h4>Чистая прибыль компании</h4></div>
 {loading&&<p role="status">Загрузка…</p>}{error&&<p role="alert">{error}</p>}
 {ready&&!loading&&<>
 <div className="business-performance-header"><span>{startDate} — {endDate}</span><button type="button" className="secondary compact" disabled={saving} onClick={()=>setVersion(v=>v+1)}>Обновить источники</button></div>
 {!historical&&<p className="business-performance-note">Подтверждённой чистой прибыли за этот период ещё нет. Заполните и сверьте суммы ниже.</p>}
 {historical&&<div className="profit-closing-saved"><strong>Подтверждённая версия №{historical.revision}: {fmt(historical.result.net)}</strong><small>{historical.note}</small>{ready.sourcesChanged&&<p>Данные источников изменились после последнего подтверждения. Проверьте расчёт.</p>}<div className="business-performance-actions"><select aria-label="Версия отчёта" value={historical.id} onChange={e=>setSelected(Number(e.target.value))}>{ready.history.map(h=><option value={h.id} key={h.id}>Версия {h.revision} · {new Date(h.createdAt).toLocaleString('ru-RU',{timeZone:'Asia/Almaty'})}</option>)}</select><button className="secondary compact" type="button" disabled={exporting} onClick={()=>void download('docx')}>Word</button><button className="secondary compact" type="button" disabled={exporting} onClick={()=>void download('xlsx')}>Excel</button></div></div>}
 <div className="profit-closing-result"><h5>Предварительный расчёт</h5><p>Заполнено {Object.keys(amounts).length} из {profitFields.length} сумм. Пустое поле не равно нулю.</p> <div className="business-performance-grid">{[['Валовая прибыль',result?.gross??null],['Операционная прибыль',result?.operating??null],['Прибыль до налогов',result?.beforeTax??null],['Чистая прибыль',result?.net??null]].map(([name,v])=><div className="business-performance-card" key={String(name)}><span>{name}</span><strong>{fmt(v as number|null)}</strong></div>)}</div>
 <p>Рентабельность: {result?.margin==null?'—':result.margin.toLocaleString('ru-RU',{maximumFractionDigits:2})+'%'}</p></div>
 <div className="profit-closing-layout"><div className="profit-closing-sources"><h5>Данные системы для сверки</h5><p>Суммы не являются автоматически подтверждённой чистой выручкой и расходами.</p>{([
 ['Отправленные заказы по дате отправки',ready.sources.shipmentRevenue],
 ['Сохранённая себестоимость части продаж',ready.sources.historicalCost],
 ['Оценка себестоимости части продаж',ready.sources.estimatedCost],
 ['Сумма с неподтверждённой себестоимостью или составом',ready.sources.missingRevenue],
 ['ДДС · расходы',ready.sources.dds.reduce((n,r)=>n+r.amount,0)],
 ['Доставка',ready.sources.delivery],
 ['Цех · начислено',ready.sources.workshopCharged],
 ['Цех · выплачено',ready.sources.workshopPaid],
 ['Реклама · введённый бюджет в тенге',ready.sources.advertisingKztMinor===null?null:ready.sources.advertisingKztMinor/100]
 ] as [string,number|null][]).map(([label,v])=><div className="business-performance-expense" key={label}><span>{label}</span><b>{sourceMoney(v)}</b></div>)}
 <p>Нераспределённые заказы: {ready.sources.unallocatedOrders??'—'} · частично отправленные: {ready.sources.partiallyShippedOrders} · возвраты: {ready.sources.returnsCount} · обмены: {ready.sources.exchangeCount}.</p>{ready.sources.warning&&<p>{ready.sources.warning}</p>}
 <details><summary>Статьи расходов ДДС</summary>{ready.sources.dds.map(r=><div className="business-performance-expense" key={JSON.stringify([r.category,r.article])}><span>{r.category} · {r.article}</span><b>{sourceMoney(r.amount)}</b></div>)}</details></div>
 <div className="profit-closing-inputs"><h5>Итоговые суммы периода, ₸</h5><p>Заполните подтверждённые суммы. Можно перенести сумму из источника и скорректировать её после сверки. Ноль указывайте только при отсутствии статьи.</p>
 {profitFields.map(f=><label key={f.key}><span>{f.name}</span><input disabled={saving} inputMode="decimal" value={values[f.key]} onChange={e=>change(f.key,e.target.value)} aria-invalid={values[f.key]!==''&&parseProfitAmount(values[f.key])===undefined} placeholder="—"/><small>{f.hint}</small>{candidates[f.key]!=null&&<button type="button" className="secondary compact" disabled={saving} onClick={()=>change(f.key,String(candidates[f.key]))}>Взять сумму из источника: {sourceMoney(candidates[f.key]!)}</button>}</label>)}

 <label>Основание расчёта<input disabled={saving} value={note} maxLength={500} onChange={e=>{setNote(e.target.value);setConfirmed(false);setRequestId('')}} placeholder="По каким данным сверены суммы"/></label>
 <label className="profit-confirm"><input type="checkbox" checked={confirmed} disabled={saving} onChange={e=>setConfirmed(e.target.checked)}/>Суммы сверены, возвраты, себестоимость и расходы не учтены дважды.</label>
 {!ready.completePeriod&&<p>Текущий период можно рассчитать предварительно. Сохранение подтверждённой версии доступно после его завершения.</p>}
 <button type="button" className="primary" disabled={!result||!confirmed||!note.trim()||saving||!ready.completePeriod} onClick={()=>void save()}>{saving?'Сохранение…':ready.closing?'Сохранить новую версию':'Подтвердить расчёт'}</button>
 </div></div><details className="business-performance-method"><summary>Методика и ограничения</summary><p>{profitPeriodNote}</p></details>
 </>}
 </section>
}
