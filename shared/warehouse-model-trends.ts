export type TrendChannel='all'|'retail'|'wholesale'
export type TrendScope='orders'|'shipped'
export type TrendWindow={start:string;end:string}
export type TrendRow={product:string;source:string;category:string;sold:number;returned:number;net:number;pricedQuantity:number;knownRevenue:number}
export type TrendResponse={ok:true;days:30|60|90;current:TrendWindow;previous:TrendWindow;scope:TrendScope;channel:TrendChannel;currentRows:TrendRow[];previousRows:TrendRow[]}
export type TrendChoice={source:string;category:string}
export const trendChannelLabel=(c:TrendChannel)=>c==='retail'?'Розница':c==='wholesale'?'Опт':'Все продажи'
export const trendScopeLabel=(s:TrendScope)=>s==='orders'?'Оформленные заказы':'Отправленные заказы'
export const trendNote='Сравниваются два равных завершённых периода по текущему составу заказов. Возвраты учитываются до конца соответствующего периода. Поздние обмены и изменения заказа могут менять историю. Стоимость по сохранённым ценам позиций, не оплата и не прибыль. Ноль означает отсутствие записей в выборке, а не отсутствие спроса. Названия моделей берутся из заказов; переименования могут разделять одну модель.'
export type TrendTotals={sold:number;returned:number;net:number;priced:number;revenue:number}
const empty=():TrendTotals=>({sold:0,returned:0,net:0,priced:0,revenue:0})
function add(t:TrendTotals,r:TrendRow){t.sold+=r.sold;t.returned+=r.returned;t.net+=r.net;t.priced+=r.pricedQuantity;t.revenue+=r.knownRevenue}
export const changePercent=(current:number,previous:number)=>previous>0?(current-previous)/previous*100:null
export const trendStatus=(c:number,p:number)=>p===0?(c>0?'Появились в выборке':'Нет реализации'):c===0?'Нет реализации в текущем периоде':c>p?'Рост':c<p?'Снижение':'Без изменений'
export function modelTrends(data:TrendResponse,choice:TrendChoice){
 const map=new Map<string,{name:string;current:TrendTotals;previous:TrendTotals}>()
 const current=empty(),previous=empty()
 for(const side of ['current','previous'] as const){
   for(const row of data[side==='current'?'currentRows':'previousRows']){
     if((choice.source!=='all'&&row.source!==choice.source)||(choice.category!=='all'&&row.category!==choice.category))continue
     const m=map.get(row.product)||{name:row.product,current:empty(),previous:empty()}
     add(m[side],row);add(side==='current'?current:previous,row);map.set(row.product,m)
   }
 }
 const models=[...map.values()].map(m=>({...m,delta:m.current.net-m.previous.net,percent:changePercent(m.current.net,m.previous.net),status:trendStatus(m.current.net,m.previous.net)})).sort((a,b)=>b.current.net-a.current.net||b.previous.net-a.previous.net||a.name.localeCompare(b.name,'ru'))
 return {current,previous,models,delta:current.net-previous.net,percent:changePercent(current.net,previous.net),up:models.filter(m=>m.delta>0).length,down:models.filter(m=>m.delta<0).length}
}
