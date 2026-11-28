import assert from 'node:assert/strict'
import fs from 'node:fs'
import {DatabaseSync} from 'node:sqlite'
import {requireCustomCharacteristics} from '../worker/core/custom-characteristics.ts'
import {applyInventoryMovement} from '../worker/domains/inventory-movement.ts'
import {resolveCatalogProductAndVariantV2,resolveWorkshopCatalogProductOnly} from '../worker/domains/order-catalog-identity.ts'
import {createCatalogVariant,updateCatalogVariant} from '../worker/domains/catalog.ts'
import {assertOrderItemInputs,normalizeInventoryItem,normalizeOrderItems} from '../worker/domains/order-core.ts'
import {resolveInventoryCreatableItemsBulk} from '../worker/domains/inventory-arrival-materialization.ts'

const fields={category:'child',gender:'БЕЗ ПОЛА',color:'БЕЗ ЦВЕТА',material:'СТАНДАРТ',length:'СТАНДАРТ',size:'БЕЗ РАЗМЕРА'}
assert.doesNotThrow(()=>requireCustomCharacteristics(fields))
for(const key of Object.keys(fields)){
 assert.throws(()=>requireCustomCharacteristics({...fields,[key]:''}),/явно укажите/)
}
assert.throws(()=>requireCustomCharacteristics({...fields,gender:'ДЕТСКИЙ'}),/выберите ЖЕН/)
const manual={...fields,productName:'QA НЕЙТРАЛЬНЫЙ ЖИЛЕТ',audienceType:'ДЕТСКИЙ',manualCatalogEntry:true,quantity:1,unitPrice:1000}
assert.doesNotThrow(()=>assertOrderItemInputs([manual]))
assert.throws(()=>assertOrderItemInputs([{...manual,gender:''}]),/пол/)
const arrival={requestId:'qa-strict-missing-facts-20261128',movementType:'arrival',inventorySource:'boutique',items:[{...manual,variantId:0,gender:''}]}
await assert.rejects(applyInventoryMovement({prepare(){throw Error('DB must not be reached')}},arrival,false),/явно укажите пол/)
const sql=new DatabaseSync(':memory:')
try{
 for(const name of fs.readdirSync('migrations').filter(x=>/^\d{4}.*\.sql$/.test(x)).sort())sql.exec(fs.readFileSync('migrations/'+name,'utf8'))
 const stmt=(query,args=[])=>({
  bind(...v){return stmt(query,v)},
  async first(col){const row=sql.prepare(query).get(...args);return row?(col?row[col]:row):null},
  async all(){return {success:true,results:sql.prepare(query).all(...args)}},
  async run(){const r=sql.prepare(query).run(...args);return {success:true,meta:{changes:Number(r.changes),last_row_id:Number(r.lastInsertRowid||0)}}}
 })
 const db={prepare:query=>stmt(query),async batch(stmts){sql.exec('SAVEPOINT qa');try{const values=[];for(const s of stmts)values.push(await s.run());sql.exec('RELEASE qa');return values}catch(e){sql.exec('ROLLBACK TO qa');sql.exec('RELEASE qa');throw e}}}
 const product=99001
 sql.prepare("INSERT INTO catalog_products(id,name,category,is_active,gender_scope) VALUES(?,'QA НЕЙТРАЛЬНЫЙ ЖИЛЕТ','child',1,'unisex')").run(product)
 const raw={...fields,productName:'QA НЕЙТРАЛЬНЫЙ ЖИЛЕТ',productId:product,variantId:0,color:'КРАСНЫЙ',size:'2',quantity:1}
 const neutral=(await resolveInventoryCreatableItemsBulk(db,[normalizeInventoryItem(raw)]))[0]
 assert(neutral.variantId)
 const again=(await resolveInventoryCreatableItemsBulk(db,[normalizeInventoryItem(raw)]))[0]
 assert.equal(again.variantId,neutral.variantId,'Explicit neutral must reuse the exact neutral SKU')
 const gendered=(await resolveInventoryCreatableItemsBulk(db,[normalizeInventoryItem({...raw,gender:'ЖЕН'})]))[0]
 assert.notEqual(gendered.variantId,neutral.variantId,'Gendered garment must not overwrite a neutral SKU')
 const rows=sql.prepare('SELECT id,gender,color,size_label FROM catalog_variants WHERE product_id=? ORDER BY id').all(product)
 assert.equal(rows.length,2)
 assert.equal(rows.find(r=>r.id===neutral.variantId).gender,'БЕЗ ПОЛА')
 assert.equal(rows.find(r=>r.id===gendered.variantId).gender,'ЖЕН')
 const makeOrder=(gender)=>normalizeOrderItems([{...manual,productName:raw.productName,color:raw.color,size:raw.size,gender,sourceType:'boutique'}],'boutique')[0]
 const selected=await resolveCatalogProductAndVariantV2(db,makeOrder('БЕЗ ПОЛА'),{createMissing:false})
 assert.equal(selected.variantId,neutral.variantId,'Explicit neutral order cannot reserve the gendered sibling')
 const customSelected=await resolveWorkshopCatalogProductOnly(db,makeOrder('БЕЗ ПОЛА'))
 assert.equal(customSelected.variantId,neutral.variantId,'Manual order exact lookup must preserve neutral identity')
 const unknown=await resolveCatalogProductAndVariantV2(db,makeOrder(''),{createMissing:false})
 assert.equal(unknown.variantId,null,'Unknown gender cannot silently resolve to neutral or female')
 const before=rows.length
 await assert.rejects(updateCatalogVariant(db,neutral.variantId,{gender:''}),/Явно укажите пол/)
 await assert.rejects(createCatalogVariant(db,{productId:product,category:'child',gender:'БЕЗ ПОЛА',color:'',material:'СТАНДАРТ',length:'СТАНДАРТ',sizeLabel:'БЕЗ РАЗМЕРА'}),/явно укажите цвет/)
 await updateCatalogVariant(db,neutral.variantId,{sortOrder:2})
 assert.equal(sql.prepare('SELECT gender FROM catalog_variants WHERE id=?').get(neutral.variantId).gender,'БЕЗ ПОЛА')
 const withoutDimensions=await createCatalogVariant(db,{productId:product,category:'child',gender:'БЕЗ ПОЛА',color:'БЕЗ ЦВЕТА',material:'СТАНДАРТ',length:'СТАНДАРТ',sizeLabel:'БЕЗ РАЗМЕРА'})
 assert(withoutDimensions.id)
 const emptyOrder=normalizeOrderItems([{...manual,productName:raw.productName,sourceType:'boutique'}],'boutique')[0]
 assert.equal((await resolveCatalogProductAndVariantV2(db,emptyOrder,{createMissing:false})).variantId,withoutDimensions.id)

 await assert.rejects(resolveInventoryCreatableItemsBulk(db,[normalizeInventoryItem({...raw,gender:''})]),/выберите пол/i)
 assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM catalog_variants WHERE product_id=?').get(product).n,before+1)
 // A legacy unknown gender is not silently rewritten or duplicated by a repeat arrival.
 const legacyRaw={...raw,size:'3',gender:'БЕЗ ПОЛА'}
 const legacy=(await resolveInventoryCreatableItemsBulk(db,[normalizeInventoryItem(legacyRaw)]))[0]
 sql.prepare('UPDATE catalog_variants SET gender=NULL WHERE id=?').run(legacy.variantId)
 const sameLegacy=(await resolveInventoryCreatableItemsBulk(db,[normalizeInventoryItem(legacyRaw)]))[0]
 assert.equal(sameLegacy.variantId,legacy.variantId)
 assert.equal(sql.prepare('SELECT gender FROM catalog_variants WHERE id=?').get(legacy.variantId).gender,null)
 assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM catalog_variants WHERE product_id=? AND size_label=?').get(product,'3').n,1)
 console.log('EXPLICIT_CUSTOM_CHARACTERISTICS_PASS: omitted facts rejected; deliberate no gender preserved and reused without merging distinct gendered SKU')
}finally{sql.close()}
