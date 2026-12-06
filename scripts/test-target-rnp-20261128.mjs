import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {indicators,summarize,blankMetrics,monthDates,validateMetrics} from '../shared/targetMetrics.ts'
import {handleTargetRoute,targetAccessDenied,readTargetBusiness,readTargetCampaignRows} from '../worker/domains/target.ts'
import {normalizeEmployeeRole} from '../worker/core/text.ts'
const day={budgetKzt:8639200,budgetUsd:19077,impressions:39665,allClicks:990,linkClicks:472,whatsapp:134}
const d=indicators(day)
assert.equal(d.cpm.toFixed(2),'2178.04');assert.equal(d.ctr.toFixed(2),'1.19');assert.equal(d.cpc.toFixed(2),'183.03');assert.equal(d.cpl.toFixed(2),'644.72')
assert.equal(summarize([day,{...day,budgetKzt:10890000,impressions:35000,linkClicks:524,whatsapp:166}]).indicators.cpl.toFixed(2),'650.97')
assert.equal(summarize([day,{...day,budgetKzt:null}]).indicators.cpl,null)
assert.equal(indicators({...day,impressions:0}).cpm,null)
assert.equal(summarize([blankMetrics()]).entered,0)
assert.equal(summarize([{...blankMetrics(),impressions:0}]).sums.impressions,0)
assert.equal(monthDates('2024-02').length,29);assert.throws(()=>monthDates('2026-13'))
assert.throws(()=>validateMetrics({...day,linkClicks:991}))
assert.throws(()=>validateMetrics({...day,budgetKzt:-1}))
assert.equal(normalizeEmployeeRole('таргетолог'),'Таргетолог')
const sqlite=new DatabaseSync(':memory:')
sqlite.exec(readFileSync('migrations/0143_target_daily_metrics.sql','utf8'))
sqlite.exec(`CREATE TABLE lead_records(lead_date TEXT,accepted_count INTEGER,bad_count INTEGER);
CREATE TABLE orders(id INTEGER,customer_id INTEGER,order_date TEXT,order_status TEXT,total_amount INTEGER,received_amount INTEGER,return_amount INTEGER);
CREATE TABLE retained_order_summaries(original_order_id INTEGER,customer_id INTEGER,order_date TEXT,total_amount INTEGER,received_amount INTEGER,return_amount INTEGER,order_status TEXT);
INSERT INTO lead_records VALUES('2026-11-01',8,2);
INSERT INTO orders VALUES(1,1,'2026-11-01','active',100,100,0),(2,2,'2026-11-01','deleted',100,100,0),(3,3,'2026-11-02','active',0,100,100),(4,4,'2026-11-02','active',50,50,0),(5,1,'2026-11-03','active',100,100,0),(7,5,'2026-11-02','active',100,0,0),(8,6,'2026-11-02','active',100,100,100),(9,7,'2026-11-03','active',100,80,30),(10,NULL,'2026-11-03','active',100,100,0),(11,8,'2026-10-01','active',100,0,0),(12,8,'2026-11-03','active',100,100,0);
ALTER TABLE orders ADD COLUMN sales_channel TEXT NOT NULL DEFAULT 'retail';
INSERT INTO orders VALUES(999,999,'2026-11-02','active',1000,1000,0,'wholesale');
INSERT INTO retained_order_summaries VALUES(6,4,'2026-10-01',100,100,0,'archived'),(1,1,'2026-11-01',100,100,0,'archived'),(13,9,'2026-11-04',100,100,0,'archived'),(14,10,'2026-11-05',100,100,100,'archived');
ALTER TABLE retained_order_summaries ADD COLUMN sales_channel TEXT NOT NULL DEFAULT 'retail';
INSERT INTO retained_order_summaries VALUES(998,998,'2026-11-02',1000,1000,0,'archived','wholesale')`)

