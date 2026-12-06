import type {WarehouseCapitalRow,CapitalRiskState,CapitalTurnoverRow} from './warehouse-capital-types.ts'
export const capitalRiskLabels:Record<CapitalRiskState,string>={idle:'Давно без выдач',slow:'Большой запас, мало выдач',excess:'Возможный излишек',new:'Появились в наличии за период',replenished:'Пополнялись, но не выдавались',other:'Остальные запасы',unknown:'Недостаточно данных'}
export const capitalRiskDescriptions:Record<CapitalRiskState,string>={idle:'Были в наличии весь период, без выдач и пополнений.',slow:'Свободный запас — от 3 объёмов расхода за период.',excess:'Свободный запас — от 2 до 3 объёмов расхода за период.',replenished:'Поступали дополнительно, выдач не зафиксировано.',new:'Не были в наличии непрерывно весь период.',other:'Не относятся к указанным группам риска.',unknown:'Истории недостаточно для оценки запасов.'}
export const capitalRiskOrder:CapitalRiskState[]=['idle','slow','excess','replenished','new','other','unknown']
export const capitalHistoryNote='Суммы — стоимость текущих свободных остатков (без резерва) по известной себестоимости, а не выручка или потерянные деньги. История за выбранные дни общая для склада и бутика. Расход оценивается по подтверждённым выдачам и доступным складским операциям; группы большого запаса и возможного излишка не являются прогнозом продаж. Новое наличие не означает, что все единицы закуплены недавно. Если себестоимость не заполнена, такие единицы учитываются в количестве, но не в сумме.'
export function capitalAnalysis(rows:WarehouseCapitalRow[]){
 let wholesaleQty=0,wholesaleValue=0,knownCapital=0,freeCost=0,reservedCost=0
 const groups=Object.fromEntries(capitalRiskOrder.map(state=>[state,{quantity:0,priced:0,cost:0,models:new Set<string>()}])) as Record<CapitalRiskState,{quantity:number;priced:number;cost:number;models:Set<string>}>
 for(const r of rows){
  if(r.wholesalePrice!=null){wholesaleQty+=r.quantity;wholesaleValue+=r.quantity*r.wholesalePrice}
  if(r.costPrice!==null){knownCapital+=r.quantity*r.costPrice;freeCost+=r.free*r.costPrice;reservedCost+=r.reserved*r.costPrice}
  if(r.free<=0)continue
  const g=groups[r.history?.state??'unknown'];g.quantity+=r.free;g.models.add(r.product)
  if(r.costPrice!==null){g.priced+=r.free;g.cost+=r.free*r.costPrice}
 }
 const idle=groups.idle,noSales={quantity:idle.quantity+groups.replenished.quantity,priced:idle.priced+groups.replenished.priced,cost:idle.cost+groups.replenished.cost},attentionCost=groups.slow.cost+groups.excess.cost,unknownCost=groups.unknown.cost
 return {wholesaleQty,wholesaleValue,knownCapital,freeCost,reservedCost,groups,idle,noSales,attentionCost,unknownCost,otherCost:Math.max(0,freeCost-idle.cost-attentionCost-unknownCost)}
}

export function modelsWithoutSales(rows:WarehouseCapitalRow[]){
 const map=new Map<string,{key:string;name:string;ordered:number|null;quantity:number;priced:number;cost:number;agedQuantity:number;agedCost:number}>()
 for(const r of rows){if(r.free<=0||r.productId===null)continue;const key='product:'+r.productId,g=map.get(key)||{key,name:r.product,ordered:r.modelOrdered??null,quantity:0,priced:0,cost:0,agedQuantity:0,agedCost:0};g.quantity+=r.free;if(r.costPrice!==null){g.priced+=r.free;g.cost+=r.free*r.costPrice}if(r.history?.state==='idle'&&r.history.minimum!=null&&r.history.minimum>0&&r.history.additions===0){g.agedQuantity+=r.free;if(r.costPrice!==null)g.agedCost+=r.free*r.costPrice}map.set(key,g)}
 return [...map.values()].filter(r=>r.ordered===0).sort((a,b)=>b.agedCost-a.agedCost||b.cost-a.cost||a.name.localeCompare(b.name,'ru'))
}

export const turnoverNote='Оборачиваемость = выдачи за период / средний физический остаток. Учитываются склад и бутик, розница и опт. При неполной истории или нулевом среднем остатке расчёт недоступен.'
export function capitalTurnover(rows:CapitalTurnoverRow[],category:string){
 const selected=rows.filter(r=>category==='all'||r.category===category)
 type Tot={variants:number;verified:number;unknown:number;average:number;issued:number;depleted:number}
 const empty=():Tot=>({variants:0,verified:0,unknown:0,average:0,issued:0,depleted:0})
 const add=(t:Tot,r:CapitalTurnoverRow)=>{t.variants++;if(r.averageQuantity===null||r.issued===null){t.unknown++;return}t.verified++;t.average+=r.averageQuantity;t.issued+=r.issued;if(r.currentQuantity===0&&r.issued>0)t.depleted++}
 const groups=new Map<string,{name:string;totals:Tot}>(),total=empty()
 for(const r of selected){const key=r.productId===null?'unknown':'p'+r.productId,g=groups.get(key)||{name:r.product,totals:empty()};add(g.totals,r);add(total,r);groups.set(key,g)}
 const ratio=(t:Tot)=>t.verified&&t.average>0?t.issued/t.average:null
 return {...total,ratio:ratio(total),models:[...groups.entries()].map(([key,g])=>({key,name:g.name,...g.totals,ratio:ratio(g.totals)})).sort((a,b)=>b.issued-a.issued||a.name.localeCompare(b.name,'ru'))}
}
