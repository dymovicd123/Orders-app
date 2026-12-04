import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { clientOrderMoney } from '../src/features/clients/clientOrderMoney.ts'
import { dashboardPaceDates, calculateDashboardPace, dashboardPaceCashSql } from '../worker/domains/dashboard-pace.ts'

const base={total_amount:35000,debt_amount:0,return_amount:0,returns:[]}
assert.deepEqual(clientOrderMoney(base),{total:35000,debt:0,refund:0,hasReturn:false,retainedReturnCount:0})
assert.equal(clientOrderMoney({...base,total_amount:0,return_amount:35000}).hasReturn,true)
assert.equal(clientOrderMoney({...base,total_amount:0,return_amount:35000}).debt,0)
const partial=clientOrderMoney({...base,total_amount:30000,return_amount:5000,debt_amount:2000})
assert.equal(partial.refund,5000)
assert.equal(partial.debt,2000)
assert.equal(clientOrderMoney({...base,returns:[{status:'completed',amount:0}]}).hasReturn,true)
assert.equal(clientOrderMoney({...base,returns:[{status:'cancelled',amount:35000}]}).hasReturn,false)
assert.equal(clientOrderMoney({...base,retained_only:true,retained_return_count:1}).hasReturn,false)
assert.equal(clientOrderMoney({...base,retained_only:true,retained_return_count:1}).retainedReturnCount,1)
assert.equal(clientOrderMoney({...base,debt_amount:-500}).debt,0)

const date=dashboardPaceDates('2026-11-26')
assert.deepEqual(date,{today:'2026-11-26',elapsedDays:26,daysInMonth:30,remainingDays:4,comparisonDays:26,currentStart:'2026-11-01',currentComparisonEnd:'2026-11-26',previousStart:'2026-10-01',previousEnd:'2026-10-26'})
const pace=calculateDashboardPace(date,11400000,24000000,11400000,10000000)
assert.equal(pace.averagePerDay,438462)
assert.equal(pace.forecast,13153846)
assert.equal(pace.requiredPerDay,3150000)
assert.equal(pace.comparisonChange,.14)
assert.equal(pace.elapsedFraction,26/30)
assert.equal(calculateDashboardPace(date,11400000,0,0,0).requiredPerDay,null)
assert.equal(calculateDashboardPace(date,11400000,0,0,0).forecastPlanFraction,null)
assert.equal(calculateDashboardPace(date,26000000,24000000,0,0).requiredPerDay,0)
assert.equal(calculateDashboardPace(dashboardPaceDates('2026-11-30'),1000,2000,0,0).requiredPerDay,null)
assert.equal(calculateDashboardPace(date,0,100,10,0).comparisonChange,null)
assert.equal(calculateDashboardPace(date,0,100,10,-10).comparisonChange,null)
assert.equal(dashboardPaceDates('2026-03-31').previousEnd,'2026-02-28')
assert.equal(dashboardPaceDates('2026-03-31').currentComparisonEnd,'2026-03-28')
assert.equal(dashboardPaceDates('2028-03-31').previousEnd,'2028-02-29')
assert.equal(dashboardPaceDates('2027-01-01').previousStart,'2026-12-01')
assert.equal(dashboardPaceDates('2027-01-01').previousEnd,'2026-12-01')
assert.equal(calculateDashboardPace(date,-400,100,0,100).requiredPerDay,125)

const db=new DatabaseSync(':memory:')
db.exec(`
 CREATE TABLE orders(id INTEGER PRIMARY KEY,order_status TEXT);
 CREATE TABLE payments(order_id INTEGER,payment_date TEXT,amount INTEGER);
 CREATE TABLE returns(order_id INTEGER,return_date TEXT,amount INTEGER,status TEXT);
 INSERT INTO orders VALUES(1,'active'),(2,'archived'),(3,'deleted');
 ALTER TABLE orders ADD COLUMN sales_channel TEXT NOT NULL DEFAULT 'retail';
 INSERT INTO orders VALUES(99,'active','wholesale');
 INSERT INTO payments VALUES(99,'2026-11-02',99999);
 INSERT INTO payments VALUES(1,'2026-10-26',1000),(1,'2026-10-27',5000),(2,'2026-10-01',2000),(3,'2026-10-01',9000),(1,'2026-11-01',2000);
 INSERT INTO returns VALUES(1,'2026-10-26',300,'completed'),(1,'2026-10-26',800,'cancelled'),(2,'2026-10-26',200,NULL),(3,'2026-10-26',800,'completed'),(1,'2026-10-27',500,'completed');
`)
assert.equal(db.prepare(dashboardPaceCashSql).get('2026-10-01','2026-10-26','2026-10-01','2026-10-26').net_cash,2500)
assert.equal(db.prepare(dashboardPaceCashSql).get('2026-11-01','2026-11-26','2026-11-01','2026-11-26').net_cash,2000)
db.close()

const read=p=>readFileSync(p,'utf8')
const client=read('src/features/sections/ClientsSection.tsx')
assert(client.includes('clientSummary.totalReturns')&&client.includes('client.returnAmount')&&client.includes('selectedClientSummary.returnAmount'))
assert(client.includes('money.hasReturn')&&client.includes('money.debt > 0')&&client.includes('Возврат / отмена без выплаты'))
assert(!client.includes('/ долг {formatMoney(order.debt_amount)}'))
const app=read('src/App.tsx')
assert(!app.includes('Заказы по текущему фильтру.')&&!app.includes('Рабочее подключение'))
const dash=read('src/features/sections/DashboardSection.tsx')
assert(dash.includes('Прогноз на конец месяца')&&dash.includes('Нужно в день до конца месяца')&&dash.includes('К прошлому месяцу'))
assert(dash.includes('Сегодня включено в расчёт и ещё не завершено'))
const worker=read('worker/domains/inventory-read.ts')
assert(worker.includes('const paceDates = dashboardPaceDates(today)')&&worker.includes('paceDates.currentComparisonEnd === today')&&worker.includes('monthNetCash'))
assert(worker.includes('paceDates, monthNetCash, toInt(monthPlanRow?.plan_amount, 0)'))
console.log('CLIENT_RETURN_AND_DASHBOARD_PACE_PASS: independent debt/refunds, cancellation/archives, date bounds, net cash parity, leap years, missing plan, previous zero, old cards removed')
