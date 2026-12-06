import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {handleAnalystKey,handleAnalystMcp,analystReadDb,analystTools} from '../worker/domains/analyst-mcp.ts'
const sql=new DatabaseSync(':memory:')
sql.exec("CREATE TABLE app_users(id INTEGER PRIMARY KEY,role TEXT,is_active INTEGER,must_change_password INTEGER); INSERT INTO app_users VALUES(1,'admin',1,0);")
sql.exec(readFileSync('migrations/0152_analyst_mcp_keys.sql','utf8'))
const stmt=(q,args=[])=>({bind(...a){return stmt(q,a)},async first(){return sql.prepare(q).get(...args)||null},async all(){return {results:sql.prepare(q).all(...args)}},async run(){return {meta:sql.prepare(q).run(...args)}}})
const db={prepare:q=>stmt(q)}
const admin={id:1,role:'admin',mustChangePassword:false}
const base='https://test.invalid'
const req=(path,method='GET',body,headers={})=>new Request(base+path,{method,headers,...(body?{body}:{})})
assert.equal((await handleAnalystKey(db,req('/api/analyst-mcp'),{...admin,role:'manager'})).status,403)
assert.equal((await handleAnalystKey(db,req('/api/analyst-mcp','POST',new URLSearchParams({action:'issue'})),admin)).status,403)
const create=()=>handleAnalystKey(db,req('/api/analyst-mcp','POST',new URLSearchParams({action:'issue'}),{Origin:base}),admin)
const key=(await (await create()).text()).match(/ord_mcp_[a-f0-9]{64}/)[0]
assert(!JSON.stringify(sql.prepare('SELECT * FROM analyst_mcp_keys').get()).includes(key))
const rpc=(key,method,params={},id=1)=>handleAnalystMcp(db,req('/mcp','POST',JSON.stringify({jsonrpc:'2.0',id,method,params}),{Authorization:'Bearer '+key,'Content-Type':'application/json'}))
assert.equal((await rpc('invalid','tools/list')).status,401)
assert.equal((await rpc(key,'initialize',{protocolVersion:'2025-06-18'})).status,200)
const list=await (await rpc(key,'tools/list')).json()
assert.equal(list.result.tools.length,17)
assert(analystTools.every(t=>t.annotations.readOnlyHint&&!t.annotations.destructiveHint))
assert.equal((await (await rpc(key,'tools/call',{name:'delete_order',arguments:{}})).json()).error.code,-32602)
assert.equal((await (await rpc(key,'tools/call',{name:'sales_summary',arguments:{sql:'DELETE FROM orders'}})).json()).error.code,-32602)
assert.throws(()=>analystReadDb(db).prepare('WITH x AS (SELECT 1) DELETE FROM orders'))
assert.equal(analystReadDb(db).prepare('SELECT 1').run,undefined)
assert.equal(analystReadDb(db).batch,undefined)
assert.equal((await rpc(key,'tools/list')).headers.get('cache-control'),'no-store')
assert(!(await (await handleAnalystKey(db,req('/api/analyst-mcp'),admin)).text()).includes(key))
const next=(await (await create()).text()).match(/ord_mcp_[a-f0-9]{64}/)[0]
assert.notEqual(key,next);assert.equal((await rpc(key,'tools/list')).status,401)
sql.exec("UPDATE app_users SET is_active=0");assert.equal((await rpc(next,'tools/list')).status,401)
sql.exec("UPDATE app_users SET is_active=1")
await handleAnalystKey(db,req('/api/analyst-mcp','POST',new URLSearchParams({action:'revoke'}),{Origin:base}),admin)
assert.equal((await rpc(next,'tools/list')).status,401)
assert(analystReadDb(db).prepare('PRAGMA table_info(app_users)'))
assert.throws(()=>analystReadDb(db).prepare('PRAGMA writable_schema=1'))
const {weekPeriods,reportDays,reportPage}=await import('../worker/domains/analyst-reports.ts')
assert.deepEqual(weekPeriods('2026-12-07'),{week:{startDate:'2026-11-30',endDate:'2026-12-06'},previous:{startDate:'2026-11-23',endDate:'2026-11-29'},month:{startDate:'2026-12-01',endDate:'2026-12-06'}})
assert.equal(weekPeriods('2026-12-06').week.endDate,'2026-11-29')
assert.throws(()=>weekPeriods('2026-12-07','2026-12-07'))
assert.equal(reportDays('2026-11-30','2026-12-06').length,7)
assert.equal(reportPage([1,2,3],{offset:1,limit:1}).hasMore,true)
console.log('ANALYST_MCP_KEY_ISOLATION_REVOCATION_AND_READ_ONLY_PASS')

const jsonInfo=await (await handleAnalystKey(db,req('/api/analyst-mcp','GET',undefined,{Accept:'application/json'}),admin)).json()
assert.equal(jsonInfo.active,false);assert.equal(jsonInfo.key,undefined)
const jsonKey=await (await handleAnalystKey(db,req('/api/analyst-mcp','POST',new URLSearchParams({action:'issue'}),{Origin:base,Accept:'application/json'}),admin)).json()
assert.equal(jsonKey.active,true);assert.match(jsonKey.key,/^ord_mcp_[a-f0-9]{64}$/)
assert.equal((await (await handleAnalystKey(db,req('/api/analyst-mcp','GET',undefined,{Accept:'application/json'}),admin)).json()).key,undefined)
assert.equal((await handleAnalystKey(db,req('/api/analyst-mcp','GET',undefined,{Accept:'application/json'}),{...admin,role:'manager'})).status,403)
assert.equal((await (await handleAnalystKey(db,req('/api/analyst-mcp','POST',new URLSearchParams({action:'revoke'}),{Origin:base,Accept:'application/json'}),admin)).json()).active,false)
