export type FeePayment={method:string;amount:number}
export type FeeLine={method:string;amount:number;rate:number|null;fee:number|null;vatExcluded:boolean}
export type FeeEstimate={lines:FeeLine[];commission:number;unknownPaymentAmount:number;vatExcluded:boolean;taxBase:number;taxRate:number;tax:number}
const round=(v:number)=>Math.round(v*100)/100
export function estimateBusinessFees(payments:FeePayment[],sales:number):FeeEstimate{
 const totals=new Map<string,number>()
 for(const p of payments){const key=String(p.method||'Не указан').trim().toUpperCase().replace(/\s+/g,' ');totals.set(key,(totals.get(key)||0)+p.amount)}
 const lines:FeeLine[]=[...totals].sort((a,b)=>a[0].localeCompare(b[0],'ru')).map(([method,amount])=>{
  const credit=['КРЕДИТ','KASPI КРЕДИТ','КАСПИ КРЕДИТ','RED','KASPI RED','КАСПИ RED','РЕД','КАСПИ РЕД','KASPI РЕД'].includes(method)
  const installment=['РАССРОЧКА','KASPI РАССРОЧКА','КАСПИ РАССРОЧКА'].includes(method)
  const pay=['KASPI PAY','KASPI PAY СЧЁТ','KASPI PAY СЧЕТ','КАСПИ ПЭЙ','КАСПИ PAY'].includes(method)
  const exempt=['НАЛИЧКА','НАЛИЧНЫЕ','KASPI ПЕРЕВОД','ХАЛЫК ПЕРЕВОД'].includes(method)
  const rate=credit?6.4:installment?13:pay?1:exempt?0:null
  return {method,amount,rate,fee:rate===null?null:round(amount*rate/100),vatExcluded:credit}
 })
 const taxBase=Math.max(0,sales)
 return {lines,commission:round(lines.reduce((s,r)=>s+(r.fee??0),0)),unknownPaymentAmount:lines.filter(r=>r.rate===null).reduce((s,r)=>s+Math.abs(r.amount),0),vatExcluded:lines.some(r=>r.vatExcluded&&r.amount!==0),taxBase,taxRate:3,tax:round(taxBase*0.03)}
}
