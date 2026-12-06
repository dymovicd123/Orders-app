import {expandedTools,readExpandedReport,capitalDetail,warehouseAttention,dateRange,reportDays} from './analyst-reports.ts'
import type {AuthUser} from '../core/types.ts'
import {listOrdersFinanceSummary} from './activity.ts'
import {listFinanceReports} from './finance-reports.ts'
import {readBusinessPerformance} from './business-performance.ts'
import {readWarehouseCapital} from './warehouse-capital.ts'
import {listWarehouseDemand} from './warehouse-demand.ts'
import {listPlans} from './team.ts'
import {readTargetBusiness,readTargetCampaignRows} from './target.ts'
import {monthDates,validDate,summarize,campaigns} from '../../shared/targetMetrics.ts'

const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}
const respond=(data:unknown,status=200,extra:Record<string,string>={})=>Response.json(data,{status,headers:{...headers,...extra}})
const unauthorized=()=>respond({error:'API key required'},401,{'WWW-Authenticate':'Bearer realm="Orders-app analyst"'})
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Almaty',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())
const hex=(a:Uint8Array)=>Array.from(a,b=>b.toString(16).padStart(2,'0')).join('')
const hash=async(s:string)=>hex(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))))
const tokenFormat=/^ord_mcp_[a-f0-9]{64}$/
const escapeHtml=(s:string)=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]||c))
function keyPage(origin:string,status:string,key?:string){
 const secret=key?'<p>Скопируйте ключ сейчас. Повторно он не показывается.</p><pre>'+escapeHtml(key)+'</pre>':''
 return new Response('<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>MCP аналитика</title><h1>MCP аналитика</h1><p>'+escapeHtml(status)+'</p><p>Адрес: <code>'+escapeHtml(origin+'/api/mcp')+'</code></p><p>Claude: API key, Authorization: Bearer. Ключ даёт доступ только к отчётам, действует 90 дней.</p>'+secret+'<form method="post"><button name="action" value="issue">Создать / заменить ключ</button> <button name="action" value="revoke">Отозвать ключ</button></form><p>Замена немедленно отключает прежний ключ.</p><p><a href="/">Вернуться в систему</a></p></html>',{headers:{...headers,'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'","X-Frame-Options":"DENY"}})
}
export async function handleAnalystKey(db:D1Database,request:Request,user:AuthUser|null){
 if(user?.role!=='admin'||user.mustChangePassword)return respond({error:'Administrator required'},403)
 const origin=new URL(request.url).origin
 const wantsJson=request.headers.get('Accept')?.includes('application/json')===true
 const info=async(key?:string)=>{const row=await db.prepare('SELECT k.expires_at,u.is_active,u.role,u.must_change_password FROM analyst_mcp_keys k JOIN app_users u ON u.id=k.issued_by WHERE k.id=1').first<{expires_at:string;is_active:number;role:string;must_change_password:number}>();return respond({ok:true,url:origin+'/api/mcp',expiresAt:row?.expires_at??null,active:!!row&&row.expires_at>new Date().toISOString()&&row.is_active===1&&row.role==='admin'&&!row.must_change_password,...(key?{key}:{})})}
 if(request.method==='GET'){
  if(wantsJson)return info()
  const row=await db.prepare('SELECT expires_at FROM analyst_mcp_keys WHERE id=1').first<{expires_at:string}>()
  return keyPage(origin,row?'Срок действия ключа: '+row.expires_at.slice(0,10):'Ключ не создан.')
 }
 if(request.method!=='POST')return respond({error:'Method not allowed'},405,{Allow:'GET, POST'})
 if(request.headers.get('Origin')!==origin)return respond({error:'Origin forbidden'},403)
 const form=await request.formData(),action=form.get('action')
 if(action==='revoke'){await db.prepare('DELETE FROM analyst_mcp_keys WHERE id=1').run();return wantsJson?info():keyPage(origin,'Ключ отозван.')}
 if(action!=='issue')return respond({error:'Invalid action'},400)
 const key='ord_mcp_'+hex(crypto.getRandomValues(new Uint8Array(32))),now=new Date(),expires=new Date(now.getTime()+90*86400000).toISOString()
 await db.prepare("INSERT INTO analyst_mcp_keys(id,token_hash,issued_by,issued_at,expires_at,usage_day,calls,history_calls) VALUES(1,?,?,?,?, '',0,0) ON CONFLICT(id) DO UPDATE SET token_hash=excluded.token_hash,issued_by=excluded.issued_by,issued_at=excluded.issued_at,expires_at=excluded.expires_at,usage_day='',calls=0,history_calls=0").bind(await hash(key),user.id,now.toISOString(),expires).run()
 if(wantsJson)return info(key)
 return keyPage(origin,'Ключ создан. Действует до '+expires.slice(0,10)+'.',key)
}

// Only internally defined SELECT/CTE reads are available to report functions.
export function analystReadDb(db:D1Database):D1Database{
 const wrap=(s:D1PreparedStatement):D1PreparedStatement=>({
  bind:(...args:unknown[])=>wrap(s.bind(...args)),
  first:(column?:string)=>column===undefined?s.first():s.first(column),
  all:()=>s.all(),
  raw:(options?:{columnNames?:boolean})=>options?.columnNames?s.raw({columnNames:true}):s.raw(),
 } as D1PreparedStatement)
 return {prepare:(sql:string)=>{
  if(!/^\s*PRAGMA table_info\([a-zA-Z0-9_]+\)\s*$/i.test(sql)&&(!/^\s*(SELECT|WITH)\b/i.test(sql)||/;|\b(INSERT|UPDATE|DELETE|REPLACE|CREATE|ALTER|DROP|ATTACH|DETACH|PRAGMA|VACUUM|REINDEX)\b/i.test(sql.replace(/'(?:''|[^'])*'/g,"''"))))throw Error('Read-only report')
  return wrap(db.prepare(sql))
 }} as D1Database
}
const channel={type:'string',enum:['all','retail','wholesale'],default:'all'}
const range={startDate:{type:'string',description:'YYYY-MM-DD, Asia/Almaty'},endDate:{type:'string',description:'YYYY-MM-DD, inclusive'},salesChannel:channel}
const page={offset:{type:'integer',minimum:0,maximum:10000,default:0},limit:{type:'integer',minimum:1,maximum:100,default:50}}
const schema=(properties:Record<string,unknown>,required:string[]=[])=>({type:'object',properties,required,additionalProperties:false})
const tool=(name:string,description:string,inputSchema:unknown)=>({name,description,inputSchema,annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false}})
export const analystTools=[
 tool('sales_summary','Продажи, поступления, возвраты и текущий долг (долг на дату запроса, не на конец периода).',schema(range,['startDate','endDate'])),
 tool('finance_summary','Финансовый отчёт, агрегаты способов оплаты и сверка. Не включает данные отдельных клиентов.',schema(range,['startDate','endDate'])),
 tool('profit_and_models','Прибыль и модели по дате оформления заказа. Сохраняет ограничения себестоимости и расходов; net=null означает неполный расчёт. Расходы и чистая прибыль только для all. Страница моделей не является итогом.',schema({...range,...page},['startDate','endDate'])),
 tool('stock_summary','Текущие физические остатки, резерв, оценка по каталогу. По желанию история оборачиваемости за 90 завершённых дней, детальные риски и оборачиваемость моделей.',schema({history:{type:'boolean',default:false},product:{type:'string'},...page})),
 tool('product_demand','Агрегированный спрос по товарам, цветам и размерам; текущий состав заказов по дате оформления. Не список заказов.',schema({...range,...page},['startDate','endDate'])),
 tool('manager_plans','Планы и фактические розничные поступления за вычетом возвратов, без зарплат и комментариев.',schema({startDate:range.startDate,endDate:range.endDate},['startDate','endDate'])),
 tool('target_rnp','Розничная и оптовая рекламная сводка отдельно, розничные лиды, новые покупатели и цена привлечения по совпадающим дням. Оптовые квалифицированные лиды не определяются из розничных записей. Бюджеты в тиынах, цены в тенге.',schema({month:{type:'string',description:'YYYY-MM'},startDate:range.startDate,endDate:range.endDate})),
 ...expandedTools,
]
type Args=Record<string,unknown>
const isObject=(v:unknown):v is Args=>!!v&&typeof v==='object'&&!Array.isArray(v)
function reportUrl(a:Args){
 const start=String(a.startDate??''),end=String(a.endDate??''),scope=String(a.salesChannel??'all')
 if(!validDate(start)||!validDate(end)||start>end||end>today()||Date.parse(end)-Date.parse(start)>30*86400000||!['all','retail','wholesale'].includes(scope))throw Error('Выберите период до 31 дня, не позднее сегодня, и корректный канал.')
 return new URL('https://report.invalid/?'+new URLSearchParams({startDate:start,endDate:end,start,end,salesChannel:scope,channel:scope,scope:'orders'}))
}
const paginate=<T>(rows:T[],a:Args)=>{
 const offset=a.offset??0,limit=a.limit??50
 if(typeof offset!=='number'||!Number.isInteger(offset)||offset<0||offset>10000||typeof limit!=='number'||!Number.isInteger(limit)||limit<1||limit>100)throw Error('Некорректная страница.')
 return {rows:rows.slice(offset,offset+limit),totalRows:rows.length,offset,limit,hasMore:offset+limit<rows.length}
}
export async function readAnalystReport(db:D1Database,name:string,a:Args):Promise<unknown>{
 const ro=analystReadDb(db)
 if(expandedTools.some(t=>t.name===name))return readExpandedReport(ro,name,a,(n,b)=>readAnalystReport(db,n,b))
 if(name==='stock_summary'){
  if(a.history!==undefined&&typeof a.history!=='boolean')throw Error('history должен быть true или false.')
  const s=await readWarehouseCapital(ro,a.history===true?90:undefined)
  const attention=await warehouseAttention(ro)
  return {ok:true,attention,...(a.history===true?{detail:capitalDetail(s,a)}:{}),capturedAt:s.capturedAt,pricesAvailable:s.pricesAvailable,totals:s.totals,bySource:s.bySource,historyPeriod:s.historyPeriod,turnover:s.turnover?{variants:s.turnover.length,verifiedVariants:s.turnover.filter(r=>r.issued!==null&&r.averageQuantity!==null).length,verifiedStock:s.turnover.filter(r=>r.issued!==null&&r.averageQuantity!==null).reduce((n,r)=>n+r.currentQuantity,0),verifiedIssued:s.turnover.reduce((n,r)=>n+(r.issued??0),0)}:undefined,note:'Оценка запасов по текущему каталогу. Неизвестная себестоимость и неподтверждённая история не равны нулю.'}
 }
 if(name==='target_rnp'){
  const month=String(a.month??'')
  if(month&&month>today().slice(0,7))throw Error('Будущий месяц недоступен.')
  if(month&&(a.startDate!==undefined||a.endDate!==undefined))throw Error('Укажите месяц или даты, не оба.')
  const period=month?null:dateRange(a)
  const dates=month?monthDates(month):reportDays(period!.startDate,period!.endDate),end=dates.at(-1)!
  const [business,wholesale,campaignRows]=await Promise.all([
   readTargetBusiness(ro,dates,today()),
   readTargetBusiness(ro,dates,today(),'wholesale'),
   readTargetCampaignRows(ro,dates[0],end)
  ])
  const known=[business.budget,wholesale.budget].filter((v):v is number=>v!==null)
  return {ok:true,startDate:dates[0],endDate:end,...business,wholesale,totalBudget:known.length?known.reduce((a,b)=>a+b,0):null,campaigns:campaigns.map(type=>({type,...summarize(campaignRows.filter(r=>r.type===type))}))}
 }
 const url=reportUrl(a)
 if(name==='sales_summary')return listOrdersFinanceSummary(ro,url)
 if(name==='finance_summary'){
  url.searchParams.set('scope','finance')
  const f=await listFinanceReports(ro,url)
  return {startDate:url.searchParams.get('startDate'),endDate:url.searchParams.get('endDate'),salesChannel:url.searchParams.get('salesChannel'),overview:f.overview,paymentMethods:f.reports.paymentMethods,paymentKinds:f.reports.paymentKinds,consistency:f.reports.consistency,paymentMethodReconciliation:f.reports.paymentMethodReconciliation,paymentReconciliationByDay:f.reports.paymentReconciliationByDay}
 }
 if(name==='profit_and_models'){
  const p=await readBusinessPerformance(ro,url,'order',true)
  if(!p.ok)return p
  const {models,variants,missingCostItems,revenueBridge,...summary}=p
  const bridge=revenueBridge?{...revenueBridge,reviewOrders:undefined,periodUnknownReturns:undefined}:undefined
  const {expenses,automaticProfit,...rest}=summary
  return {...rest,...(p.channel==='all'?{expenses,automaticProfit}:{}),revenueBridge:bridge,missingCostCount:missingCostItems?.length??0,models:paginate(models,a),note:'По дате оформления, текущий состав заказов. Исторические оценки выделены отдельно. Не вычитать закупки или выплаты цеху повторно.'}
 }
 if(name==='product_demand'){
  const p=await listWarehouseDemand(ro,url)
  if(!p.ok||!('mode' in p)||p.mode!=='summary'||!('rows' in p)||!Array.isArray(p.rows))return {ok:false,message:'Отчёт недоступен.'}
  const {rows,...meta}=p
  return {...meta,products:paginate<unknown>(rows,a)}
 }
 if(name==='manager_plans'){
  const p=await listPlans(ro,url)
  return {startDate:p.startDate,endDate:p.endDate,managerPlans:p.managerPlans.map(({manager,periodStart,periodEnd,plannedAmount,factAmount,returnAmount,completionRate})=>({manager,periodStart,periodEnd,plannedAmount,factAmount,returnAmount,completionRate})),departmentPlans:p.departmentPlans.map(({periodStart,periodEnd,plannedAmount,factAmount,returnAmount,completionRate})=>({periodStart,periodEnd,plannedAmount,factAmount,returnAmount,completionRate}))}
 }
 throw Error('Unknown tool')
}
const versions=['2025-11-25','2025-06-18','2025-03-26']
export async function handleAnalystMcp(db:D1Database,request:Request){
 const origin=request.headers.get('Origin')
 if(origin&&origin!==new URL(request.url).origin&&origin!=='https://claude.ai')return respond({error:'Origin forbidden'},403)
 const auth=request.headers.get('Authorization')||'',key=auth.startsWith('Bearer ')?auth.slice(7):''
 if(!tokenFormat.test(key))return unauthorized()
 const digest=await hash(key),now=new Date().toISOString()
 const active=await db.prepare("SELECT k.id FROM analyst_mcp_keys k JOIN app_users u ON u.id=k.issued_by WHERE k.id=1 AND k.token_hash=? AND k.expires_at>? AND u.is_active=1 AND u.role='admin' AND COALESCE(u.must_change_password,0)=0").bind(digest,now).first()
 if(!active)return unauthorized()
 if(request.method!=='POST')return respond({error:'Method not allowed'},405,{Allow:'POST'})
 const length=Number(request.headers.get('Content-Length')||0)
 if(length>16384)return respond({error:'Request too large'},413)
 const bytes=await request.text()
 if(bytes.length>16384)return respond({error:'Request too large'},413)
 let msg:unknown
 try{msg=JSON.parse(bytes)}catch{return respond({jsonrpc:'2.0',id:null,error:{code:-32700,message:'Parse error'}},400)}
 if(!isObject(msg)||msg.jsonrpc!=='2.0'||typeof msg.method!=='string')return respond({jsonrpc:'2.0',id:null,error:{code:-32600,message:'Invalid request'}},400)
 const id=msg.id
 if(id!==undefined&&typeof id!=='string'&&typeof id!=='number'&&id!==null)return respond({jsonrpc:'2.0',id:null,error:{code:-32600,message:'Invalid id'}},400)
 const ok=(result:unknown)=>respond({jsonrpc:'2.0',id,result})
 const fail=(code:number,message:string)=>respond({jsonrpc:'2.0',id:id??null,error:{code,message}})
 if(id===undefined)return new Response(null,{status:202,headers})
 const params=isObject(msg.params)?msg.params:{}
 if(msg.method==='initialize')return ok({protocolVersion:versions.includes(String(params.protocolVersion))?params.protocolVersion:versions[0],capabilities:{tools:{}},serverInfo:{name:'orders-app-analyst',version:'1.1.0'},instructions:'Только чтение агрегированных отчётов Orders-app. Для еженедельного отчёта вызвать weekly_business_report overview и все разделы, warehouse_coverage для склада и бутика, manager_activity и model_trends. Сравнивать предыдущую неделю и месяц по необходимости. Не считать неизвестные значения нулём; ограничения достоверности кратко в конце, не скрывать.'})
 if(msg.method==='ping')return ok({})
 if(msg.method==='tools/list')return ok({tools:analystTools})
 if(msg.method!=='tools/call')return fail(-32601,'Method not found')
 const name=String(params.name??''),args=params.arguments??{}
 const spec=analystTools.find(t=>t.name===name)
 if(!spec||!isObject(args))return fail(-32602,'Unknown tool or invalid arguments')
 const properties=(spec.inputSchema as {properties:Record<string,unknown>}).properties
 if(Object.keys(args).some(k=>!(k in properties)))return fail(-32602,'Unknown argument')
 const heavy=name==='stock_summary'&&args.history===true||name==='warehouse_coverage'||name==='weekly_business_report'&&args.section==='warehouse',day=today()
 const used=await db.prepare("UPDATE analyst_mcp_keys SET usage_day=?,calls=CASE WHEN usage_day=? THEN calls+1 ELSE 1 END,history_calls=CASE WHEN usage_day=? THEN history_calls+? ELSE ? END WHERE id=1 AND token_hash=? AND expires_at>? AND (usage_day<>? OR (calls<24 AND (?=0 OR history_calls<3))) RETURNING id").bind(day,day,day,heavy?1:0,heavy?1:0,digest,now,day,heavy?1:0).first()
 if(!used)return ok({isError:true,content:[{type:'text',text:'Дневной лимит запросов достигнут или ключ отозван.'}]})
 try{
  const data=await readAnalystReport(db,name,args)
  return ok({content:[{type:'text',text:JSON.stringify(data)}]})
 }catch{return ok({isError:true,content:[{type:'text',text:'Отчёт недоступен. Проверьте параметры и повторите позже.'}]})}
}
