export type TrendChannel='all'|'retail'|'wholesale'
export type TrendScope='orders'|'shipped'
export type TrendWindow={start:string;end:string}
export type TrendQuality={originalOrders:number;fallbackOrders:number;missingOrders:number;retainedOrders:number}
export type TrendRow={fallbackQuantity?:number;productKey?:string;product:string;source:string;category:string;sold:number;returned:number;net:number;pricedQuantity:number;knownRevenue:number}
export type TrendResponse={ok:true;days:30|60|90;current:TrendWindow;previous:TrendWindow;scope:TrendScope;channel:TrendChannel;currentRows:TrendRow[];previousRows:TrendRow[];currentQuality?:TrendQuality;previousQuality?:TrendQuality}
export type TrendChoice={source:string;category:string}
export const trendChannelLabel=(c:TrendChannel)=>c==='retail'?'Розница':c==='wholesale'?'Опт':'Все продажи'
export const trendScopeLabel=(s:TrendScope)=>s==='orders'?'Оформленные заказы':'Отправленные заказы'
export const trendNote='Заказанные единицы по дате заказа, независимо от оплаты и отправки. Используется подтверждённый исходный состав из журнала создания; при отсутствии записи — текущий состав с отдельной отметкой. Удалённые и отменённые заказы исключены. Возвраты по фактической модели показаны отдельно до конца периода; архив без детализации возвратов не восстановлен. При отсутствии состава процент изменения не рассчитывается. Отсутствие заказов не доказывает отсутствие спроса. Стоимость заказов — не оплата и не прибыль.'
export const trendQualityText=(q:TrendQuality|undefined)=>q?'Исходный состав: '+q.originalOrders+' · текущий состав: '+q.fallbackOrders+' · без состава: '+q.missingOrders+' · архив без исходных строк возвратов: '+q.retainedOrders:'Качество истории не определено'
export type TrendTotals={sold:number;returned:number;net:number;priced:number;revenue:number;fallback:number}
const empty=():TrendTotals=>({sold:0,returned:0,net:0,priced:0,revenue:0,fallback:0})
function add(t:TrendTotals,r:TrendRow){t.sold+=r.sold;t.returned+=r.returned;t.net+=r.net;t.priced+=r.pricedQuantity;t.revenue+=r.knownRevenue;t.fallback+=r.fallbackQuantity??0}
export const changePercent=(current:number,previous:number)=>previous>0?(current-previous)/previous*100:null
export const trendStatus=(c:number,p:number)=>p===0?(c>0?'Появились в выборке':'Нет заказов'):c===0?'Нет заказов в текущем периоде':c>p?'Рост':c<p?'Снижение':'Без изменений'
export function modelTrends(data:TrendResponse,choice:TrendChoice){
 const map=new Map<string,{key:string;name:string;current:TrendTotals;previous:TrendTotals}>()
 const current=empty(),previous=empty()
 for(const side of ['current','previous'] as const){
   for(const row of data[side==='current'?'currentRows':'previousRows']){
     if((choice.source!=='all'&&row.source!==choice.source)||(choice.category!=='all'&&row.category!==choice.category))continue
     const key=row.productKey||'name:'+row.product
     const m=map.get(key)||{key,name:row.product,current:empty(),previous:empty()}
     add(m[side],row);add(side==='current'?current:previous,row);map.set(key,m)
   }
 }
 const missing=(data.currentQuality?.missingOrders??0)+(data.previousQuality?.missingOrders??0)>0
 const models=[...map.values()].map(m=>({...m,delta:m.current.sold-m.previous.sold,percent:missing?null:changePercent(m.current.sold,m.previous.sold),status:m.current.sold===0&&m.previous.sold===0&&(m.current.returned>0||m.previous.returned>0)?'Только возвраты':trendStatus(m.current.sold,m.previous.sold)})).sort((a,b)=>b.current.sold-a.current.sold||b.previous.sold-a.previous.sold||a.name.localeCompare(b.name,'ru'))
 return {current,previous,models,delta:current.sold-previous.sold,percent:missing?null:changePercent(current.sold,previous.sold),missing,up:models.filter(m=>m.delta>0).length,down:models.filter(m=>m.delta<0).length}
}
