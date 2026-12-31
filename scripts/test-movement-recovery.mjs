import assert from 'node:assert/strict'
import { serializeMovement, readMovement, hasInput } from '../src/features/inventory/movementBackup.ts'
for(const mode of ['arrival','manual_set','transfer','writeoff']){
 const base={variantId:'12',productName:'Товар',quantity:mode==='manual_set'?0:6,touched:mode==='manual_set'}
 const draft={source:'warehouse',targetSource:'boutique',movementType:mode,items:[base],comment:''}
 const saved={draft,parked:{},manual:'inventory-manual-abc',transfer:'inventory-transfer-def',sending:true,arrivals:[]}
 const restore=()=>readMovement(serializeMovement(saved),true)
 assert.deepEqual(restore(),saved)

 if(mode==='arrival')assert.equal(readMovement(serializeMovement(saved),false),null)
 draft.targetSource='warehouse'
 assert.equal(restore(),null)
 draft.targetSource='boutique'
 draft.items=[]
 assert(!hasInput(draft))
 assert.equal(serializeMovement(saved),null)
 saved.parked[mode+':boutique']={items:[base],comment:'Бутик'}
 assert.deepEqual(restore(),saved)
 saved.parked={}
 if(mode==='arrival'){
   saved.arrivals=[{id:'a',productName:'Новый',sizes:[{id:'x',size:'48',quantity:2}]}]
   assert.deepEqual(restore(),saved)
 }
}
assert.equal(readMovement('{',true),null)
console.log('MOVEMENT_RECOVERY_PASS')
