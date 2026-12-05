export type TrendChannel='all'|'retail'|'wholesale'
export type TrendScope='orders'|'shipped'
export type TrendWindow={start:string;end:string}
export type TrendQuality={originalOrders:number;fallbackOrders:number;missingOrders:number;retainedOrders:number}
export type TrendRow={fallbackQuantity?:number;productKey?:string;product:string;source:string;category:string;sold:number;returned:number;net:number;pricedQuantity:number;knownRevenue:number}
export type TrendResponse={ok:true;comparison?:'calendar'|'rolling';days:30|60|90;current:TrendWindow;previous:TrendWindow;scope:TrendScope;channel:TrendChannel;currentRows:TrendRow[];previousRows:TrendRow[];currentQuality?:TrendQuality;previousQuality?:TrendQuality}
export type TrendChoice={source:string;category:string}
export const trendChannelLabel=(c:TrendChannel)=>c==='retail'?'Розница':c==='wholesale'?'Опт':'Все продажи'
export const trendScopeLabel=(s:TrendScope)=>s==='orders'?'Оформленные заказы':'Отправленные заказы'
export const trendNote='Сравнение по дате заказа, независимо от отправки. Возвраты показаны отдельно. Отсутствие товара может влиять на количество заказов.'
export const trendQualityText=(q:TrendQuality|undefined)=>q?'Заказов: '+(q.originalOrders+q.fallbackOrders+q.missingOrders)+(q.fallbackOrders?' · по сохранённому составу: '+q.fallbackOrders:'')+(q.missingOrders?' · без товаров: '+q.missingOrders:'')+(q.retainedOrders?' · архивных: '+q.retainedOrders:''):'Нет сведений о полноте истории'
export type TrendTotals={sold:number;returned:number;net:number;priced:number;revenue:number;fallback:number}
const empty=():TrendTotals=>({sold:0,returned:0,net:0,priced:0,revenue:0,fallback:0})
function add(t:TrendTotals,r:TrendRow){t.sold+=r.sold;t.returned+=r.returned;t.net+=r.net;t.priced+=r.pricedQuantity;t.revenue+=r.knownRevenue;t.fallback+=r.fallbackQuantity??0}
export function calendarTrendWindows(now:Date,month:string){
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Almaty',year:'numeric',month:'2-digit',day:'2-digit'}).format(now)
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)||month>today.slice(0,7))throw Error('Некорректный месяц сравнения.')
 const [y,m]=month.split('-').map(Number),iso=(n:number)=>new Date(n).toISOString().slice(0,10)
 const start=Date.UTC(y,m-1,1),prior=Date.UTC(y,m-2,1),last=Date.UTC(y,m,0),priorLast=start-86400000
 const currentEnd=month===today.slice(0,7)?Date.parse(today+'T00:00:00Z'):last
 const previousEnd=month===today.slice(0,7)?Math.min(priorLast,prior+(currentEnd-start)):priorLast
 return {current:{start:iso(start),end:iso(currentEnd)},previous:{start:iso(prior),end:iso(previousEnd)}}
}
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
