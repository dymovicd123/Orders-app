import {FriendlyNumberInput} from '../../components/inputs/FriendlyNumberInput'

export type SplitMoneyDraft={method:string;amount:number}|null
export function validSplit(total:number,primary:string,split:SplitMoneyDraft){
 return !split||(total>1&&Number.isSafeInteger(split.amount)&&split.amount>0&&split.amount<total&&Boolean(split.method.trim())&&split.method.trim().toUpperCase()!==primary.trim().toUpperCase())
}
export function splitMoneyParts(total:number,primary:string,split:SplitMoneyDraft){
 return total>0&&split?[{method:primary,amount:total-split.amount},{method:split.method,amount:split.amount}]:undefined
}
type RowProps={method:string;amount:number;onMethod:(v:string)=>void;onAmount:(v:number)=>void;max:number;disabled:boolean;amountDisabled?:boolean;index:number;SmartPickerInput:any;paymentMethods:any[]}
export function ReturnV2PaymentRow({method,amount,onMethod,onAmount,max,disabled,amountDisabled,index,SmartPickerInput,paymentMethods}:RowProps){
 return <div className="subgrid order-payment-grid" data-return-payment-row={index}>
  <label><span>Способ оплаты {index}</span><select value={method} disabled={disabled||!paymentMethods.length} onChange={e=>onMethod(e.target.value)}><option value="">Выберите способ</option>{paymentMethods.map(value=><option key={value} value={value}>{value}</option>)}</select></label>
  <label><span>Сумма {index}, ₸</span><FriendlyNumberInput type="number" inputMode="numeric" min={0} max={max} step={1} value={amount} disabled={disabled||amountDisabled} onChange={e=>onAmount(Math.max(0,Math.trunc(Number(e.target.value)||0)))}/></label>
 </div>
}
export function ReturnV2SplitPayment({max,split,onChange,disabled,SmartPickerInput,paymentMethods}:{max:number;split:SplitMoneyDraft;onChange:(v:SplitMoneyDraft)=>void;disabled:boolean;SmartPickerInput:any;paymentMethods:any[]}){
 return <div style={{marginTop:8}}>
  {!split?<button type="button" className="secondary compact" disabled={disabled||max<2||paymentMethods.length<2} onClick={()=>onChange({method:'',amount:0})}>+ Добавить ещё способ оплаты</button>:<>
   <ReturnV2PaymentRow method={split.method} amount={split.amount} onMethod={method=>onChange({...split,method})} onAmount={amount=>onChange({...split,amount})} max={max} disabled={disabled} index={2} SmartPickerInput={SmartPickerInput} paymentMethods={paymentMethods}/>
   <button type="button" className="secondary compact" disabled={disabled} onClick={()=>onChange(null)} style={{marginTop:8}}>Убрать второй способ</button>
  </>}
 </div>
}
