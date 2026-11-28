import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {indicators,summarize,blankMetrics,monthDates,validateMetrics} from '../shared/targetMetrics.ts'
import {handleTargetRoute,targetAccessDenied} from '../worker/domains/target.ts'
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
sqlite.exec("CREATE TABLE lead_records(lead_date TEXT,accepted_count INTEGER,bad_count INTEGER);CREATE TABLE orders(id INTEGER,customer_id INTEGER,order_date TEXT,order_status TEXT,total_amount INTEGER);CREATE TABLE retained_order_summaries(original_order_id INTEGER,customer_id INTEGER,order_date TEXT,total_amount INTEGER);INSERT INTO lead_records VALUES('2026-11-01',8,2);INSERT INTO orders VALUES(1,1,'2026-11-01','active',100),(2,2,'2026-11-01','deleted',100),(3,3,'2026-11-02','active',0),(4,4,'2026-11-02','active',50);INSERT INTO retained_order_summaries VALUES(6,4,'2026-10-01',100)")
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
assert.equal(m.data.rows.length,1);assert.equal(m.data.rows[0].whatsapp,134);assert.equal(m.data.business,null)
m=await request('/api/target/month?month='+month+'&type=traffic','GET',target)
assert.equal(m.data.rows[0].whatsapp,0)
m=await request('/api/target/month?month='+month+'&type=messages','GET',admin)
assert.equal(m.data.business.lead.accepted,8);assert.equal(m.data.business.sales.orders,2);assert.equal(m.data.business.sales.newCustomers,1)
assert.equal((await request('/api/target/day','PUT',target,{...payload,revision:1,metrics:{...day,whatsapp:null}})).status,200)
assert.equal((await request('/api/target/day','PUT',target,{...payload,revision:1,metrics:day})).status,409)
assert.equal((await request('/api/target/day','PUT',target,{...payload,date:'2026-11-31'})).status,400)
assert.equal((await request('/api/target/day','PUT',target,{...payload,date:'2099-01-01'})).status,400)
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
