import {json} from '../core/http.ts'
import type {AuthUser} from '../core/types.ts'
import {monthDates} from '../../shared/targetMetrics.ts'
import {parseCreativeChoice,type CreativeOption,type CreativeChannel} from '../../shared/creativeMetrics.ts'

const stamp=()=>new Date().toISOString()
const channel=(v:unknown):CreativeChannel=>{if(v==='retail')return v;throw Error('Выберите розницу. Крео для оптовки пока недоступны.')}
const natural=(v:unknown)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0
const fail=(message:string,status=400)=>json({ok:false,message},{status})
function creativePeriod(params:URLSearchParams){
 const dates=monthDates(params.get('month')||'')
 const date=params.get('date')
 if(date!==null&&!dates.includes(date))throw Error('Выберите дату в пределах выбранного месяца.')
 return {start:date??dates[0],end:date??dates.at(-1)!}
}
function reportChoice(raw:string|null){
 if(raw==='all'||raw==='unrecorded')return raw
 parseCreativeChoice(raw)
 return raw!
}
const optionSql='SELECT id,name,link,archived,revision FROM target_creatives WHERE sales_channel=?'
export const creativeTargetAllowed=(path:string,method:string)=>
 (path==='/api/target/creatives'&&['GET','POST'].includes(method))||
 (/^\/api\/target\/creatives\/\d+$/.test(path)&&method==='PATCH')||
 (path==='/api/target/creative-buyers'&&method==='GET')
export async function validateOrderCreative(db:D1Database,ch:CreativeChannel,raw:unknown){
 if(ch!=='retail')throw Error('Крео для оптовки пока недоступны.')
 const choice=parseCreativeChoice(raw)
 if(choice.id!==null&&!await db.prepare('SELECT id FROM target_creatives WHERE id=? AND sales_channel=? AND archived=0').bind(choice.id,ch).first())throw Error('Крео недоступно. Обновите список и выберите источник заново.')
 return choice
}
export async function saveCreatedOrderCreative(db:D1Database,orderId:number,orderRef:string,ch:CreativeChannel,choice:ReturnType<typeof parseCreativeChoice>,actorId:number|null,lease:{requestId:string;leaseToken:string|null}){
 await db.prepare(`INSERT INTO order_creative_attribution(order_ref,sales_channel,kind,creative_id,updated_at,updated_by)
 SELECT o.external_id,o.sales_channel,?,?,?,? FROM orders o
 WHERE o.id=? AND o.external_id=? AND o.sales_channel=?
 AND EXISTS(SELECT 1 FROM critical_operations c WHERE c.request_id=? AND c.lease_token=? AND c.status='started' AND c.step='content_written' AND c.target_id=o.id)
 ON CONFLICT(order_ref) DO NOTHING`).bind(choice.kind,choice.id,stamp(),actorId,orderId,orderRef,ch,lease.requestId,lease.leaseToken).run()
 const saved=await db.prepare('SELECT kind,creative_id,sales_channel FROM order_creative_attribution WHERE order_ref=?').bind(orderRef).first<{kind:string;creative_id:number|null;sales_channel:string}>()
 if(!saved||saved.kind!==choice.kind||saved.creative_id!==choice.id||saved.sales_channel!==ch)throw Error('Не удалось подтвердить рекламный источник заказа.')
}
export const creativeHistorySql=`WITH history AS (
 SELECT o.external_id AS order_ref,o.customer_id,o.order_date,o.total_amount,
 COALESCE(o.customer_name_override,c.display_name,'') AS customer_name,o.sales_channel
 FROM orders o LEFT JOIN customers c ON c.id=o.customer_id
 WHERE o.sales_channel=?1 AND o.order_status NOT IN ('deleted','cancelled') AND o.total_amount>0
 AND o.order_date BETWEEN ?2 AND ?3
 UNION ALL
 SELECT s.external_id,s.customer_id,s.order_date,s.total_amount,COALESCE(s.customer_name,''),s.sales_channel
 FROM retained_order_summaries s
 WHERE s.sales_channel=?1 AND COALESCE(s.order_status,'archived') NOT IN ('deleted','cancelled') AND s.total_amount>0
 AND s.order_date BETWEEN ?2 AND ?3
 AND NOT EXISTS(SELECT 1 FROM orders o WHERE o.id=s.original_order_id)
), attributed AS (
 SELECT h.*, CASE WHEN a.kind='creative' THEN 'creative:'||a.creative_id
 WHEN a.kind='organic' THEN 'organic' WHEN a.kind='unknown' THEN 'unknown' ELSE 'unrecorded' END AS choice
 FROM history h LEFT JOIN order_creative_attribution a ON a.order_ref=h.order_ref AND a.sales_channel=h.sales_channel
)`
export const creativeRollupSql=creativeHistorySql+`
 SELECT choice,COUNT(DISTINCT CASE WHEN customer_id>0 THEN customer_id END) AS buyers,COUNT(*) AS orders,
 COALESCE(SUM(total_amount),0) AS sales,SUM(CASE WHEN customer_id IS NULL OR customer_id<=0 THEN 1 ELSE 0 END) AS anonymousOrders
 FROM attributed GROUP BY choice`
