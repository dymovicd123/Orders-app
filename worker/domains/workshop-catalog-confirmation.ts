// Explicit operator confirmation at shipment. This creates master-data only, never physical stock,
// reserves, workshop charges or prices. Existing order / accounting snapshots are not rewritten.
import {cleanText,toInt,upperText,canonicalStockPositionValue,normalizeAudienceCategory} from '../core/text.ts'
import {catalogColorIdentity,createCatalogCombinationV3,ensureCatalogExecutionV3,findCatalogCombinationV3,findCatalogExecutionV3,findCatalogProductByIdentity,findRetiredCatalogCombinationV3,findRetiredCatalogExecutionV3,normalizeCatalogCombinationGender,normalizeCatalogCombinationSize,resolveCatalogValueAlias} from './catalog.ts'
import {loadCatalogKnownFacts} from './order-catalog-identity.ts'
type Row=Record<string,unknown>
type Facts={productId:number;productName:string;category:string;gender:string;material:string;length:string;color:string;size:string}
type Candidate={orderItemId:number;fingerprint:string;facts:Facts;state:'new'|'review';reason?:string}
const positive=(v:unknown)=>Number.isSafeInteger(v)&&Number(v)>0
const noSize=(s:unknown)=>['БЕЗ РАЗМЕРА','БЕЗРАЗМЕРА','Б/Р'].includes(upperText(s))
export const workshopCatalogCandidatesSql=`
 SELECT oi.* FROM order_items oi JOIN orders o ON o.id=oi.order_id
 WHERE oi.order_id=? AND o.order_status='active' AND COALESCE(o.archived_at,'')='' AND COALESCE(o.shipping_status,'not_sent')<>'sent'
 AND oi.is_workshop=1 AND oi.quantity>0 AND oi.variant_id IS NULL AND COALESCE(oi.stock_writeoff_status,'')='workshop'
 AND EXISTS(SELECT 1 FROM workshop_tasks t WHERE t.order_id=oi.order_id AND t.order_item_id=oi.id AND t.quantity>0 AND t.status IN ('done','ready'))
 AND NOT EXISTS(SELECT 1 FROM workshop_tasks t WHERE t.order_id=oi.order_id AND t.order_item_id=oi.id AND t.quantity>0 AND t.status='active')
 AND NOT EXISTS(SELECT 1 FROM order_dispatch_items d WHERE d.order_item_id=oi.id)
 ORDER BY oi.id LIMIT 201
`
export async function readWorkshopCatalogConfirmation(db:D1Database,orderId:number):Promise<Candidate[]> {
 if(!positive(orderId))throw Error('Некорректный заказ.')
 const raw=(await db.prepare(workshopCatalogCandidatesSql).bind(orderId).all<Row>()).results||[]
 if(raw.length>200)throw Error('Слишком много позиций для проверки каталога.')
 if(!raw.length)return []
 const known=await loadCatalogKnownFacts(db)
 const result:Candidate[]=[]
 for(const row of raw){
  const rawFacts={productId:toInt(row.product_id,0),productName:cleanText(row.product_name_snapshot),category:normalizeAudienceCategory(row.audience_type,row.size_snapshot),gender:normalizeCatalogCombinationGender(row.gender_snapshot),material:cleanText(row.material_snapshot),length:cleanText(row.length_snapshot),color:cleanText(row.color_snapshot),size:cleanText(row.size_snapshot)}
  const fingerprint=JSON.stringify([toInt(row.id,0),row.quantity,rawFacts])
  const candidate:Candidate={orderItemId:toInt(row.id,0),fingerprint,facts:rawFacts,state:'review'}
  const product=await findCatalogProductByIdentity(db,rawFacts.productName,0,{activeOnly:true})
  if(!product?.id||(rawFacts.productId&&rawFacts.productId!==Number(product.id))){result.push({...candidate,reason:'Не определена базовая модель'});continue}
  if(!['ЖЕН','МУЖ'].includes(rawFacts.gender)||!rawFacts.material||!rawFacts.length||!rawFacts.color||!rawFacts.size){result.push({...candidate,reason:'Не все характеристики указаны'});continue}
  const canonical=async(kind:'material'|'length'|'color'|'size'|'child_age',v:string)=>{
   const alias=await resolveCatalogValueAlias(db,kind,v)
   if((kind==='material'||kind==='length')&&upperText(alias)==='СТАНДАРТ')return 'СТАНДАРТ'
   if(kind==='color'&&upperText(alias)==='БЕЗ ЦВЕТА')return 'БЕЗ ЦВЕТА'
   return known.resolve(kind,alias)
  }
  const material=await canonical('material',rawFacts.material),length=await canonical('length',rawFacts.length),color=await canonical('color',rawFacts.color)
  const size=noSize(rawFacts.size)?'БЕЗ РАЗМЕРА':await canonical(rawFacts.category==='child'?'child_age':'size',rawFacts.size)
  if(!material||!length||!color||!size){result.push({...candidate,reason:'Новое значение справочника: требуется проверка уполномоченным сотрудником'});continue}
  const facts:Facts={...rawFacts,productId:Number(product.id),productName:cleanText(product.name),material:canonicalStockPositionValue(material),length:canonicalStockPositionValue(length),color:catalogColorIdentity(color),size:noSize(size)?'БЕЗ РАЗМЕРА':normalizeCatalogCombinationSize(size)}
  const execution=await findCatalogExecutionV3(db,facts.productId,facts.material,facts.length)
  if(execution?.id){
   const existing=await findCatalogCombinationV3(db,execution.id,facts.category,facts.gender,facts.color,facts.size)
   if(existing?.id)continue // Already in the catalog: no extra confirmation or history rewrite.
   if(await findRetiredCatalogCombinationV3(db,execution.id,facts.category,facts.gender,facts.color,facts.size)){result.push({...candidate,facts,reason:'Вариант был удалён из каталога'});continue}
  }else if(await findRetiredCatalogExecutionV3(db,facts.productId,facts.material,facts.length)){result.push({...candidate,facts,reason:'Исполнение было удалено из каталога'});continue}
  result.push({...candidate,facts,state:'new',fingerprint:JSON.stringify([fingerprint,facts])})
 }
 return result
}
export async function confirmWorkshopCatalogVariants(db:D1Database,orderId:number,input:{confirmed?:unknown;items?:unknown}){
 if(input.confirmed!==true||!Array.isArray(input.items)||!input.items.length||input.items.length>200)throw Error('Подтвердите характеристики выбранных товаров.')
 const submitted=new Map<number,string>()
 for(const item of input.items){if(!item||!positive(item.orderItemId)||typeof item.fingerprint!=='string'||submitted.has(item.orderItemId))throw Error('Некорректный список товаров.');submitted.set(item.orderItemId,item.fingerprint)}
 const fresh=await readWorkshopCatalogConfirmation(db,orderId)
 const byId=new Map(fresh.map(c=>[c.orderItemId,c]))
 let created=0,skipped=0
 const stamp=new Date().toISOString()
 for(const [id,key] of submitted){
  const c=byId.get(id)
  if(!c||c.state!=='new'||c.fingerprint!==key){skipped++;continue}
  const f=c.facts
  // Reuse the established catalog identity helpers, including concurrent deduplication.
  const execution=await ensureCatalogExecutionV3(db,f.productId,f.material,f.length,stamp)
  if(await findRetiredCatalogCombinationV3(db,execution.id,f.category,f.gender,f.color,f.size)){skipped++;continue}
  const variant=await createCatalogCombinationV3(db,{productId:f.productId,executionId:execution.id,category:f.category,gender:f.gender,color:f.color,material:f.material,length:f.length,sizeLabel:f.size},stamp)
  if(variant.created)created++
 }
 return {ok:true,created,skipped}
}
