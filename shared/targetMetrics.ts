export const metricKeys=['budgetKzt','budgetUsd','impressions','allClicks','linkClicks','whatsapp'] as const
export type MetricKey=typeof metricKeys[number]
export type Metrics=Record<MetricKey,number|null>
export const campaigns=['messages','traffic','wholesale'] as const
export type Campaign=typeof campaigns[number]
export const campaignLabel=(type:string)=>type==='messages'?'Розница · обычный таргет':type==='traffic'?'Розница · переход':type==='wholesale'?'Оптовка':type
export type Daily=Metrics&{date:string;revision:number}
export const blankMetrics=():Metrics=>({budgetKzt:null,budgetUsd:null,impressions:null,allClicks:null,linkClicks:null,whatsapp:null})
const ratio=(n:number|null,d:number|null,m=1)=>n===null||d===null||d===0?null:n/d*m
export function indicators(m:Metrics){
 return {cpm:ratio(m.budgetKzt,m.impressions,10),ctr:ratio(m.linkClicks,m.impressions,100),cpc:ratio(m.budgetKzt,m.linkClicks,0.01),cpl:ratio(m.budgetKzt,m.whatsapp,0.01)}
}
export function summarize(rows:Metrics[]){
 const entered=rows.filter(r=>metricKeys.some(k=>r[k]!==null))
 const sums=blankMetrics(),missing={} as Record<MetricKey,number>
 for(const k of metricKeys){
  const values=entered.map(r=>r[k]).filter((v):v is number=>v!==null)
  sums[k]=values.length?values.reduce((a,b)=>a+b,0):null
  missing[k]=entered.length-values.length
 }
 const paired={...sums}
 for(const k of metricKeys)if(missing[k])paired[k]=null
 return {sums,missing,indicators:indicators(paired),entered:entered.length}
}
export function validDate(date:string){
 return /^\d{4}-\d{2}-\d{2}$/.test(date)&&Number.isFinite(Date.parse(date+'T00:00:00Z'))&&new Date(date+'T00:00:00Z').toISOString().slice(0,10)===date
}
export function monthDates(month:string){
 if(!/^\d{4}-\d{2}$/.test(month)||!validDate(month+'-01'))throw Error('Выберите корректный месяц.')
 const [y,m]=month.split('-').map(Number)
 const count=new Date(Date.UTC(y,m,0)).getUTCDate()
 return Array.from({length:count},(_,i)=>month+'-'+String(i+1).padStart(2,'0'))
}
export function validateMetrics(value:unknown):Metrics{
 if(!value||typeof value!=='object')throw Error('Нет показателей.')
 const input=value as Record<string,unknown>,out=blankMetrics()
 for(const k of metricKeys){
  const v=input[k]
  if(v!==null&&(typeof v!=='number'||!Number.isSafeInteger(v)||v<0||v>1e12))throw Error('Введите неотрицательные числа или оставьте поле пустым.')
  out[k]=v as number|null
 }
 if(out.allClicks!==null&&out.linkClicks!==null&&out.linkClicks>out.allClicks)throw Error('Кликов по ссылке не может быть больше всех кликов.')
 return out
}
