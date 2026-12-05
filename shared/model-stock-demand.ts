import type {TrendRow,TrendQuality} from './warehouse-model-trends.ts'
export type ModelStockDemand={ordered:number;fallback:number;matchedByName:number;unassigned:number;complete:boolean}
export type StockDemandInput={productId:number|null;product:string;variantId:number;active:number;free:number|null;risk:string;stockRows:number;activeReserved:number;issued:number}
export function buildModelDemand(rows:TrendRow[],quality:TrendQuality,stock:{productId:number|null;product:string}[],source:string){
 const byName=new Map<string,Set<string>>(),keys=new Set<string>()
 for(const s of stock){if(s.productId===null)continue;const key='product:'+s.productId;keys.add(key);const ids=byName.get(s.product)||new Set<string>();ids.add(key);byName.set(s.product,ids)}
 const out:Record<string,ModelStockDemand>={}
 for(const k of keys)out[k]={ordered:0,fallback:0,matchedByName:0,unassigned:0,complete:true}
 let unresolved=0
 for(const r of rows){if(source!=='all'&&r.source!==source)continue;let key=r.productKey||'name:'+r.product;let byNameMatch=false
  if(!key.startsWith('product:')){const ids=byName.get(r.product);if(ids?.size===1){key=[...ids][0];byNameMatch=true}else{unresolved+=r.sold;continue}}
  if(!out[key])continue
  const d=out[key];d.ordered+=r.sold;d.fallback+=r.fallbackQuantity??0;if(byNameMatch)d.matchedByName+=r.sold
 }
 for(const d of Object.values(out)){d.complete=quality.fallbackOrders===0&&quality.missingOrders===0&&d.fallback===0&&d.matchedByName===0&&unresolved===0;d.unassigned=unresolved}
 return out
}
export function modelDemandEstimate(rows:StockDemandInput[],d:ModelStockDemand|undefined,days=30){
 if(!d||days<=0||!Number.isFinite(days))return null
 const active=rows.filter(r=>r.active)
 const recorded=active.filter(r=>r.free!==null&&r.free>=0)
 const free=recorded.reduce((n,r)=>n+r.free!,0)
 // A missing row with no reserve or issue history is an unstocked variant, not evidence of corruption.
 const uncertain=active.some(r=>r.free!==null&&r.free<0||r.free===null&&(r.stockRows>0||r.activeReserved>0||r.issued>0))
 const rate=d.ordered/days
 const daysLeft=recorded.length&&!uncertain&&rate>0?free/rate:null
 const hot=d.ordered>=3&&daysLeft!==null&&(free<3||daysLeft<=7)
 return {ordered:d.ordered,rate,free:recorded.length?free:null,daysLeft,hot,complete:d.complete&&!uncertain,uncertain,matchedByName:d.matchedByName,fallback:d.fallback}
}
