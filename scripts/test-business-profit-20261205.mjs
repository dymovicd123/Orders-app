import assert from 'node:assert/strict'
import fs from 'node:fs'
import {DatabaseSync} from 'node:sqlite'
import {calculateBusinessProfit,parseProfitAmount,validProfitAmounts} from '../shared/business-profit.ts'
import {completedProfitPeriod,validProfitPeriod,profitCountsSql} from '../worker/domains/business-profit.ts'
import {performanceLinesWithSnapshotsSql} from '../worker/domains/business-performance.ts'
import {summarizePerformance} from '../shared/business-performance.ts'
import {buildProfitClosingXlsx} from '../src/features/inventory/views/warehouseReportExcel.ts'
import {buildProfitClosingDocx} from '../src/features/inventory/views/warehouseReportDocument.ts'
import {unzipSync} from 'fflate'
const amounts={revenue:1000000,cogs:400000,operating:100000,delivery:30000,commissions:20000,advertising:40000,workshop:0,otherExpenses:10000,otherIncome:5000,tax:25000}
const result=calculateBusinessProfit(amounts)
assert.deepEqual(result,{gross:600000,operating:410000,beforeTax:405000,net:380000,margin:38})
assert.equal(calculateBusinessProfit({...amounts,cogs:undefined}),null)
assert.equal(parseProfitAmount('100,25'),10025);assert.equal(parseProfitAmount(''),undefined);assert.equal(parseProfitAmount('1.999'),undefined)
assert.equal(validProfitAmounts({...amounts,extra:0}),false)
assert(!validProfitPeriod('2026-02-30','2026-03-01'));assert(!completedProfitPeriod('2026-12-05',new Date('2026-12-05T01:00:00Z')))
const db=new DatabaseSync(':memory:')
db.exec(`
CREATE TABLE orders(id INTEGER PRIMARY KEY,sales_channel TEXT,pricing_mode TEXT,order_status TEXT,shipping_status TEXT,shipping_date TEXT);
CREATE TABLE order_items(id INTEGER PRIMARY KEY,order_id INTEGER,variant_id INTEGER,product_id INTEGER,product_name_snapshot TEXT,quantity INTEGER,unit_price INTEGER,line_total INTEGER,wholesale_unit_cost_snapshot INTEGER);
CREATE TABLE order_dispatches(id INTEGER PRIMARY KEY,order_id INTEGER,status TEXT,dispatch_date TEXT);
CREATE TABLE order_dispatch_items(dispatch_id INTEGER,order_item_id INTEGER,source_type TEXT,variant_id INTEGER,quantity INTEGER,cancelled_quantity INTEGER DEFAULT 0,created_at TEXT);
CREATE TABLE catalog_products(id INTEGER,name TEXT,is_active INTEGER);
CREATE TABLE catalog_variants(id INTEGER,product_id INTEGER,stock_position_id INTEGER,category TEXT,is_active INTEGER);
CREATE TABLE catalog_stock_positions(id INTEGER,product_id INTEGER,is_active INTEGER);
CREATE TABLE catalog_execution_prices(stock_position_id INTEGER,category TEXT,cost_price INTEGER);
CREATE TABLE returns(order_id INTEGER,status TEXT,return_date TEXT);CREATE TABLE exchanges(order_id INTEGER,status TEXT,exchange_date TEXT);
INSERT INTO orders VALUES(1,'retail','itemized_v1','active','sent','2026-12-01'),(2,'wholesale','itemized_v1','active','sent','2026-12-01');
INSERT INTO order_items VALUES(1,1,1,1,'A',2,1000,2000,NULL),(2,2,1,1,'A',1,1000,1000,400);
INSERT INTO catalog_products VALUES(1,'A',1);INSERT INTO catalog_variants VALUES(1,1,1,'adult',1);INSERT INTO catalog_stock_positions VALUES(1,1,1);INSERT INTO catalog_execution_prices VALUES(1,'adult',400);
INSERT INTO order_dispatches VALUES(1,1,'sent','2026-12-01'),(2,1,'sent','2026-12-01'),(3,2,'sent','2026-12-01');
`)
db.exec(fs.readFileSync('migrations/0151_business_profit_period_close.sql','utf8'))
db.exec("INSERT INTO order_dispatch_items VALUES(1,1,'warehouse',1,1,0,'2026-12-01'); UPDATE catalog_execution_prices SET cost_price=600; INSERT INTO order_dispatch_items VALUES(2,1,'warehouse',1,1,0,'2026-12-01'),(3,2,'warehouse',1,1,0,'2026-12-01'); UPDATE catalog_execution_prices SET cost_price=999")
assert.equal(db.prepare('SELECT COUNT(*) n FROM retail_dispatch_cost_snapshots').get().n,2)
const lines=db.prepare(performanceLinesWithSnapshotsSql).all({'?1':'[1,2]'})
assert.equal(lines[0].snapshotCostTotal,1000)
assert.equal(lines[0].cost,999)
const p=summarizePerformance([{id:1,sales_channel:'retail',total_amount:2000,pricing_mode:'itemized_v1',changed:0}],lines,new Set())
assert.equal(p.retailHistorical.cost,1000);assert.equal(p.estimated.quantity,0)
db.exec('UPDATE order_dispatch_items SET cancelled_quantity=1 WHERE dispatch_id=2')
assert.equal(db.prepare(performanceLinesWithSnapshotsSql).all({'?1':'[1]'})[0].snapshotCostTotal,null)
assert.equal(db.prepare(profitCountsSql).get({'?1':'2026-12-01','?2':'2026-12-04'}).returnsCount,0)
const closing={id:1,revision:1,amounts,result,sources:{dds:[]},note:'Сверка',createdAt:'2026-12-05T01:00:00Z',actorId:1}
db.prepare("INSERT INTO business_profit_closings(period_start,period_end,revision,request_id,inputs_json,sources_json,note,actor_user_id,created_at) VALUES(?,?,?,?,?,?,?,?,?)").run('2026-12-01','2026-12-04',1,'test-request-123456',JSON.stringify(amounts),'{}','Сверка',1,closing.createdAt)
assert.throws(()=>db.exec("UPDATE business_profit_closings SET note='changed'"));assert.throws(()=>db.exec('DELETE FROM business_profit_closings'))
const args={startDate:'2026-12-01',endDate:'2026-12-04',closing}
const x=unzipSync(buildProfitClosingXlsx(args))
assert(new TextDecoder().decode(x['xl/worksheets/sheet1.xml']).includes('<v>3800</v>'))
const doc=await buildProfitClosingDocx(args)
assert(new TextDecoder().decode(unzipSync(new Uint8Array(await doc.arrayBuffer()))['word/document.xml']).includes('Чистая прибыль'))
console.log('BUSINESS_PROFIT_FORMULA_SNAPSHOTS_IMMUTABLE_CLOSING_EXPORTS_PASS')

const {handleProfitPeriod}=await import('../worker/domains/business-profit.ts')
const manager={id:2,role:'manager'},admin={id:1,role:'admin'}
const request=(method,body,end='2026-12-04')=>new Request('https://example.invalid/api/reports/business-profit?startDate=2026-12-01&endDate='+end,{method,...(body?{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})})
assert.equal((await handleProfitPeriod(null,request('GET'),manager)).status,403)
assert.equal((await handleProfitPeriod(null,request('GET'),null)).status,403)
const today=new Date(Date.now()+5*3600000).toISOString().slice(0,10)
assert.equal((await handleProfitPeriod(null,new Request('https://example.invalid/api/reports/business-profit?startDate='+today+'&endDate='+today,{method:'POST',body:JSON.stringify({amounts})}),admin)).status,409)
assert.equal((await handleProfitPeriod(null,request('POST',{amounts}),admin)).status,400)
console.log('BUSINESS_PROFIT_AUTH_AND_INCOMPLETE_INPUT_GUARDS_PASS')
