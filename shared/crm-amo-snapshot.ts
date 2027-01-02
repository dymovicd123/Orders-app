// Local dry run. No provider requests, persistence or application writes.
export const groups={pipelines:'Воронки',users:'Сотрудники',contacts:'Контакты',leads:'Сделки',tasks:'Задачи',messages:'Сообщения',attachments:'Вложения'}
export type Group=keyof typeof groups
export const kinds=Object.keys(groups) as Group[]
export type Raw=Record<string,unknown>
export type Snapshot={account:number;at:number;rows:Map<string,Entry>;present:Set<Group>;issues:Issue[];repeated:number;stale:number}
export type Entry={key:string;index:number;id:string;kind:Group;at:number;raw:Raw;conflict:boolean;change:'new'|'updated'|'same'}
export type Issue={kind:Group;id:string;reason:string}
export const object=(x:unknown):x is Raw=>!!x&&typeof x==='object'&&!Array.isArray(x)
export const integer=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>0
export const timestamp=(x:unknown):x is number=>integer(x)&&x<253402214400
export const str=(x:unknown)=>typeof x==='string'?x.trim():''
export function external(x:unknown){
 const s=integer(x)?String(x):str(x)
 return s.length<=200&&!/[\u0000-\u001f]/.test(s)?s:''
}
export function messageKey(kind:Group,r:Raw,id:unknown=r.id){
 const tuple=[external(r.channel),external(r.account),external(r.thread),external(id)]
 return tuple.every(Boolean)?kind+JSON.stringify(tuple):''
}
function canonical(value:unknown,depth=0):string{
 if(depth>24)throw Error('Слишком много уровней вложенности в файле.')
 if(Array.isArray(value))return '['+value.map(v=>canonical(v,depth+1)).join(',')+']'
 if(!object(value))return JSON.stringify(value)
 return '{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+canonical(value[k],depth+1)).join(',')+'}'
}
function put(s:Snapshot,entry:Entry){
 const old=s.rows.get(entry.key)
 if(!old){s.rows.set(entry.key,entry);return}
 if(entry.at<old.at){s.stale++;return}
 if(entry.at>old.at&&(entry.kind==='pipelines'||entry.kind==='users')&&!old.conflict&&canonical(entry.raw)===canonical(old.raw)){
  old.at=entry.at;s.repeated++;return
 }
 if(entry.at===old.at){
  if(canonical(entry.raw)===canonical(old.raw))s.repeated++
  else old.conflict=true
  return
 }
 if(old.change!=='new')entry.change='updated'
 s.rows.set(entry.key,entry)
}
// An offline bundle may include complete API pages grouped by endpoint.
// Deliberately ignore link URLs. Incomplete or reordered pages cannot serve as a baseline.
function assemble(input:unknown){
 if(!object(input)||input.pages===undefined)return input
 if(!object(input.pages)||input._embedded!==undefined)throw Error('Используйте либо страницы, либо готовые списки.')
 const merged:Raw={}
 for(const [kind,pages] of Object.entries(input.pages)){
  if(!kinds.includes(kind as Group)||!Array.isArray(pages))throw Error('Проверьте разделы страниц.')
  const rows:unknown[]=[]
  for(const [index,page] of pages.entries()){
   if(!object(page)||page._page!==index+1||!object(page._embedded)||!Array.isArray(page._embedded[kind])
    ||(page.account_id!==undefined&&page.account_id!==input.account_id)
    ||Boolean(object(page._links)&&page._links.next)!==(index+1<pages.length)){
    throw Error('Пропущена страница, нарушен порядок или не совпадает аккаунт. Проверьте выгрузку.')
   }
   for(const item of page._embedded[kind])rows.push(item)
  }
  merged[kind]=rows
 }
 return {...input,_embedded:merged}
}
// Each collection is a combined list of complete API objects, never a set of field patches.
export function readSnapshot(bundle:unknown,previous?:Snapshot):Snapshot{
 const input=assemble(bundle)
 if(!object(input)||!integer(input.account_id)||!timestamp(input.captured_at)||!object(input._embedded))throw Error('Проверьте номер аккаунта, время выгрузки и разделы файла. Скачайте пример для сверки формата.')
 if(previous&&input.account_id!==previous.account)throw Error('Выгрузки относятся к разным аккаунтам amoCRM.')
 if(previous&&input.captured_at<previous.at)throw Error('Дополнение старше основной выгрузки. Проверьте порядок файлов.')
 if((input._page!==undefined&&input._page!==1)||(object(input._links)&&input._links.next))throw Error('Выгрузка неполная. Объедините все страницы ответа.')
 const s:Snapshot={account:input.account_id,at:input.captured_at,rows:new Map(),present:new Set(previous?.present),issues:previous?.issues.slice()??[],repeated:previous?.repeated??0,stale:previous?.stale??0}
 previous?.rows.forEach(e=>s.rows.set(e.key,{...e,change:'same'}))
 let count=s.rows.size
 const sections=Object.keys(input._embedded)
 if(!sections.length||sections.some(key=>!kinds.includes(key as Group)))throw Error('Неизвестный или пустой набор разделов. Сверьте его с примером.')
 for(const kind of kinds){
  const list=input._embedded[kind]
  if(list===undefined)continue
  if(!Array.isArray(list))throw Error('В разделе «'+groups[kind]+'» нужен список записей.')
  count+=list.length
  if(count>50000)throw Error('Для предпросмотра используйте до 50 000 строк вместе с дополнением.')
  if(kind==='pipelines'&&list.length>100||kind==='users'&&list.length>1000)throw Error('Для проверки сопоставлений выберите до 100 воронок и 1000 сотрудников.')
  s.present.add(kind)
  const history=kind==='messages'||kind==='attachments'
  list.forEach((r,i)=>{
   const invalid=(reason:string)=>s.issues.push({kind,id:'строка '+(i+1),reason})
   if(!object(r))return invalid('Неверный формат записи')

   if(r.account_id!==undefined&&r.account_id!==s.account)throw Error('В файле смешаны данные нескольких аккаунтов amoCRM.')
   if(kind==='pipelines'&&object(r._embedded)&&Array.isArray(r._embedded.statuses)){
    if(r._embedded.statuses.length>100)return invalid('Слишком много этапов в одной воронке')
    if(r._embedded.statuses.some(x=>object(x)&&x.account_id!==undefined&&x.account_id!==s.account))throw Error('Этап относится к другому аккаунту amoCRM.')
   }
   const key=history?messageKey(kind,r):integer(r.id)?kind+':'+r.id:''
   if(!key)return invalid(history?'Проверьте канал, аккаунт, диалог и номер записи':'Нужен числовой идентификатор')
   const directory=kind==='users'||kind==='pipelines'
   const version=directory?s.at:r.updated_at
   if(!timestamp(version))return invalid('Нет корректного времени изменения')
   if(previous&&s.rows.has(key)){canonical(previous.rows.get(key)?.raw);canonical(r)}
   put(s,{kind,key,index:i+1,id:String(r.id),at:version,raw:r,change:'new',conflict:false})
  })
 }
 if(!count&&!previous)throw Error('В файле нет записей для проверки.')
 return s
}
// Plan overlapping reads against a fixed upper bound, independent of paging and entity ordering.
// This is a proposed window, not a committed synchronization checkpoint.
export function incrementalReads(account:number,previousStart:number,nextStart:number){
 if(!integer(account)||!timestamp(previousStart)||!timestamp(nextStart)||previousStart>nextStart)throw Error('Неверный период сравнения.')
 const from=Math.max(0,previousStart-300)
 return (['contacts','leads','tasks'] as const).map(kind=>({account,kind,from,to:nextStart,
  path:'/api/v4/'+kind+'?filter[updated_at][from]='+from+'&filter[updated_at][to]='+nextStart+'&limit=250'+(kind==='leads'?'&with=contacts,loss_reason':'')}))
}

export function changesBetween(before:Raw,after:Raw){
 const fields:Record<string,string>={name:'название',text:'текст',responsible_user_id:'ответственный',pipeline_id:'воронка',
  status_id:'этап',is_completed:'выполнение',complete_till:'срок',custom_fields_values:'поля',_embedded:'связи или теги',
  entity_id:'привязка',price:'сумма',is_deleted:'удаление'}
 return Object.keys(fields).filter(k=>canonical(before[k])!==canonical(after[k])).map(k=>fields[k])
}
