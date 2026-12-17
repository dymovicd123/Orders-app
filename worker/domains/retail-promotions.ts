import {json} from '../core/http.ts'
import type {AuthUser} from '../core/types.ts'
import {canReadPromotions,canManagePromotions,promotionKeys,promotionValue,promotionSpecificity,promotionDate,matchesPromotion,type Promotion,type PromotionFilters,type PromotionVariant} from '../../shared/promotions.ts'
type Row={id:number;product_id:number;product_name:string;category:string;gender:string;material:string;length:string;color:string;size:string;price:number;ends_on:string;archived:number;revision:number}
const fail=(message:string,status=400)=>json({ok:false,message},{status})
const selectSql='SELECT a.*,p.name AS product_name FROM retail_promotions a JOIN catalog_products p ON p.id=a.product_id'
const mapRow=(r:Row):Promotion=>({id:r.id,productId:r.product_id,productName:r.product_name,filters:Object.fromEntries(promotionKeys.map(k=>[k,r[k]])) as PromotionFilters,price:r.price,endsOn:r.ends_on,archived:!!r.archived,revision:r.revision})
const validId=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0
async function variants(db:D1Database,productId:number):Promise<PromotionVariant[]>{
 const r=await db.prepare('SELECT product_id AS productId,category,gender,material,length,color,size_label AS size FROM catalog_variants WHERE product_id=? AND is_active=1').bind(productId).all<PromotionVariant>()
 return (r.results||[]).map(v=>({...v,...Object.fromEntries(promotionKeys.map(k=>[k,promotionValue(k,v[k])]))}))
}
// Conditional write: equal-specificity overlapping rules cannot be added concurrently.
const conflictSql="NOT EXISTS (SELECT 1 FROM retail_promotions a WHERE a.product_id=? AND a.id<>? AND a.archived=0 AND (a.ends_on='' OR a.ends_on>=?) AND a.specificity=? AND "+promotionKeys.map(k=>"(a."+k+"='' OR ?='' OR a."+k+"=?)").join(' AND ')+')'
export async function handlePromotionRoute(db:D1Database,request:Request,user:AuthUser|null):Promise<Response|null>{
 const url=new URL(request.url),path=url.pathname,method=request.method
 if(path!=='/api/promotions'&&!path.startsWith('/api/promotions/'))return null
 if(!user)return fail('Войдите в систему.',401)
 if(!canReadPromotions(user))return fail('Нет доступа к акциям.',403)
 const manage=canManagePromotions(user),today=promotionDate()
 try{
  if(path==='/api/promotions'&&method==='GET'){
   const history=manage&&url.searchParams.get('history')==='1'
   const records=await db.prepare(selectSql+(history?'':" WHERE a.archived=0 AND (a.ends_on='' OR a.ends_on>=?) AND p.is_active=1")+' ORDER BY a.archived,p.name,a.id DESC').bind(...(history?[]:[today])).all<Row>()
   return json({ok:true,records:(records.results||[]).map(mapRow)})
  }
  if(path==='/api/promotions/catalog'&&method==='GET'){
   if(!manage)return fail('Управление доступно администратору и завскладу.',403)
   const id=url.searchParams.get('productId')
   if(id!==null){const productId=Number(id);if(!validId(productId))return fail('Выберите товар.');return json({ok:true,variants:await variants(db,productId)})}
   const products=await db.prepare('SELECT id,name FROM catalog_products WHERE is_active=1 ORDER BY name,id').all<{id:number;name:string}>()
   return json({ok:true,products:products.results||[]})
  }
  const match=path.match(/^\/api\/promotions\/(\d+)$/)
  if(!(path==='/api/promotions'&&method==='POST')&&!(match&&method==='PATCH'))return fail('Неизвестный маршрут.',404)
  if(!manage)return fail('Управление доступно администратору и завскладу.',403)
  const input=await request.json() as Record<string,unknown>
  if(!input||typeof input!=='object'||Array.isArray(input))return fail('Проверьте данные.')
  const id=match?Number(match[1]):0
  if(match&&!validId(id))return fail('Некорректная акция.')
  const previous=id?await db.prepare(selectSql+' WHERE a.id=?').bind(id).first<Row>():null
  if(id&&!previous)return fail('Акция не найдена.',404)
  if(previous&&input.revision!==previous.revision)return fail('Акция изменилась. Обновите список.',409)
  const stamp=new Date().toISOString()
  if(input.archiveOnly===true){
   if(!previous)return fail('Акция не найдена.',404)
   const saved=await db.prepare('UPDATE retail_promotions SET archived=1,revision=revision+1,updated_at=?,updated_by=? WHERE id=? AND revision=?').bind(stamp,user.id,id,previous.revision).run()
   return saved.meta.changes===1?json({ok:true}):fail('Акция изменилась. Обновите список.',409)
  }
  const productId=input.productId,price=input.price,endsOn=input.endsOn??''
  if(!validId(productId)||!validId(price)||price>1000000000)return fail('Выберите товар и укажите целую положительную цену.')
  if(typeof endsOn!=='string'||endsOn!==''&&(!/^\d{4}-\d{2}-\d{2}$/.test(endsOn)||!Number.isFinite(Date.parse(endsOn))||new Date(endsOn).toISOString().slice(0,10)!==endsOn||endsOn<today))return fail('Некорректная дата окончания.')
  const raw=input.filters
  if(!raw||typeof raw!=='object'||Array.isArray(raw))return fail('Укажите область действия.')
  const filters={} as PromotionFilters
  for(const k of promotionKeys){
   const v=(raw as Record<string,unknown>)[k]??''
   if(typeof v!=='string'||v.length>120)return fail('Некорректная характеристика.')
   filters[k]=promotionValue(k,v)
  }
  if(!await db.prepare('SELECT id FROM catalog_products WHERE id=? AND is_active=1').bind(productId).first())return fail('Товар недоступен.')
  const specificity=promotionSpecificity(filters)
  if(specificity&&!(await variants(db,productId)).some(v=>matchesPromotion({productId,filters},v)))return fail('Нет активного исполнения с этими характеристиками.')
  const values=promotionKeys.map(k=>filters[k]),guardArgs=[productId,id,today,specificity,...values.flatMap(v=>[v,v])]
  const result=id
   ?await db.prepare('UPDATE retail_promotions SET product_id=?,category=?,gender=?,material=?,length=?,color=?,size=?,specificity=?,price=?,ends_on=?,archived=0,revision=revision+1,updated_at=?,updated_by=? WHERE id=? AND revision=? AND '+conflictSql).bind(productId,...values,specificity,price,endsOn,stamp,user.id,id,previous!.revision,...guardArgs).run()
   :await db.prepare('INSERT INTO retail_promotions(product_id,category,gender,material,length,color,size,specificity,price,ends_on,created_at,updated_at,updated_by) SELECT ?,?,?,?,?,?,?,?,?,?,?,?,? WHERE '+conflictSql).bind(productId,...values,specificity,price,endsOn,stamp,stamp,user.id,...guardArgs).run()
  if(result.meta.changes!==1)return fail('Есть пересекающаяся акция с таким же приоритетом или запись изменилась. Обновите список.',409)
  return json({ok:true})
 }catch(e){console.error('Retail promotions:',e);return fail('Не удалось выполнить операцию с акциями. Обновите страницу и повторите.',503)}
}