export const creativeBuyersSql=creativeHistorySql+`
 SELECT customer_id AS customerId,MAX(customer_name) AS name,COUNT(*) AS orders,SUM(total_amount) AS sales,MAX(order_date) AS lastOrder
 FROM attributed WHERE (?4='all' OR choice=?4) AND customer_id>0 GROUP BY customer_id ORDER BY lastOrder DESC,customer_id DESC LIMIT ?5 OFFSET ?6`
export const creativeDailySql=creativeHistorySql+`
 SELECT order_date AS date,COUNT(DISTINCT CASE WHEN customer_id>0 THEN customer_id END) AS buyers,COUNT(*) AS orders,
 COALESCE(SUM(total_amount),0) AS sales,SUM(CASE WHEN customer_id IS NULL OR customer_id<=0 THEN 1 ELSE 0 END) AS anonymousOrders
 FROM attributed WHERE (?4='all' OR choice=?4) GROUP BY order_date ORDER BY order_date DESC`
export const creativeDailySourceSql=creativeHistorySql+`
 SELECT order_date AS date,choice,COUNT(DISTINCT CASE WHEN customer_id>0 THEN customer_id END) AS buyers,COUNT(*) AS orders,
 COALESCE(SUM(total_amount),0) AS sales,SUM(CASE WHEN customer_id IS NULL OR customer_id<=0 THEN 1 ELSE 0 END) AS anonymousOrders
 FROM attributed GROUP BY order_date,choice ORDER BY order_date DESC,orders DESC,choice`
