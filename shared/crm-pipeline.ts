import {crmStages,type CrmStage} from './crm.ts'
export type PipelineStage=[CrmStage,string]
export type PipelineConfig={revision:number;stages:PipelineStage[]}
export const defaultPipeline=():PipelineConfig=>({revision:1,stages:crmStages.map(([id,label])=>[id,label])})
export function validatePipeline(value:unknown):PipelineStage[]|null{
 if(!Array.isArray(value)||value.length!==crmStages.length)return null
 const result:PipelineStage[]=[],ids=new Set<string>(),labels=new Set<string>()
 for(const row of value){
  if(!Array.isArray(row)||row.length!==2||typeof row[0]!=='string'||typeof row[1]!=='string'||!crmStages.some(([id])=>id===row[0]))return null
  const id=row[0] as CrmStage,label=row[1].trim(),key=label.toLocaleLowerCase('ru-RU')
  if(!label||label.length>48||/[\u0000-\u001f\u007f]/.test(label)||ids.has(id)||labels.has(key))return null
  ids.add(id);labels.add(key);result.push([id,label])
 }
 if(result[0][0]!=='new'||result[5][0]!=='won'||result[6][0]!=='lost')return null
 return result
}
export const pipelineLabel=(stages:PipelineStage[],id:CrmStage)=>stages.find(s=>s[0]===id)?.[1]||id