const stmt=(sql,args=[])=>({bind(...a){return stmt(sql,a)},async all(){return{results:sqlite.prepare(sql).all(...args)}},async first(){return sqlite.prepare(sql).get(...args)||null},async run(){return{meta:{changes:Number(sqlite.prepare(sql).run(...args).changes)}}}})
const db={prepare:sql=>stmt(sql)}
const target={id:1,role:'manager',employeeRole:'Таргетолог'},admin={id:2,role:'admin'},manager={id:3,role:'manager',employeeRole:'Менеджер'},warehouse={id:4,role:'manager',employeeRole:'Завсклад'}
for(const u of [manager,warehouse])assert.equal(targetAccessDenied(u,'/api/target/month','GET').status,403)
for(const path of ['/api/orders','/api/clients','/api/dashboard','/api/team','/api/finance','/api/auth/users','/api/target/admin','/api/catalog/products'])assert.equal(targetAccessDenied(target,path,'GET').status,403)
assert.equal(targetAccessDenied(target,'/api/target/day','POST').status,403)
assert.equal(targetAccessDenied(target,'/api/auth/change-password','POST'),null)
assert.equal(targetAccessDenied(admin,'/api/target/day','PUT'),null)
const request=async(path,method,user,body)=>{const res=await handleTargetRoute(db,new Request('https://local.invalid'+path,{method,...(body?{body:JSON.stringify(body)}:{})}),user);return{status:res.status,data:await res.json()}}
const date='2026-11-01',month='2026-11',payload={type:'messages',date,revision:0,metrics:day}
assert.equal((await request('/api/target/day','PUT',manager,payload)).status,403)
assert.equal((await request('/api/target/day','PUT',target,payload)).status,200)
assert.equal((await request('/api/target/day','PUT',target,payload)).status,409)
assert.equal((await request('/api/target/day','PUT',target,{...payload,type:'traffic',metrics:{...day,whatsapp:0}})).status,200)
let m=await request('/api/target/month?month='+month+'&type=messages','GET',target)
assert.equal(m.data.rows.length,1);assert.equal(m.data.rows[0].whatsapp,134);assert.equal(m.data.business.sales.newCustomers,4);assert.equal(m.data.business.costPerCustomer,2*day.budgetKzt/100);assert.equal(m.data.business.lead.qualified,6)
m=await request('/api/target/month?month='+month+'&type=traffic','GET',target)
assert.equal(m.data.rows[0].whatsapp,0)
m=await request('/api/target/month?month='+month+'&type=messages','GET',admin)
assert.equal(m.data.business.lead.accepted,8);assert.equal(m.data.business.sales.orders,7);assert.equal(m.data.business.sales.newCustomers,4);assert.equal(m.data.business.sales.anonymousOrders,1);assert.equal(m.data.business.budget,2*day.budgetKzt)
assert.equal((await request('/api/target/day','PUT',target,{...payload,revision:1,metrics:{...day,whatsapp:null}})).status,200)
assert.equal((await request('/api/target/day','PUT',target,{...payload,revision:1,metrics:day})).status,409)
assert.equal((await request('/api/target/day','PUT',target,{...payload,date:'2026-11-31'})).status,400)
assert.equal((await request('/api/target/day','PUT',target,{...payload,date:'2099-01-01'})).status,400)
// Explicit zeros are valid, unfilled budgets are not zero. Same aggregate response for both allowed roles.
sqlite.exec("INSERT INTO target_daily_metrics(campaign_type,business_date,budget_kzt_minor,revision,updated_at,updated_by) VALUES('messages','2026-11-02',300000,1,'2026-11-02',1)")
const partial=await readTargetBusiness(db,['2026-11-02','2026-11-03'],'2026-11-03')
assert.equal(partial.customerCost.complete,false)
assert.deepEqual(partial.customerCost.dates,['2026-11-02'])
assert.equal(partial.costPerCustomer,null)
assert(partial.buyerLeadCoverage.days<=partial.buyerLeadCoverage.expectedDays)
assert.equal(partial.buyerLeadCoverage.buyers,partial.days.filter(d=>d.lead&&d.lead.invalid===0).reduce((n,d)=>n+d.newCustomers,0))
assert.equal(partial.costPerQualified,null)
sqlite.exec("INSERT INTO target_daily_metrics(campaign_type,business_date,budget_kzt_minor,revision,updated_at,updated_by) VALUES('messages','2026-11-03',600000,1,'2026-11-03',1); INSERT INTO lead_records VALUES('2026-11-03',12,2)")
const actualPartial=await readTargetBusiness(db,['2026-11-02','2026-11-03'],'2026-11-03')
assert.equal(actualPartial.customerCost.complete,false)
assert.equal(actualPartial.costPerCustomer,4500)
assert.deepEqual(actualPartial.qualifiedCost.dates,['2026-11-03'])
assert.equal(actualPartial.costPerQualified,600)
const covered=await readTargetBusiness(db,['2026-11-01','2026-11-02','2026-11-03'],'2026-11-03')
assert.deepEqual(covered.customerCost.dates,['2026-11-01'])
assert.equal(covered.costPerQualified,2*day.budgetKzt/100/6)
const short=await readTargetBusiness(db,['2026-11-01'],'2026-11-01')
assert.equal(short.complete,true)
assert.equal(short.buyerLeadCoverage.days,1);assert.equal(short.buyerLeadCoverage.expectedDays,1);assert.equal(short.buyerLeadRatio,short.buyerLeadCoverage.buyers/short.buyerLeadCoverage.qualified*100)
assert.equal(short.costPerCustomer,2*day.budgetKzt/100)
assert.equal(short.costPerQualified,2*day.budgetKzt/100/6)
assert.equal(short.sales.newCustomers,1)
assert.equal((await readTargetBusiness(db,monthDates(month),'2026-11-02')).complete,false)
sqlite.exec("INSERT INTO lead_records VALUES('2026-11-01',1,5)")
const inconsistent=await readTargetBusiness(db,['2026-11-01'],'2026-11-01')
assert.equal(inconsistent.lead.qualified,6)
assert.equal(inconsistent.lead.invalid,1)
assert.equal(inconsistent.buyerLeadRatio,null)
const noFuture=await readTargetBusiness(db,monthDates('2099-01'),'2026-11-01')
assert.equal(noFuture.days.length,0);assert.equal(noFuture.costPerCustomer,null)
assert(!JSON.stringify(m.data.business).includes('customer_id'))

