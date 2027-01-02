import {useEffect,useMemo,useState,type ChangeEvent} from 'react'
import {amoExample,amoChanges} from '../../../shared/crm-amo-example'
import {changesBetween,readSnapshot,groups,kinds,incrementalReads,type Snapshot} from '../../../shared/crm-amo-snapshot'
import {planAmo,type Choice,type Mapping} from '../../../shared/crm-amo-plan'
import {issueReport,state,states,summarize} from '../../../shared/crm-amo-report'
import type {PipelineConfig} from '../../../shared/crm-pipeline'
import type {CrmOwner} from '../../../shared/crm'

const date=(n:number)=>new Date(n*1000).toLocaleString('ru-RU',{timeZone:'Asia/Almaty',dateStyle:'short',timeStyle:'short'})
const keys=['new','updated','same','review','later'] as const
function download(name:string,data:unknown){
 const link=document.createElement('a')
 link.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}))
 link.download=name+'.json'
 link.click()
 setTimeout(()=>URL.revokeObjectURL(link.href),30000)
}
type Props={fetcher:typeof fetch;config:PipelineConfig|null}
export function CrmImportPreview({fetcher,config}:Props){
 const [staff,setStaff]=useState<CrmOwner[]|null>(null),[staffError,setStaffError]=useState(false),[retry,reload]=useState(0)
 const [base,setBase]=useState<Snapshot|null>(null),[delta,setDelta]=useState<Snapshot|null>(null),[sample,setSample]=useState(false)
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[mapping,setMapping]=useState<Mapping>({})
 const [filter,show]=useState(''),[section,select]=useState(''),[limit,expand]=useState(20)
 const current=delta??base
 const plan=useMemo(()=>current&&config&&staff?planAmo(current,config,staff,mapping):null,[current,config,staff,mapping])
 useEffect(()=>{
  const controller=new AbortController()
  setStaffError(false)
  void fetcher('/api/crm/permissions',{cache:'no-store',signal:controller.signal}).then(async r=>{
   const d=await r.json()
   if(!r.ok||!d.ok||!Array.isArray(d.managers))throw Error()
   if(!controller.signal.aborted)setStaff(d.managers.map(({id,name}:CrmOwner)=>({id,name})))
  }).catch(()=>{if(!controller.signal.aborted)setStaffError(true)})
  return()=>controller.abort()
 },[fetcher,retry])
 function reset(){
  setBase(null);setDelta(null);setMapping({});setSample(false);setError('');show('');select('');expand(20)
 }
 function preview(input:unknown,extra:boolean,example:boolean){
  const s=readSnapshot(input,extra&&base?base:undefined)
  if(extra)setDelta(s)
  else{reset();setBase(s);setSample(example)}
  show('');select('');expand(20);setError('')
 }
 async function pick(e:ChangeEvent<HTMLInputElement>,extra:boolean){
  const file=e.target.files?.[0];e.target.value=''
  if(!file||busy)return
  setBusy(true);setError('')
  if(extra)setDelta(null);else reset()
  try{
   if(file.size>12*1024*1024)throw Error('Выберите файл до 12 МБ.')
   preview(JSON.parse(await file.text()),extra,false)
  }catch(e){setError(e instanceof SyntaxError?'Не удалось прочитать JSON. Сверьте файл с примером.':e instanceof Error?e.message:'Не удалось прочитать файл.')}
  finally{setBusy(false)}
 }
 function fileButton(extra=false){
  const label=extra?'Сравнить с новой выгрузкой':'Выбрать JSON'
  return <label className="crm-amo-file">{label}<input aria-label={label} type="file" accept=".json,application/json" disabled={busy} onChange={e=>void pick(e,extra)}/></label>
 }
 function choice(c:Choice){
  return <label key={c.key}>{c.label}{c.kind==='owner'?' · №'+c.key.split(':')[1]:''}<select aria-label={c.label} value={c.value} disabled={c.options.length===1&&c.kind==='stage'&&['won','lost'].includes(c.value)}
   onChange={e=>{
    const next={...mapping,[c.key]:e.target.value}
    if(c.kind==='pipeline')for(const child of plan?.choices??[])if(child.parent===c.key)delete next[child.key]
    setMapping(next);expand(20)
   }}>
   <option value="">Выберите соответствие</option>
   {c.options.map(o=><option value={o.id} key={o.id}>{o.label}{c.kind==='owner'?' · №'+o.id:''}</option>)}
  </select></label>
 }
 const owners=plan?.choices.filter(c=>c.kind==='owner')??[],flows=plan?.choices.filter(c=>c.kind==='pipeline')??[]
 const rows=plan?.rows.filter(l=>(!filter||state(l)===filter)&&(!section||l.entry.kind===section))??[]
 const bad=current?.issues.filter(i=>(!filter||filter==='review')&&(!section||i.kind===section))??[]
 const totals=current&&plan?summarize(current,plan.rows):null
 const missing=kinds.filter(k=>!current?.present.has(k))
 return <div className="crm-amo">
  <section className="card">
   <div className="crm-amo-line"><h3>Проверка данных из amoCRM</h3><span className="crm-amo-chip">Без переноса</span></div>
   <p>Начните с примера или выберите файл. Данные останутся в браузере до выхода из раздела.</p>
   <div className="crm-group-bar">
    <button type="button" className="primary" disabled={busy} onClick={()=>preview(amoExample,false,true)}>Проверить на примере</button>
    {fileButton()}
    <button type="button" className="secondary compact" onClick={()=>download('amo-example',amoExample)}>Скачать пример</button>
    {base&&<button type="button" className="secondary compact" disabled={busy} onClick={reset}>Очистить</button>}
   </div>
   <details className="crm-method"><summary>Какой файл подходит</summary><p>Сводный JSON по образцу, до 12 МБ на файл и 50 000 записей суммарно. Для проверки используйте вымышленные данные.</p></details>
   {error&&<div className="error" role="alert">{error}</div>}
   {staffError&&<p role="alert">Не удалось получить список менеджеров. <button className="secondary compact" onClick={()=>reload(n=>n+1)}>Повторить</button></p>}
   {!config&&<small>Ожидаем настройки воронок.</small>}
   {(busy||(!staff&&!staffError))&&<small role="status">Подготовка…</small>}
  </section>
  {current&&base&&plan&&totals&&<>
   <section className="card">
    <div className="crm-amo-line"><h3>{sample?'Учебная выгрузка':'Выгрузка'} · №{base.account}</h3>
     <small>{date(base.at)}{delta?' → '+date(delta.at):''} · Алматы</small></div>
    <div className="crm-group-bar">
     {sample?!delta&&<button className="secondary compact" onClick={()=>preview(amoChanges,true,true)}>Показать дозагрузку</button>:fileButton(true)}
     {delta&&<button className="secondary compact" disabled={busy} onClick={()=>{setDelta(null);setMapping({});show('');select('');expand(20)}}>К исходной выгрузке</button>}
    </div>
    {!delta&&<small>Для сравнения подойдёт следующая полная выгрузка или только изменённые записи того же аккаунта.</small>}
    {delta&&<small>Сравнение с исходным файлом. План дозагрузки с {date(incrementalReads(base.account,base.at,delta.at)[0].from)} с запасом 5 минут. Отсутствие записи в дополнении не означает удаление.</small>}
    <div className="crm-amo-stats">{keys.map(k=><button key={k} data-result={k} type="button" aria-pressed={filter===k} className="secondary" onClick={()=>{show(filter===k?'':k);select('');expand(20)}}>
     <span>{states[k]}</span><strong>{totals[k]}</strong>
    </button>)}</div>
    <small>Пропущено повторов — {current.repeated} · устаревших версий — {current.stale}</small>
    <small>Этапов — {plan.counts.stages} · тегов — {plan.counts.tags} · дополнительных полей — {plan.counts.fields}</small>
    {!!missing.length&&<small>В файле отсутствуют разделы — {missing.map(k=>groups[k]).join(', ')}.</small>}
    <small>Сообщения и описания вложений отложены до проверки доступа к истории каналов. Сверка с действующей базой не выполняется.</small>
   </section>
   {!!(owners.length||flows.length)&&<section className="card">
    <h3>Сопоставление</h3>
    {!!owners.length&&<><strong>Ответственные</strong><div className="crm-amo-options">{owners.map(choice)}</div></>}
    {flows.map(flow=><div key={flow.key} className="crm-amo-flow">
     <strong>Воронка и этапы</strong>
     {choice(flow)}
     <div className="crm-amo-options">{plan.choices.filter(c=>c.parent===flow.key).map(choice)}</div>
    </div>)}
    {!!plan.drafts.length&&<small>Новых воронок в плане — {plan.drafts.length}. Они не созданы в CRM.</small>}
   </section>}
   <section className="card">
    <div className="crm-amo-line"><h3>Результат проверки</h3>
     <button type="button" className="secondary compact" onClick={()=>download('amo-check',issueReport(current,plan.rows))}>Скачать отчёт</button>
    </div>
    <div className="crm-amo-options">
     <select aria-label="Тип записи" value={section} onChange={e=>{select(e.target.value);expand(20)}}><option value="">Все разделы</option>{kinds.map(k=><option key={k} value={k}>{groups[k]}</option>)}</select>
     <select aria-label="Результат проверки" value={filter} onChange={e=>{show(e.target.value);expand(20)}}><option value="">Все результаты</option>{keys.map(k=><option key={k} value={k}>{states[k]}</option>)}</select>
    </div>
    {bad.slice(0,limit).map((i,n)=><div key={n} className="crm-amo-record"><strong>{groups[i.kind]} · {i.id}</strong><span className="crm-progress-warn">{i.reason}</span></div>)}
    {rows.slice(0,Math.max(0,limit-bad.length)).map(line=><div key={line.entry.key} className="crm-amo-record">
     <div><small>{groups[line.entry.kind]} · №{line.entry.id}</small><strong>{line.title}</strong><small>{line.details}</small></div>
     <div className={line.problems.length?'crm-progress-warn':''}>{states[state(line)]}{line.entry.change==='updated'&&<small>{changesBetween(base.rows.get(line.entry.key)?.raw??{},line.entry.raw).join(', ')||'Обновлена версия'}</small>}{line.problems.map(x=><small key={x}>{x}</small>)}</div>
    </div>)}
    {!rows.length&&!bad.length&&<small>Записей с такими условиями нет.</small>}
    {rows.length+bad.length>limit&&<button className="secondary" onClick={()=>expand(n=>n+20)}>Показать ещё</button>}
   </section>
  </>}
 </div>
}
