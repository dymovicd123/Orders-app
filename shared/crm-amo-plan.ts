import {draftPipeline} from './crm-amo-pipeline.ts'
import {crmContactPhone,type CrmOwner} from './crm.ts'
import {parseDetails} from './crm-details.ts'
import type {Pipeline,PipelineConfig} from './crm-pipeline.ts'
import {external,integer,kinds,messageKey,object,str,timestamp,type Entry,type Group,type Raw,type Snapshot} from './crm-amo-snapshot.ts'

export type Mapping=Record<string,string>
export type Option={id:string;label:string}
export type Choice={key:string;label:string;options:Option[];value:string;kind:'owner'|'stage'|'pipeline';parent?:string}
export type Line={entry:Entry;title:string;details:string;problems:string[];deferred:boolean;target:Raw}
const norm=(v:string)=>v.trim().toLowerCase().replace(/\s+/g,' ')
const embedded=(r:Raw)=>object(r._embedded)?r._embedded:{}
function array(v:unknown,warn:(s:string)=>void){
 if(v===undefined||v===null)return []
 if(Array.isArray(v)&&v.every(object))return v as Raw[]
 warn('Неверный формат вложенного списка')
 return []
}
function details(r:Raw,warn:(s:string)=>void){
 const tags=array(embedded(r).tags,warn).map(t=>str(t.name))
 if(tags.some(t=>!t))warn('Тег без названия')
 const phones:string[]=[],fields:[string,string][]=[]
 for(const f of array(r.custom_fields_values,warn)){
  const values=array(f.values,warn).map(v=>{
   if(!['number','string','boolean'].includes(typeof v.value)){warn('Составное поле требует ручного сопоставления');return ''}
   return String(v.value)
  })
  if(f.field_code==='PHONE'){
   for(const v of values){const n=crmContactPhone(v);if(n)phones.push(n);else warn('Проверьте формат номера телефона')}
  }else{
   const name=str(f.field_name)||str(f.field_code)
   if(!name)warn('Дополнительное поле без названия')
   fields.push([name,values.join(', ')])
  }
 }
 const parsed=parseDetails({tags,fields})
 if(typeof parsed==='string')warn('Проверьте названия, количество и длину тегов или полей')
 if(new Set(phones).size>1)warn('Несколько телефонов. Выберите основной перед переносом')
 return {phones:[...new Set(phones)],tags,fields}
}
type SourceStage={id:string;label:string}
function statuses(r:Raw,warn:(s:string)=>void){
 const rows=array(embedded(r).statuses,warn).slice().sort((a,b)=>(integer(a.sort)?a.sort:0)-(integer(b.sort)?b.sort:0))
 const ids=new Set<string>(),out:SourceStage[]=[]
 for(const x of rows){
  const id=external(x.id),label=str(x.name)
  if(!integer(x.id)||!label||ids.has(id)||(x.pipeline_id!==undefined&&x.pipeline_id!==r.id)||(x.account_id!==undefined&&r.account_id!==undefined&&x.account_id!==r.account_id)){
   warn('Проверьте идентификаторы и названия этапов');continue
  }
  ids.add(id);out.push({id,label})
 }
 if(!out.length)warn('Нет списка этапов воронки')
 return out
}
const key=(group:Group,id:unknown)=>group+':'+external(id)
const sourceLabel=(e:Entry)=>str(e.raw.name)||str(e.raw.text)||'№'+e.id
export function planAmo(snapshot:Snapshot,config:PipelineConfig,staff:CrmOwner[],mapping:Mapping={}){
 const lines=new Map<string,Line>(),choices:Choice[]=[],owners=new Map<string,Option>(),targets=new Map<string,Option>()
 const phoneBook=new Map<string,Line[]>()
 const counts={stages:0,tags:0,fields:0}
 const groups=new Map(kinds.map(kind=>[kind,[] as Line[]]))
 for(const e of snapshot.rows.values()){
  const line:Line={entry:e,title:sourceLabel(e).slice(0,160),details:'',problems:[],deferred:false,target:{}}
  lines.set(e.key,line);groups.get(e.kind)!.push(line)
  if(e.conflict)line.problems.push('Одинаковое время изменения, но разное содержимое')
  if(e.raw.is_deleted===true)line.problems.push('Удаление в источнике требует проверки')
 }
 function choose(c:Omit<Choice,'value'>,suggest=''){
  const value=mapping[c.key]??suggest
  const selected=c.options.find(o=>o.id===value)
  choices.push({...c,value:selected?.id??''})
  return selected
 }
 const staffOptions=staff.map(o=>({id:String(o.id),label:o.name}))
 const drafts:Pipeline[]=[]
 const pipelines=config.pipelines.filter(p=>!p.archived)
 const destination=(r:Raw)=>integer(r.responsible_user_id)?owners.get(String(r.responsible_user_id)):undefined
 const phones=(l?:Line)=>l?.target.phones as string[]|undefined
 const valid=(line?:Line)=>line&&!line.problems.length&&!line.deferred
 for(const kind of kinds){
  for(const line of groups.get(kind)!){
   const {entry:e,target:t}=line,r=e.raw
   const warn=(msg:string)=>{if(!line.problems.includes(msg))line.problems.push(msg)}
   if(e.conflict||r.is_deleted===true)continue
   if(object(r._embedded)===false&&r._embedded!=null)warn('Проверьте связанные записи')
   if(kind==='users'){
    const o=choose({key:e.key,label:line.title,options:staffOptions,kind:'owner'})
    if(o&&!line.problems.length){owners.set(e.id,o);line.details=o.label;t.ownerId=Number(o.id)}
    else warn('Выберите сотрудника')
   }else if(kind==='pipelines'){
    const opts=pipelines.map(p=>({id:p.id,label:p.name}))
    const found=opts.filter(p=>norm(p.label)===norm(line.title))
    const source=statuses(r,warn)
    const draft=!found.length&&draftPipeline([...config.pipelines,...drafts],e.id,str(r.name),source)
    if(draft)opts.push({id:draft.id,label:'Новая воронка · '+draft.name})
    const p=choose({key:e.key,label:line.title,options:opts,kind:'pipeline'},found.length===1?found[0].id:'')
    const dest=draft&&draft.id===p?.id?draft:pipelines.find(v=>v.id===p?.id)
    if(draft&&dest===draft)drafts.push(draft)
    counts.stages+=source.length
    if(!dest){warn('Выберите или заранее создайте воронку');continue}
    t.pipelineId=dest.id
    const mapped:Raw={}
    for(const s of source){
     const stageKey='stage:'+e.id+':'+s.id
     const fixed=s.id==='142'?'won':s.id==='143'?'lost':''
     const options=dest.stages.filter(([k])=>!dest.hidden.includes(k)&&(fixed?k===fixed:!['won','lost'].includes(k))).map(([id,label])=>({id,label}))
     const exact=options.filter(v=>norm(v.label)===norm(s.label))
     const v=choose({key:stageKey,label:s.label,kind:'stage',parent:e.key,options},fixed||(exact.length===1?exact[0].id:''))
     if(v){targets.set(stageKey,v);mapped[s.id]=v.id}else warn('Не все этапы сопоставлены')
    }
    t.stages=mapped
    line.details=dest.name+' · этапов '+source.length
   }else if(kind==='contacts'||kind==='leads'){
    const d=details(r,warn)
    counts.tags+=d.tags.length;counts.fields+=d.fields.length
    Object.assign(t,d,{name:str(r.name)})
    if(!str(r.name)||str(r.name).length>160)warn('Проверьте имя или название')
    const owner=destination(r)
    if(r.responsible_user_id&&!owner)warn('Ответственный не сопоставлен')
    t.ownerId=owner?Number(owner.id):null
    if(kind==='contacts'){
     for(const phone of d.phones){
      const rows=phoneBook.get(phone)||[]
      rows.push(line);phoneBook.set(phone,rows)
     }
     line.details=[d.phones[0]?'Телефон ••• '+d.phones[0].slice(-4):'Без телефона',owner?.label].filter(Boolean).join(' · ')
    }else{
     const stage=targets.get('stage:'+external(r.pipeline_id)+':'+external(r.status_id))
     if(!stage||!integer(r.pipeline_id)||!integer(r.status_id)||!valid(lines.get(key('pipelines',r.pipeline_id))))warn('Не найден этап в выбранной воронке')
     const contacts=array(embedded(r).contacts,warn)
     const primary=contacts.length===1?contacts[0]:contacts.find(c=>c.is_main===true)
     if(contacts.length>1&&contacts.filter(c=>c.is_main===true).length!==1)warn('Не определён основной контакт')
     const ref=lines.get(key('contacts',primary?.id))
     if(contacts.some(c=>!integer(c.id)||!valid(lines.get(key('contacts',c.id)))))warn('Проверьте связанные контакты')
     if(d.phones.length&&phones(ref)?.length&&!phones(ref)?.includes(d.phones[0]))warn('Телефон сделки отличается от контакта')
     Object.assign(t,{phone:d.phones[0]||phones(ref)?.[0]||'',contactIds:contacts.map(c=>c.id),primaryId:primary?.id??null,
      pipelineId:lines.get(key('pipelines',r.pipeline_id))?.target.pipelineId,stage:stage?.id,createdAt:r.created_at,price:r.price})
     if(!timestamp(r.created_at)||r.created_at>e.at)warn('Проверьте дату создания сделки')
     if(stage?.id==='lost'){
      const reason=object(embedded(r).loss_reason)?embedded(r).loss_reason:r.loss_reason
      t.lossReason=object(reason)?str(reason.name):str(reason)
      if(!t.lossReason||String(t.lossReason).length>250)warn('Проверьте причину отказа')
     }
     line.details=[stage?.label,owner?.label||'Без назначения',ref?.title,...d.tags.map(v=>'#'+v),...d.fields.map(([k,v])=>k+' — '+v)].filter(Boolean).join(' · ')
    }
   }else if(kind==='tasks'){
    const lead=lines.get(key('leads',r.entity_id))
    if(r.entity_type!=='leads'||!integer(r.entity_id)||!valid(lead))warn('Нужна привязка к проверенной сделке')
    const owner=destination(r)
    if(!owner||Number(owner.id)!==lead?.target.ownerId)warn('Ответственный за задачу не совпадает с ответственным за сделку')
    if(!str(r.text)||str(r.text).length>250||typeof r.is_completed!=='boolean')warn('Проверьте текст и состояние задачи')
    if(!timestamp(r.complete_till))warn('Проверьте срок задачи')
    else t.dueDate=new Date((r.complete_till+18000)*1000).toISOString().slice(0,10)
    Object.assign(t,{leadId:r.entity_id,title:str(r.text),state:r.is_completed?'done':'open',dueAt:r.complete_till})
    line.details=[lead?.title,t.dueDate,r.is_completed?'Выполнена':'Открыта'].filter(Boolean).join(' · ')
   }else if(kind==='messages'){
    if(!integer(r.lead_id)||!valid(lines.get(key('leads',r.lead_id))))warn('Нет проверенной сделки для диалога')
    if(!['in','out'].includes(str(r.direction))||!timestamp(r.created_at)||r.created_at>e.at)warn('Проверьте направление и дату сообщения')
    if(typeof r.text!=='string'||r.text.length>12000)warn('Проверьте текст сообщения')
    Object.assign(t,{channel:r.channel,account:r.account,thread:r.thread,leadId:r.lead_id,text:r.text,createdAt:r.created_at,direction:r.direction,authorId:null})
    line.title=str(r.channel)+' · '+external(r.account)
    line.details=r.direction==='out'?'Исходящее · автор не подтверждён':'Входящее'
    line.deferred=true
   }else{
    const msg=lines.get(messageKey('messages',r,r.message_id))
    if(!msg||msg.problems.length)warn('Не найдено исходное сообщение')
    if(!integer(r.size)||!str(r.name))warn('Проверьте размер и название файла')
    Object.assign(t,{name:str(r.name),bytes:r.size,messageKey:msg?.entry.key})
    line.details='Только описание файла'
    line.deferred=true
   }
  }
  if(kind==='contacts')for(const list of phoneBook.values())if(list.length>1)for(const l of list)l.problems.push('Этот телефон есть у нескольких контактов')
 }
 return {rows:[...groups.values()].flat(),choices,counts,drafts}
}
