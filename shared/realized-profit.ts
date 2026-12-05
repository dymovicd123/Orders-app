import type {MarginBasis,MarginPart,PerformanceModel,PerformanceSnapshot,ProfitVariant,RealizationQuality} from './business-performance.ts'
export type ProfitIdentity={orderId:number;itemId:number;channel:string;modelKey:string;name:string;variantKey:string;material:string;length:string;gender:string;category:string;color:string;size:string}
export type RealizedEntry={identity:ProfitIdentity;date:string;quantity:number;revenue:number;cost:number|null;basis:MarginBasis;kind:'sale'|'return'|'exchange'|'receipt'|'cancellation'}
export const moneyValid=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0
const empty=():MarginPart=>({quantity:0,revenue:0,cost:0,profit:0,margin:null})
const finish=(p:MarginPart)=>({...p,profit:p.revenue-p.cost,margin:p.revenue>0?(p.revenue-p.cost)/p.revenue*100:null})
export function summarizeRealized(entries:RealizedEntry[],quality:RealizationQuality,start:string,end:string):Pick<PerformanceSnapshot,'orderCount'|'orderRevenue'|'unallocatedOrders'|'unallocatedRevenue'|'unknownQuantity'|'unknownRevenue'|'historical'|'retailHistorical'|'estimated'|'models'|'variants'|'realization'>{
 const historical=empty(),retailHistorical=empty(),estimated=empty(),models=new Map<string,PerformanceModel>(),variants=new Map<string,ProfitVariant>(),orders=new Set<number>()
 let orderRevenue=0,unknownRevenue=0,unknownQuantity=0
 for(const e of entries){
  if(e.date<start||e.date>end)continue
  const x=e.identity,known=e.cost!==null,basis=known?e.basis:'unknown'
  if(!Number.isSafeInteger(e.quantity)||!Number.isSafeInteger(e.revenue)||(e.cost!==null&&!Number.isSafeInteger(e.cost)))throw Error('Некорректная сумма реализации.')
  orders.add(x.orderId);orderRevenue+=e.revenue
  const k=JSON.stringify([x.modelKey,x.channel,basis]),vkey=JSON.stringify([x.modelKey,x.variantKey,x.channel,basis])
  const model=models.get(k)||{name:x.name,channel:x.channel,basis,quantity:0,revenue:0,cost:known?0:null,profit:null,margin:null}
  const variant=variants.get(vkey)||{modelKey:x.modelKey,name:x.name,variantKey:x.variantKey,material:x.material,length:x.length,gender:x.gender,category:x.category,color:x.color,size:x.size,channel:x.channel,basis,quantity:0,revenue:0,cost:known?0:null,profit:null,margin:null,unknownQuantity:0}
  model.quantity+=e.quantity;model.revenue+=e.revenue;variant.quantity+=e.quantity;variant.revenue+=e.revenue
  if(known){
   const p=basis==='estimate'?estimated:x.channel==='wholesale'?historical:retailHistorical
   p.quantity+=e.quantity;p.revenue+=e.revenue;p.cost+=e.cost!
   model.cost=model.cost!+e.cost!;variant.cost=variant.cost!+e.cost!
  }else{unknownRevenue+=e.revenue;unknownQuantity+=Math.max(1,Math.abs(e.quantity));variant.unknownQuantity+=Math.max(1,Math.abs(e.quantity));quality.unknownEvents++}
  if(basis==='estimate')quality.estimatedEvents++
  if(e.kind==='return'||e.kind==='exchange')quality.returnsAmount-=e.revenue
  if(e.kind==='receipt')quality.restoredCost-=e.cost??0
  models.set(k,model);variants.set(vkey,variant)
 }
 const finalize=<T extends PerformanceModel>(v:T):T=>({...v,profit:v.cost===null?null:v.revenue-v.cost,margin:v.cost===null||v.revenue<=0?null:(v.revenue-v.cost)/v.revenue*100})
 return {orderCount:orders.size,orderRevenue,unallocatedOrders:quality.unresolvedOrders,unallocatedRevenue:0,unknownQuantity,unknownRevenue,historical:finish(historical),retailHistorical:finish(retailHistorical),estimated:finish(estimated),models:[...models.values()].map(finalize).sort((a,b)=>b.revenue-a.revenue),variants:[...variants.values()].map(finalize),realization:quality}
}
export type ProfitGroup={key:string;name:string;rows:ProfitVariant[];quantity:number;revenue:number;cost:number|null;knownCost:number;knownProfit:number;profit:number|null;margin:number|null;unknown:boolean;estimated:boolean}
export function profitGroups(rows:ProfitVariant[],key:(r:ProfitVariant)=>string,name:(r:ProfitVariant)=>string):ProfitGroup[]{
 const groups=new Map<string,ProfitGroup>()
 for(const r of rows){
  const k=key(r),g=groups.get(k)||{key:k,name:name(r),rows:[],quantity:0,revenue:0,cost:0,knownCost:0,knownProfit:0,profit:0,margin:null,unknown:false,estimated:false}
  g.rows.push(r);g.quantity+=r.quantity;g.revenue+=r.revenue;g.unknown||=r.cost===null;g.estimated||=r.basis==='estimate'
  if(r.cost!==null){g.knownCost+=r.cost;g.knownProfit+=r.revenue-r.cost}
  groups.set(k,g)
 }
 return [...groups.values()].map(g=>({...g,cost:g.unknown?null:g.knownCost,profit:g.unknown?null:g.knownProfit,margin:g.unknown||g.revenue<=0?null:g.knownProfit/g.revenue*100})).sort((a,b)=>b.revenue-a.revenue||a.name.localeCompare(b.name,'ru'))
}
export function profitGroupEvidence(g:ProfitGroup|undefined,totalRevenue?:number){
 const revenue=totalRevenue??g?.revenue??0,knownRows=g?.rows.filter(r=>r.cost!==null)??[]
 const hasKnown=knownRows.length>0||(!g&&revenue===0)
 const covered=knownRows.reduce((n,r)=>n+r.revenue,0)
 const cost=hasKnown?(g?.knownCost??0):null,profit=hasKnown?(g?.knownProfit??0):null
 const partial=!!g?.unknown||covered!==revenue
 return {revenue,covered,missing:revenue-covered,cost,profit,partial,margin:!partial&&profit!==null&&revenue>0?profit/revenue*100:null}
}
export const profitExecutionKey=(r:ProfitVariant)=>JSON.stringify([r.material,r.length,r.gender,r.category])
export const profitExecutionName=(r:ProfitVariant)=>[r.material,r.length,r.gender,r.category==='adult'?'Взрослые':r.category==='child'?'Детские':r.category].filter(Boolean).join(' · ')||'Исполнение не указано'
