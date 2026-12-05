import type {WarehouseCapitalRow,CapitalRiskState} from './warehouse-capital-types.ts'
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
