import assert from 'node:assert/strict'
import {skuBarcodeForVariantId} from '../shared/barcode-sku.ts'
import {localMovementScan,localSkuIndex} from '../src/features/inventory/localMovementScan.ts'
import {createInventoryMovementActions} from '../src/features/inventory/inventoryMovementActions.ts'
import {StocktakeScanJournal} from '../src/features/inventory/stocktakeScanJournal.ts'
import {retryStocktakeScan,UnknownStocktakeScanOutcome} from '../src/features/inventory/stocktakeScanTransport.ts'
import {DEFAULT_FORMAT,labelBatch,labelGrid} from '../src/features/inventory/views/barcodePrintPages.ts'

const rows=Array.from({length:251},(_,i)=>({productId:'3',variantId:String(i+1),category:'adult',productName:'Модель',gender:'ЖЕН',size:String(i+1),material:'Атлас',color:'Белый',length:'СТАНДАРТ',touched:true,quantity:2}))
const index=localSkuIndex([{key:'3',rows}])
const codes=rows.map(r=>skuBarcodeForVariantId(Number(r.variantId)))
assert.throws(()=>localMovementScan(codes[0]+'X','arrival',index,new Map()))
assert.throws(()=>localMovementScan(codes[0],'arrival',new Map(),new Map()))
assert.throws(()=>localMovementScan(codes[0],'arrival',localSkuIndex([{key:'3',rows:[rows[0],rows[0]]}]),new Map()))
for(const movementType of ['arrival','manual_set','writeoff','transfer']){
  for(const count of [1,251]){
    const draft=new Map()
    for(let i=0;i<10000;i++){
      const {row,quantity}=localMovementScan(codes[i%count],movementType,index,draft)
      assert.equal(quantity,1+Math.floor(i/count))
      draft.set(row.variantId,{quantity,touched:true})
    }
    assert.equal([...draft.values()].reduce((n,r)=>n+r.quantity,0),10000)
  }
  const ledger=new Map(), calls=[]
  let pending,labels,completion,error,failed=false
  function create(){
    const args={inventoryMovementBusy:false,
      inventoryDraft:{movementType,source:'warehouse',targetSource:'boutique',items:rows,comment:''},
      movementBackup:{pending:structuredClone(pending),checkpoint:p=>{pending=structuredClone(p)}},
      getInventoryRowCategory:r=>r.category,
      inventoryOperationSourceRows:rows,flattenInventoryArrivalPositions:()=>[],
      inventoryTransferRequestId:'inventory-transfer-orig',inventoryManualRequestId:'inventory-manual-orig',
      loadInventoryData:async()=>({ok:true,items:rows.map(r=>({...r,inventorySource:'warehouse'}))}),
      loadCatalogData:async()=>({ok:true}),setInventoryMovementError:v=>error=v,
      apiFetch:async(url,options)=>{
        if(url.endsWith('/labels')){
          const operationId=url.split('/').at(-2)
          return Response.json({ok:true,receipt:{operationId,source:'warehouse',items:ledger.get(operationId).map(r=>({...r,variantId:Number(r.variantId)}))}})
        }
        const {items,requestId}=JSON.parse(options.body)
        assert.equal(options.headers['X-Idempotency-Key'],requestId)
        assert(items.length<=(movementType==='transfer'?60:100))
        calls.push(requestId)
        if(ledger.has(requestId)){
          assert.deepEqual(items,ledger.get(requestId))
          return Response.json({ok:true,duplicate:true,operationId:requestId})
        }
        ledger.set(requestId,items)
        if(ledger.size===2&&!failed){failed=true;throw new TypeError('Lost response AFTER commit')}
        return Response.json({ok:true,operationId:requestId,arrivalReceipt:{source:'warehouse',verified:true,items:items.map(r=>({...r,variantId:Number(r.variantId),received:r.quantity}))}})
      }
    }
    return createInventoryMovementActions(new Proxy(args,{get:(obj,k)=>obj[k]??(()=>{})}))
  }
  const save=()=>create().saveInventoryMovement([],r=>labels=r,x=>completion=x)
  assert.equal(await save(),undefined)
  assert.match(error,/Lost response/)
  assert.equal(pending.done,movementType==='transfer'?60:100)
  assert(!completion)
  assert.equal(await save(),true,error)
  assert(!pending)
  assert.equal(calls[1],calls[2])
  assert.deepEqual([...ledger.values()].flat().map(r=>r.variantId),rows.map(r=>r.variantId))
  if(movementType==='arrival'){
    assert.equal(completion.units,502)
    assert.equal(labels.items.length,251)
    assert.deepEqual(labels.items.map(r=>r.quantity),rows.map(r=>r.quantity))
  }
}
const backing=new Map()
const journal=()=>new StocktakeScanJournal({getItem:k=>backing.get(k)??null,setItem:(k,v)=>backing.set(k,v),removeItem:k=>backing.delete(k)},'rev','warehouse')
const attempts=Array.from({length:10000},(_,i)=>({requestId:crypto.randomUUID(),code:codes[i%251],origin:'usb'}))
assert(journal().write(attempts,attempts[0].requestId))
const saved=journal().read()
assert.equal(saved.warning,false)
assert.equal(saved.attempts.length,10000)
assert(saved.attempts[0].previouslyUnknown)
const committed=new Set([attempts[0].requestId])
for(const [i,r] of saved.attempts.entries()){
  assert.equal(r.requestId,attempts[i].requestId)
  await retryStocktakeScan(async()=>{
    const exists=committed.has(r.requestId)
    committed.add(r.requestId)
    if(!exists&&i%7===0)throw new UnknownStocktakeScanOutcome()
  },r.previouslyUnknown)
}
assert.equal(committed.size,10000)
assert.equal(DEFAULT_FORMAT.mode,'thermal')
assert.equal(labelGrid(DEFAULT_FORMAT).capacity,1)
const totals=[{id:1,quantity:1502},{id:2,quantity:522}]
assert.deepEqual([0,1000,2000].map(n=>labelBatch(totals,n).map(r=>r.quantity)),[[1000],[502,498],[24]])
console.log('WAREHOUSE_SCAN_LOAD_PASS')
