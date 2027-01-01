export type DealField=[string,string]
export type DealDetails={tags:string[];fields:DealField[]}
export const emptyDetails=():DealDetails=>({tags:[],fields:[]})
export const tagKey=(value:string)=>value.trim().replace(/^#+/,'').trim().toLowerCase()
const valid=(v:unknown,max:number):v is string=>typeof v==='string'&&v.trim().length<=max&&!/[\x00-\x1F\x7F]/.test(v)
export function parseDetails(value:unknown):DealDetails|string{
 if(!value||typeof value!=='object'||!('tags' in value)||!Array.isArray(value.tags)||!('fields' in value)||!Array.isArray(value.fields))return 'Проверьте теги и поля сделки.'
 const tags=new Map<string,string>(),fields:DealField[]=[],names=new Set<string>()
 for(const raw of value.tags){
  if(!valid(raw,32)||raw.includes(','))return 'Тег должен быть не длиннее 32 символов и без запятых.'
  const tag=raw.trim().replace(/^#+/,'').trim()
  if(tag&&!tags.has(tagKey(tag)))tags.set(tagKey(tag),tag)
 }
 if(tags.size>16)return 'В сделке можно указать до 16 тегов.'
 for(const row of value.fields){
  if(!Array.isArray(row)||row.length!==2||!valid(row[0],48)||!valid(row[1],250))return 'Проверьте название и значение поля.'
  const name=row[0].trim(),content=row[1].trim()
  if(!name&&!content)continue
  if(!name)return 'Укажите название дополнительного поля.'
  if(names.has(name.toLowerCase()))return 'Повторяется поле «'+name+'».'
  names.add(name.toLowerCase());fields.push([name,content])
 }
 if(fields.length>16)return 'В сделке можно добавить до 16 полей.'
 return {tags:[...tags.values()],fields}
}
export function searchableDetails(details?:DealDetails){
 return details?[...details.tags,...details.fields.flat()]:[]
}

export type OpenMatch={id:string;name:string;pipelineId:string;stage:import('./crm.ts').CrmStage;subject:string}
