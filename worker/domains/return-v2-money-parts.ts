import {normalizeMoneyParts,moneyMethodsSummary,type MoneyPart} from './return-exchange-payment-channels.ts'
export function v2MoneyParts(raw:unknown,total:number,method:unknown):MoneyPart[]{
 if(raw!==undefined&&!Array.isArray(raw))throw new Error('Некорректные способы оплаты.')
 const parts=normalizeMoneyParts(raw,total,method)
 if(parts.some(p=>p.method.includes(' + ')||p.method.length>100))throw new Error('Выберите отдельные способы оплаты.')
 return parts
}
export {moneyMethodsSummary}
export function v2MoneyEvidenceSql(key:string,order:string,ret:string,total:string,summary:string,recovery=false){
 const sign=recovery?'':'-'
 const type=recovery?'refund_reversal':'order_refund'
 return `EXISTS(SELECT 1 FROM financial_events fe
  WHERE fe.event_key IN ((${key}),(${key})||':2') AND fe.order_id=${order}
    AND fe.source_type='return' AND fe.source_id=${ret} AND fe.event_type='${type}'
    ${recovery?"AND fe.related_type='order_refund'":''}
  GROUP BY fe.order_id,fe.source_id
  HAVING SUM(${sign}fe.amount_delta)=${total} AND MIN(${sign}fe.amount_delta)>0
    AND COUNT(*)=CASE WHEN instr(${summary},' + ')>0 THEN 2 ELSE 1 END
    AND MAX(CASE WHEN fe.event_key=(${key}) THEN fe.payment_method END)||
        COALESCE(' + '||MAX(CASE WHEN fe.event_key=(${key})||':2' THEN fe.payment_method END),'')=${summary})`
}
export function v2CashPart(parts:MoneyPart[]){
 return parts.filter(p=>['НАЛИЧКА','НАЛИЧНЫЕ','CASH'].includes(p.method.toUpperCase())||p.method.toUpperCase().includes('НАЛИЧ')).reduce((sum,p)=>sum+p.amount,0)
}
