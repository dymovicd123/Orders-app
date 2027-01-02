import {newPipeline,validatePipelines,type Pipeline,type PipelineStage} from './crm-pipeline.ts'
import type {CrmStage} from './crm.ts'

// Temporary IDs are stable within a preview. No settings are written.
export function draftPipeline(current:Pipeline[],id:string,name:string,source:{id:string;label:string}[]){
 const draft=newPipeline('p_'+Number(id).toString(16).padStart(32,'0'),name)
 const remaining=new Set<CrmStage>(['working','contacted','offer','decision'])
 const open=source.filter(s=>!['142','143'].includes(s.id))
 if(!open.length)return null
 const stages:PipelineStage[]=open.map((s,i)=>{
  const match=draft.stages.find(([key,label])=>remaining.has(key)&&label.toLowerCase()===s.label.toLowerCase())
  const key:CrmStage=i===0?'new':match?.[0]??`s_${Number(id).toString(16).padStart(16,'0')}${Number(s.id).toString(16).padStart(16,'0')}`
  remaining.delete(key)
  return [key,s.label]
 })
 for(const [key,label] of draft.stages){
  if(remaining.has(key)){
   stages.push([key,open.some(s=>s.label.toLowerCase()===label.toLowerCase())?label+' (CRM)':label])
   draft.hidden.push(key)
  }
  if(key==='won'||key==='lost')stages.push([key,source.find(s=>s.id===(key==='won'?'142':'143'))?.label||label])
 }
 draft.stages=stages
 return validatePipelines([...current,draft],current)?.at(-1)??null
}
