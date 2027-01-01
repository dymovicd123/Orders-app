import {crmStages,type CrmStage,type CrmLead} from './crm.ts'

export type PipelineStage=[CrmStage,string]
export type Pipeline={
 id:string; name:string; stages:PipelineStage[]; colors:Record<string,string>
 hidden:CrmStage[]; archived:boolean
}
export type PipelineConfig={revision:number; pipelines:Pipeline[]}
export const newPipeline=(id='default',name='Продажи'):Pipeline=>({
 id,name,stages:crmStages.map(([key,label])=>[key,label]),colors:{},hidden:[],archived:false
})
export const defaultPipeline=():PipelineConfig=>({revision:1,pipelines:[newPipeline()]})
export const pipelineFor=(cfg:PipelineConfig,id?:string)=>cfg.pipelines.find(p=>p.id===id)??cfg.pipelines[0]
export const pipelineLabel=(stages:PipelineStage[],id:CrmStage)=>stages.find(s=>s[0]===id)?.[1]||'Этап недоступен'
export const stageColor=(p:Pipeline,id:CrmStage)=>p.colors[id]??({
 new:'#3398db',working:'#6374d6',contacted:'#169d92',offer:'#c18a26',decision:'#ae70d3',won:'#209661',lost:'#d56363'
 } as Record<string,string>)[id]??'#6684b8'
export function canPlace(cfg:PipelineConfig,pipelineId:string,stage:CrmStage,previous?:CrmLead){
 const p=cfg.pipelines.find(x=>x.id===pipelineId)
 if(!p||!p.stages.some(([id])=>id===stage))return false
 const same=previous&&(previous.pipelineId??'default')===pipelineId
 if(same&&previous.stage===stage)return true
 return !p.archived&&!p.hidden.includes(stage)
}
const label=(v:unknown)=>typeof v==='string'&&v.trim().length<=48&&!/[\u0000-\u001f\u007f]/.test(v)?v.trim():''
const key=(s:string)=>s.toLocaleLowerCase('ru-RU')
const custom=/^s_[a-f0-9]{32}$/
export function validatePipeline(value:unknown):PipelineStage[]|null{
 if(!Array.isArray(value)||value.length<crmStages.length||value.length>40)return null
 const result:PipelineStage[]=[],ids=new Set<string>(),labels=new Set<string>()
 for(const row of value){
  if(!Array.isArray(row)||row.length!==2||typeof row[0]!=='string')return null
  const id=row[0] as CrmStage,name=label(row[1])
  if(!crmStages.some(([k])=>k===id)&&!custom.test(id))return null
  if(!name||ids.has(id)||labels.has(key(name)))return null
  ids.add(id);labels.add(key(name));result.push([id,name])
 }
 if(crmStages.some(([id])=>!ids.has(id))||result[0][0]!=='new'||result.at(-2)?.[0]!=='won'||result.at(-1)?.[0]!=='lost')return null
 return result
}
export function validatePipelines(value:unknown,previous?:Pipeline[]):Pipeline[]|null{
 if(!Array.isArray(value)||!value.length||value.length>16)return null
 const pipelines:Pipeline[]=[],names=new Set<string>(),customIds=new Set<string>()
 for(const raw of value){
  const name=label(raw?.name),stages=validatePipeline(raw?.stages)
  if(!name||!stages||names.has(key(name))||typeof raw.id!=='string'||typeof raw.archived!=='boolean')return null
  if(!pipelines.length?(raw.id!=='default'||raw.archived):!/^p_[a-f0-9]{32}$/.test(raw.id))return null
  if(pipelines.some(p=>p.id===raw.id)||!Array.isArray(raw.hidden)||!raw.colors||typeof raw.colors!=='object'||Array.isArray(raw.colors))return null
  const colors:Record<string,string>={},hidden:CrmStage[]=[]
  for(const [id] of stages){
   if(custom.test(id)){if(customIds.has(id))return null;customIds.add(id)}
   if(raw.hidden.includes(id)){
    if(['new','won','lost'].includes(id))return null
    hidden.push(id)
   }
   if(Object.hasOwn(raw.colors,id)){
    const color=raw.colors[id]
    if(typeof color!=='string'||!/^#[\da-f]{6}$/i.test(color))return null
    colors[id]=color
   }
  }
  if(hidden.length!==raw.hidden.length||Object.keys(raw.colors).length!==Object.keys(colors).length)return null
  names.add(key(name));pipelines.push({id:raw.id,name,stages,hidden,colors,archived:raw.archived})
 }
 // IDs survive edits and archiving, so historical events always resolve.
 for(const old of previous??[]){
  const next=pipelines.find(p=>p.id===old.id)
  if(!next||old.stages.some(([id])=>!next.stages.some(([k])=>id===k)))return null
 }
 return pipelines
}
export function configUpdate(current:PipelineConfig,b:Record<string,unknown>){
 const list=b.pipelines??[{...current.pipelines[0],stages:b.stages},...current.pipelines.slice(1)]
 const pipelines=validatePipelines(list,current.pipelines)
 return pipelines?{revision:current.revision+Number(JSON.stringify(pipelines)!==JSON.stringify(current.pipelines)),pipelines}:null
}
