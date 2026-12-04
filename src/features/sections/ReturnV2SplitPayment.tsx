export type SplitMoneyDraft={method:string;amount:number}|null
export function validSplit(total:number,primary:string,split:SplitMoneyDraft){
 return !split||(total>1&&Number.isSafeInteger(split.amount)&&split.amount>0&&split.amount<total&&Boolean(split.method.trim())&&split.method.trim().toUpperCase()!==primary.trim().toUpperCase())
}
export function splitMoneyParts(total:number,primary:string,split:SplitMoneyDraft){
 return total>0&&split?[{method:primary,amount:total-split.amount},{method:split.method,amount:split.amount}]:undefined
}
export function ReturnV2SplitPayment({total,split,onChange,disabled,formatMoney,SmartPickerInput,paymentMethods}:{total:number;split:SplitMoneyDraft;onChange:(v:SplitMoneyDraft)=>void;disabled:boolean;formatMoney:(n:number)=>string;SmartPickerInput:any;paymentMethods:any[]}){
 if(total<=0)return null
 return <div className="mini-item" style={{marginTop:8}}>
  {!split?<button type="button" className="secondary compact" disabled={disabled||total<2} onClick={()=>onChange({method:'',amount:0})}>+ Добавить ещё способ оплаты</button>:<>
   <div className="subgrid order-payment-grid">
    <label><span>Второй способ</span><SmartPickerInput value={split.method} strictOptions options={paymentMethods} disabled={disabled} onChange={(method:string)=>onChange({...split,method})} placeholder="Выберите способ"/></label>
    <label><span>Сумма вторым способом, ₸</span><input type="number" min={1} max={Math.max(1,total-1)} step={1} value={split.amount||''} disabled={disabled} onChange={e=>onChange({...split,amount:Number(e.target.value)})}/></label>
   </div>
   <div className="actions" style={{justifyContent:'space-between'}}>
    <span>Первым способом: <strong>{formatMoney(Math.max(0,total-split.amount))} ₸</strong></span>
    <button type="button" className="secondary compact" disabled={disabled} onClick={()=>onChange(null)}>Убрать второй способ</button>
   </div>
  </>}
 </div>
}
