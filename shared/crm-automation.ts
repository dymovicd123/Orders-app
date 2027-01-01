import type {CrmOwner,CrmStage} from './crm.ts'

export type Rules={
 mode:'manual'|'round'|'load'
 members:number[]
 schedule:boolean
 accounts:string[]
 managerMinutes:number
 adminMinutes:number
 tasks:{stage:CrmStage;title:string;days:number}[]
}
export type Automation={
 pipelineId:string
 revision:number
 rules:Rules
 managers:CrmOwner[]
 accounts:{id:string;name:string;otherPipeline:string|null}[]
}
export const defaultRules=():Rules=>({mode:'manual',members:[],schedule:false,accounts:[],managerMinutes:0,adminMinutes:0,tasks:[]})
