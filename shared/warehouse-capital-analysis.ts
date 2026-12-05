import type {WarehouseCapitalRow,CapitalRiskState,CapitalTurnoverRow} from './warehouse-capital-types.ts'
export const capitalRiskLabels:Record<CapitalRiskState,string>={idle:'Залежавшиеся варианты',slow:'Медленный отток',excess:'Потенциальный избыток',new:'Новое наличие',replenished:'Пополнялись без подтверждённых продаж',other:'Прочие запасы',unknown:'История не подтверждена'}
export const capitalRiskOrder:CapitalRiskState[]=['idle','slow','excess','replenished','new','other','unknown']
export const capitalHistoryNote='Оценка по точному варианту в рамках склада и бутика вместе. Суммы относятся только к текущему свободному запасу. Залежавшиеся: положительный остаток на начало периода и на конец каждого дня по согласованному журналу движений, нет зарегистрированных выдач, продаж и внешних пополнений. Медленные/избыточные: предварительные сигналы при свободном запасе не менее 3/2 верхних оценок оттока за период. Верхняя оценка складывает журнал отправок, движения продаж и строки отправленных заказов (возможны повторы), чтобы не завышать риск. Согласованные перемещения не сбрасывают историю. Непривязанные операции ограничивают оценку модели только при совпадении сохранённого ID и названия с каталогом; операции без подтверждённой модели блокируют оценку всех. Средний остаток — среднее физических остатков на конец завершённых дней, обе точки вместе; это не финансовая оборачиваемость. Это не возраст отдельных единиц, не убыток и не бухгалтерская стоимость закупок.'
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
 const idle=groups.idle,attentionCost=groups.slow.cost+groups.excess.cost,unknownCost=groups.unknown.cost
 return {wholesaleQty,wholesaleValue,knownCapital,freeCost,reservedCost,groups,idle,attentionCost,unknownCost,otherCost:Math.max(0,freeCost-idle.cost-attentionCost-unknownCost)}
}

export const turnoverNote='Оборачиваемость в штуках по зарегистрированным складским выдачам: выдачи за вычетом отмен / средний физический остаток на конец дня. Возвраты влияют на остатки, но не вычитаются из выдач; замены входят в отток. Розница и опт, склад и бутик вместе. Включены варианты в наличии и с движением/отправками за период, в том числе распроданные. Проверяется соответствие отправок движениям и строкам отправленных заказов. Неподтверждённые варианты не включаются в расчёт подтверждённой части. Это операционная, не финансовая оборачиваемость; коэффициент не рассчитывается при нулевом среднем остатке.'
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
