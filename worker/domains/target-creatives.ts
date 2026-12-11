import {json} from '../core/http.ts'
import type {AuthUser} from '../core/types.ts'
import {canAccessWholesale} from '../../shared/wholesaleAccess.ts'
import {monthDates,validDate} from '../../shared/targetMetrics.ts'
import {parseCreativeChoice,type CreativeOption,type CreativeChannel} from '../../shared/creativeMetrics.ts'

const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Almaty',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())
const stamp=()=>new Date().toISOString()
const channel=(v:unknown):CreativeChannel=>{if(v==='retail'||v==='wholesale')return v;throw Error('Выберите розницу или оптовку.')}
const natural=(v:unknown)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0
const fail=(message:string,status=400)=>json({ok:false,message},{status})
const optionSql='SELECT id,name,link,archived,revision FROM target_creatives WHERE sales_channel=?'
export const creativeTargetAllowed=(path:string,method:string)=>
 (path==='/api/target/creatives'&&['GET','POST'].includes(method))||
 (/^\/api\/target\/creatives\/\d+$/.test(path)&&method==='PATCH')||
 (path==='/api/target/creative-day'&&method==='PUT')||
 (path==='/api/target/creative-buyers'&&method==='GET')
export async function validateOrderCreative(db:D1Database,ch:CreativeChannel,raw:unknown){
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
 WHERE o.sales_channel=?1 AND o.order_status<>'deleted' AND o.total_amount>0 AND o.received_amount>o.return_amount
 AND o.order_date BETWEEN ?2 AND ?3
 UNION ALL
 SELECT s.external_id,s.customer_id,s.order_date,s.total_amount,COALESCE(s.customer_name,''),s.sales_channel
 FROM retained_order_summaries s
 WHERE s.sales_channel=?1 AND COALESCE(s.order_status,'archived')<>'deleted' AND s.total_amount>0 AND s.received_amount>s.return_amount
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
 FROM attributed WHERE choice=?4 AND customer_id>0 GROUP BY customer_id ORDER BY lastOrder DESC,customer_id DESC LIMIT ?5 OFFSET ?6`
export const saveCreativeDaySql=`WITH incoming AS MATERIALIZED (SELECT json_extract(value,'$.id') AS id,json_extract(value,'$.leads') AS leads,json_extract(value,'$.revision') AS rev FROM json_each(?1)),
 valid AS MATERIALIZED (SELECT i.* FROM incoming i JOIN target_creatives c ON c.id=i.id AND c.sales_channel=?2 LEFT JOIN target_creative_daily d ON d.creative_id=i.id AND d.business_date=?3 WHERE COALESCE(d.revision,0)=i.rev)
 INSERT INTO target_creative_daily(creative_id,business_date,leads,revision,updated_at,updated_by)
 SELECT id,?3,leads,rev+1,?4,?5 FROM valid WHERE (SELECT COUNT(*) FROM valid)=(SELECT COUNT(*) FROM incoming)
 ON CONFLICT(creative_id,business_date) DO UPDATE SET leads=excluded.leads,revision=excluded.revision,updated_at=excluded.updated_at,updated_by=excluded.updated_by`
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
   if(ch==='wholesale'&&!canAccessWholesale(user))return fail('Нет доступа к оптовым заказам.',403)
   const options=await db.prepare(optionSql+' AND archived=0 ORDER BY name_key,id').bind(ch).all<CreativeOption>()
   return json({ok:true,options:options.results||[]})
  }
  if(orderMatch&&['GET','PUT'].includes(method)){
   const id=Number(orderMatch[1])
   const order=await db.prepare("SELECT external_id,sales_channel,order_status FROM orders WHERE id=? AND order_status<>'deleted'").bind(id).first<{external_id:string;sales_channel:CreativeChannel;order_status:string}>()
   if(!order)return fail('Заказ не найден.',404)
   if(order.sales_channel==='wholesale'&&!canAccessWholesale(user))return fail('Нет доступа к оптовым заказам.',403)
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
   const ch=channel(url.searchParams.get('channel')),dates=monthDates(url.searchParams.get('month')||''),end=dates.at(-1)!
   const [options,days,stats]=await Promise.all([
    db.prepare(optionSql+' ORDER BY archived,name_key,id').bind(ch).all<CreativeOption>(),
    db.prepare(`SELECT d.creative_id AS creativeId,d.business_date AS date,d.leads,d.revision FROM target_creative_daily d JOIN target_creatives c ON c.id=d.creative_id WHERE c.sales_channel=? AND d.business_date BETWEEN ? AND ? ORDER BY d.business_date,d.creative_id`).bind(ch,dates[0],end).all(),
    db.prepare(creativeRollupSql).bind(ch,dates[0],end).all()
   ])
   return json({ok:true,options:options.results||[],days:days.results||[],stats:stats.results||[]})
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
  if(path==='/api/target/creative-day'&&method==='PUT'){
   const input=await request.json() as Record<string,unknown>,ch=channel(input.channel),date=String(input.date||'')
   if(!validDate(date)||date>today())return fail('Укажите прошедшую или текущую дату.')
   if(!Array.isArray(input.entries)||input.entries.length<1||input.entries.length>200)return fail('Выберите крео для сохранения (до 200).')
   const entries=input.entries as Array<{id:number;leads:number;revision:number}>
   if(entries.some(e=>!e||!natural(e.id)||e.id===0||!natural(e.revision)||!natural(e.leads)||e.leads>1000000000)||new Set(entries.map(e=>e.id)).size!==entries.length)return fail('Количество лидов должно быть целым неотрицательным числом.')
   const saved=await db.prepare(saveCreativeDaySql).bind(JSON.stringify(entries),ch,date,stamp(),user.id).run()
   if(saved.meta?.changes!==entries.length)return fail('Данные изменились. Обновите день перед сохранением.',409)
   return json({ok:true})
  }
  if(path==='/api/target/creative-buyers'&&method==='GET'){
   const ch=channel(url.searchParams.get('channel')),dates=monthDates(url.searchParams.get('month')||''),raw=url.searchParams.get('choice')
   if(raw!=='unrecorded')parseCreativeChoice(raw)
   const offset=Math.floor(Math.max(0,Math.min(100000,Number(url.searchParams.get('offset'))||0)))
   const result=await db.prepare(creativeBuyersSql).bind(ch,dates[0],dates.at(-1),raw,51,offset).all()
   const buyers=result.results||[]
   return json({ok:true,buyers:buyers.slice(0,50),hasMore:buyers.length>50})
  }
  return fail('Неизвестный маршрут.',404)
 }catch(e){console.warn('Creative request failed',e instanceof Error?e.name:'unknown');return fail(e instanceof Error&&/Выберите|крео недоступно/i.test(e.message)?e.message:'Не удалось обработать данные крео. Проверьте поля и обновите страницу.')}
}