const wholesalePayload={...payload,type:'wholesale',date:'2026-11-02',metrics:{...day,budgetKzt:120000,budgetUsd:null,whatsapp:8}}
assert.equal((await request('/api/target/day','PUT',target,wholesalePayload)).status,503)
const beforeRetail=sqlite.prepare("SELECT * FROM target_daily_metrics ORDER BY campaign_type,business_date").all()
sqlite.exec(readFileSync('migrations/0153_target_wholesale_daily_metrics.sql','utf8'))
sqlite.exec(readFileSync('migrations/0153_target_wholesale_daily_metrics.sql','utf8'))
assert.equal((await request('/api/target/day','PUT',manager,wholesalePayload)).status,403)
assert.equal((await request('/api/target/day','PUT',target,wholesalePayload)).status,200)
assert.equal((await request('/api/target/day','PUT',target,wholesalePayload)).status,409)
const wholesale=await request('/api/target/month?month='+month+'&type=wholesale','GET',admin)
assert.equal(wholesale.status,200)
assert.equal(wholesale.data.ready,true)
assert.equal(wholesale.data.rows.length,1)
assert.equal(wholesale.data.rows[0].whatsapp,8)
assert.equal(wholesale.data.summary.indicators.cpl,150)
assert.equal(wholesale.data.business.channel,'wholesale')
assert.equal(wholesale.data.business.budget,120000)
assert.equal(wholesale.data.business.sales.newCustomers,2)
assert.equal(wholesale.data.business.sales.orders,2)
assert.equal(wholesale.data.business.costPerCustomer,600)
assert.equal(wholesale.data.business.costPerQualified,null)
assert.equal(wholesale.data.business.lead.records,0)
assert.equal(wholesale.data.business.buyerLeadRatio,null)
assert.equal(wholesale.data.business.expectedBudgets,30)
assert.deepEqual(sqlite.prepare("SELECT * FROM target_daily_metrics ORDER BY campaign_type,business_date").all(),beforeRetail)
const retailAgain=await request('/api/target/month?month='+month+'&type=messages','GET',target)
assert.equal(retailAgain.data.business.sales.newCustomers,4)
assert.equal(retailAgain.data.business.sales.orders,7)
assert.equal(retailAgain.data.business.budget,2*day.budgetKzt+900000)
assert.equal((await readTargetCampaignRows(db,'2026-11-01','2026-11-30')).filter(r=>r.type==='wholesale').length,1)
assert.equal((await request('/api/target/day','PUT',target,{...wholesalePayload,revision:1,metrics:{...wholesalePayload.metrics,budgetKzt:0}})).status,200)
assert.equal((await request('/api/target/day','PUT',target,{...wholesalePayload,revision:1})).status,409)
assert.equal((await request('/api/target/month?month='+month+'&type=wholesale','GET',target)).data.business.budget,0)
console.log('WHOLESALE_TARGET_ISOLATION_AND_BUDGET_PASS')

const source=readFileSync('worker/index.ts','utf8')
assert(source.indexOf('targetAccessDenied(authUser,url.pathname,request.method)')<source.indexOf('withAuthenticatedHeaders(request, authUser)'))
assert(source.includes('if(targetDenied)return targetDenied'))
console.log('TARGET_RNP_FORMULAS_ROLE_ISOLATION_MONTH_REVISIONS_PASS')

const app=readFileSync('src/App.tsx','utf8')
assert.match(app,/<DeferredSection active=\{activeSector === 'target'\} label="Таргет">\s*<div style=\{sectorStyle\('target'\)\}>\s*<TargetSection apiFetch=\{apiFetch\}\/>\s*<\/div>\s*<\/DeferredSection>/,'Retained Target must use the same active-sector visibility guard as other workspaces')
const workspace=readFileSync('src/app/controllers/useWorkspaceViewModel.tsx','utf8')
assert.match(workspace,/display: activeSector === sector \? undefined : 'none'/,'Inactive sectors must be hidden without unmounting')
assert.match(app,/if\(isTargetOnly\)return <main className="target-only"/,'Dedicated target employee view must remain available')
console.log('TARGET_RNP_SECTOR_VISIBILITY_GUARD_PASS')