export async function handleCreativeRoute(db:D1Database,request:Request,user:AuthUser|null){
 const url=new URL(request.url),path=url.pathname,method=request.method
 const orderMatch=path.match(/^\/api\/orders\/(\d+)\/creative$/)
 const targetRoute=creativeTargetAllowed(path,method)
 if(path!=='/api/creative-options'&&!orderMatch&&!targetRoute)return null
 if(!user)return fail('Войдите в систему.',401)
 if(targetRoute&&user.role!=='admin'&&user.employeeRole!=='Таргетолог')return fail('Нет доступа к рекламной статистике.',403)
 try{
  if(path==='/api/creative-options'&&method==='GET'){
   const ch=channel(url.searchParams.get('channel'))
   const options=await db.prepare(optionSql+' AND archived=0 ORDER BY name_key,id').bind(ch).all<CreativeOption>()
   return json({ok:true,options:options.results||[]})
  }
  if(orderMatch&&['GET','PUT'].includes(method)){
   const id=Number(orderMatch[1])
   const order=await db.prepare("SELECT external_id,sales_channel,order_status FROM orders WHERE id=? AND order_status<>'deleted'").bind(id).first<{external_id:string;sales_channel:CreativeChannel;order_status:string}>()
   if(!order)return fail('Заказ не найден.',404)
   if(order.sales_channel!=='retail')return fail('Крео для оптовки пока недоступны.',403)
   const previous=await db.prepare('SELECT kind,creative_id,revision FROM order_creative_attribution WHERE order_ref=? AND sales_channel=?').bind(order.external_id,order.sales_channel).first<{kind:string;creative_id:number|null;revision:number}>()
   const oldChoice=previous?.kind==='creative'?'creative:'+previous.creative_id:previous?.kind||'unknown'
   if(method==='GET'){
    const options=await db.prepare(optionSql+' AND (archived=0 OR id=?) ORDER BY archived,name_key,id').bind(order.sales_channel,previous?.creative_id??0).all<CreativeOption>()
    return json({ok:true,choice:oldChoice,revision:previous?.revision||0,options:options.results||[],readOnly:order.order_status==='archived'})
   }
   if(order.order_status==='archived')return fail('Архивный заказ доступен только для просмотра.',409)
   const input=await request.json() as Record<string,unknown>
   if(!natural(input.revision)||input.revision!==(previous?.revision||0))return fail('Источник уже изменился. Откройте заказ заново.',409)
   if(input.choice===oldChoice&&previous)return json({ok:true,choice:oldChoice,revision:previous.revision})
   const choice=await validateOrderCreative(db,order.sales_channel,input.choice)
   const saved=await db.prepare(`INSERT INTO order_creative_attribution(order_ref,sales_channel,kind,creative_id,revision,updated_at,updated_by)
   SELECT o.external_id,o.sales_channel,?,?,1,?,? FROM orders o
   WHERE o.id=? AND o.external_id=? AND o.sales_channel=? AND o.order_status NOT IN ('deleted','archived')
   AND NOT EXISTS(SELECT 1 FROM critical_operations c WHERE c.operation_type IN ('order_create','order_edit','order_delete') AND c.status='started' AND c.target_id=o.id)
   AND COALESCE((SELECT revision FROM order_creative_attribution WHERE order_ref=o.external_id),0)=?
   AND (? IS NULL OR EXISTS(SELECT 1 FROM target_creatives c WHERE c.id=? AND c.sales_channel=o.sales_channel AND c.archived=0))
   ON CONFLICT(order_ref) DO UPDATE SET kind=excluded.kind,creative_id=excluded.creative_id,revision=order_creative_attribution.revision+1,updated_at=excluded.updated_at,updated_by=excluded.updated_by
   WHERE order_creative_attribution.revision=? AND order_creative_attribution.sales_channel=excluded.sales_channel`).bind(choice.kind,choice.id,stamp(),user.id,id,order.external_id,order.sales_channel,input.revision,choice.id,choice.id,input.revision).run()
   if(saved.meta?.changes!==1)return fail('Заказ или источник изменился. Повторно откройте карточку.',409)
   return json({ok:true,choice:input.choice,revision:Number(input.revision)+1})
  }
  if(path==='/api/target/creatives'&&method==='GET'){
   const ch=channel(url.searchParams.get('channel')),{start,end}=creativePeriod(url.searchParams)
   const rawBreakdown=url.searchParams.get('breakdown'),breakdown=rawBreakdown===null||rawBreakdown==='by-source'?rawBreakdown:reportChoice(rawBreakdown)
   const [options,stats,daily]=await Promise.all([
    db.prepare(optionSql+' ORDER BY archived,name_key,id').bind(ch).all<CreativeOption>(),
    db.prepare(creativeRollupSql).bind(ch,start,end).all(),
    breakdown===null?Promise.resolve(null):breakdown==='by-source'?db.prepare(creativeDailySourceSql).bind(ch,start,end).all():db.prepare(creativeDailySql).bind(ch,start,end,breakdown).all()
   ])
   return json({ok:true,options:options.results||[],stats:stats.results||[],...(daily?{daily:daily.results||[]}: {})})
  }
  if((path==='/api/target/creatives'&&method==='POST')||(/^\/api\/target\/creatives\/\d+$/.test(path)&&method==='PATCH')){
   const input=await request.json() as Record<string,unknown>,ch=channel(input.channel)
   const name=typeof input.name==='string'?input.name.trim():''
   if(!name||name.length>160)return fail('Укажите название крео (до 160 символов).')
   const link=typeof input.link==='string'?input.link.trim():''
   if(link.length>1500||link&&(!/^https?:\/\//i.test(link)||!URL.canParse(link)))return fail('Укажите корректную ссылку на рекламу.')
   const key=name.normalize('NFKC').toLocaleLowerCase('ru')
   if(method==='POST'){
    const saved=await db.prepare('INSERT INTO target_creatives(sales_channel,name,name_key,link,created_at,updated_at,updated_by) VALUES(?,?,?,?,?,?,?) ON CONFLICT(sales_channel,name_key) DO NOTHING').bind(ch,name,key,link,stamp(),stamp(),user.id).run()
    if(saved.meta?.changes!==1)return fail('Крео с таким названием уже существует.',409)
   }else{
    if(!natural(input.revision)||typeof input.archived!=='boolean')return fail('Некорректная версия записи.')
    const id=Number(path.split('/').at(-1))
    const saved=await db.prepare(`UPDATE target_creatives SET name=?,name_key=?,link=?,archived=?,revision=revision+1,updated_at=?,updated_by=? WHERE id=? AND sales_channel=? AND revision=? AND NOT EXISTS(SELECT 1 FROM target_creatives c WHERE c.sales_channel=? AND c.name_key=? AND c.id<>?)`).bind(name,key,link,input.archived?1:0,stamp(),user.id,id,ch,input.revision,ch,key,id).run()
    if(saved.meta?.changes!==1)return fail('Название уже занято или запись изменилась. Обновите список.',409)
   }
   return json({ok:true})
  }
  if(path==='/api/target/creative-buyers'&&method==='GET'){
   const ch=channel(url.searchParams.get('channel')),{start,end}=creativePeriod(url.searchParams),raw=reportChoice(url.searchParams.get('choice'))
   const offset=Math.floor(Math.max(0,Math.min(100000,Number(url.searchParams.get('offset'))||0)))
   const result=await db.prepare(creativeBuyersSql).bind(ch,start,end,raw,51,offset).all()
   const buyers=result.results||[]
   return json({ok:true,buyers:buyers.slice(0,50),hasMore:buyers.length>50})
  }
  return fail('Неизвестный маршрут.',404)
 }catch(e){console.warn('Creative request failed',e instanceof Error?e.name:'unknown');return fail(e instanceof Error&&/Выберите|крео недоступно/i.test(e.message)?e.message:'Не удалось обработать данные крео. Проверьте поля и обновите страницу.')}
}
