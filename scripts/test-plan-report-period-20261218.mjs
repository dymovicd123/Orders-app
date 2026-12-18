import assert from 'node:assert/strict'
import fs from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { stripTypeScriptTypes } from 'node:module'

// Execute the actual listPlans implementation against SQLite, with only D1 and text/date helpers adapted.
const source = fs.readFileSync('worker/domains/team.ts', 'utf8')
const start = source.indexOf('export async function listPlans(')
const end = source.indexOf('export async function saveManagerPlan(', start)
assert.ok(start >= 0 && end > start)
const body = stripTypeScriptTypes(source.slice(start, end).replace('export async function', 'async function'))
const listPlans = new Function('parseReportDateRange', 'mapSqlRows', 'cleanText', 'toInt', 'normalizeManagerColor',
  body + '\nreturn listPlans')(
    url => ({ startDate: url.searchParams.get('startDate'), endDate: url.searchParams.get('endDate') }),
    result => result.results, value => String(value ?? ''), (value, fallback) => value == null ? fallback : Math.trunc(Number(value)),
    value => value || '#475569')
const db = new DatabaseSync(':memory:')
db.exec(`
  CREATE TABLE managers(id INTEGER PRIMARY KEY, name TEXT, color_key TEXT);
  CREATE TABLE orders(id INTEGER PRIMARY KEY, manager_id INTEGER, order_status TEXT, sales_channel TEXT, order_date TEXT);
  CREATE TABLE payments(order_id INTEGER, payment_date TEXT, amount INTEGER);
  CREATE TABLE returns(order_id INTEGER, manager_id INTEGER, return_date TEXT, amount INTEGER, status TEXT);
  CREATE TABLE plans(id INTEGER PRIMARY KEY, period_start TEXT, period_end TEXT, manager_id INTEGER,
    planned_amount INTEGER, salary_base INTEGER, bonus_hit_percent INTEGER, bonus_miss_percent INTEGER,
    bonus_amount INTEGER, total_salary INTEGER, comment TEXT);
  CREATE TABLE department_plans(id INTEGER PRIMARY KEY, period_start TEXT, period_end TEXT, planned_amount INTEGER, comment TEXT);
  INSERT INTO managers VALUES (1,'A',NULL),(2,'B',NULL),(3,'C',NULL),(4,'No plan',NULL),(5,'Empty',NULL);
  INSERT INTO orders VALUES (1,1,'active','retail','2026-11-30'),(2,2,'active','retail','2026-12-01'),
    (3,3,'closed','retail','2026-12-01'),(4,4,'active','retail','2026-12-01'),
    (5,1,'deleted','retail','2026-12-01'),(6,1,'active','wholesale','2026-12-01'),(7,NULL,'active','retail','2026-12-01');
  INSERT INTO payments VALUES (1,'2026-11-30',500),(1,'2026-12-01',2775050),(1,'2026-12-17',321500),
    (2,'2026-12-16',2531000),(3,'2026-12-15',1614000),(3,'2026-12-31',123000),
    (4,'2026-12-15',49500),(5,'2026-12-15',999999),(6,'2026-12-15',999999),
    (1,'2027-01-01',500);
  INSERT INTO returns VALUES (1,NULL,'2026-12-01',45000,NULL),(1,1,'2026-12-17',30000,'completed'),
    (2,2,'2026-12-16',15000,'completed'),(3,NULL,'2026-12-15',95000,'completed'),
    (1,1,'2026-12-15',999999,'cancelled'),(5,1,'2026-12-15',999999,'completed'),
    (6,1,'2026-12-15',999999,'completed');
  INSERT INTO plans VALUES (1,'2026-12-01','2026-12-31',1,5000000,100000,5,3,0,0,NULL),
    (2,'2026-12-01','2026-12-31',2,5000000,100000,5,3,0,0,NULL),
    (3,'2026-12-01','2026-12-31',3,5000000,100000,5,3,0,0,NULL),
    (5,'2026-12-01','2026-12-31',5,5000000,100000,5,3,0,0,NULL),
    (6,'2026-11-15','2026-12-10',1,5000000,100000,5,3,0,0,NULL),
    (7,'2026-12-15','2027-01-15',1,5000000,100000,5,3,0,0,NULL);
  INSERT INTO department_plans VALUES (1,'2026-12-01','2026-12-31',15000000,NULL),
    (2,'2026-11-15','2026-12-10',15000000,NULL),(3,'2026-12-15','2027-01-15',15000000,NULL);
`)
const d1 = { prepare(sql) { return { bind(...args) { return { async all() { return { results: db.prepare(sql).all(...args) } } } } } } }
async function report(start, end) {
  return listPlans(d1, new URL('https://test.invalid/api/plans?startDate=' + start + '&endDate=' + end))
}
function values(row) {
  return [row.factAmount + row.returnAmount, row.returnAmount, row.factAmount]
}
function byId(rows, id) { const row = rows.find(row => row.id === id); assert.ok(row, 'missing plan '+id); return row }
function assertCash(row, managerId) {
  const managerFilter = managerId == null ? '' : ' AND o.manager_id = ?'
  const returnFilter = managerId == null ? '' : ' AND COALESCE(r.manager_id,o.manager_id) = ?'
  const args = managerId == null ? [row.factStart, row.factEnd] : [row.factStart, row.factEnd, managerId]
  const paid = db.prepare("SELECT COALESCE(SUM(p.amount),0) AS v FROM payments p JOIN orders o ON o.id=p.order_id WHERE p.payment_date BETWEEN ? AND ? AND o.order_status<>'deleted' AND o.sales_channel='retail'" + managerFilter).get(...args).v
  const returned = db.prepare("SELECT COALESCE(SUM(r.amount),0) AS v FROM returns r JOIN orders o ON o.id=r.order_id WHERE r.return_date BETWEEN ? AND ? AND COALESCE(r.status,'completed')<>'cancelled' AND o.order_status<>'deleted' AND o.sales_channel='retail'" + returnFilter).get(...args).v
  assert.deepEqual(values(row), [paid, returned, paid-returned])
}
let r = await report('2026-12-01','2026-12-16')
let a = byId(r.managerPlans,1), b = byId(r.managerPlans,2), c = byId(r.managerPlans,3), d = byId(r.departmentPlans,1)
assert.deepEqual(values(a),[2775050,45000,2730050])
assert.deepEqual(values(b),[2531000,15000,2516000])
assert.deepEqual(values(c),[1614000,95000,1519000])
assert.deepEqual(values(d),[6969550,155000,6814550])
assert.equal(a.plannedAmount,5000000)
assert.equal(a.periodEnd,'2026-12-31')
assert.equal(a.factStart,'2026-12-01')
assert.equal(a.factEnd,'2026-12-16')
assert.equal(a.bonusAmount,81902)
assert.equal(a.totalSalary,181902)
assert.equal(d.plannedAmount,15000000)
assert.equal(byId(r.managerPlans,6).factEnd,'2026-12-10')
assert.equal(byId(r.managerPlans,7).factStart,'2026-12-15')
assert.deepEqual(values(byId(r.managerPlans,5)),[0,0,0])
for (const range of [['2026-12-01','2026-12-16'],['2026-12-01','2026-12-31'],['2026-12-15','2026-12-15'],['2026-11-01','2027-02-01'],['2027-02-01','2027-02-28']]) {
  const result = await report(...range)
  for (const row of [...result.managerPlans, ...result.departmentPlans]) {
    assert.equal(row.factStart, row.periodStart > range[0] ? row.periodStart : range[0])
    assert.equal(row.factEnd, row.periodEnd < range[1] ? row.periodEnd : range[1])
    assertCash(row,row.managerId)
  }
}
r = await report('2026-12-01','2026-12-31')
assert.deepEqual(values(byId(r.departmentPlans,1)),[7414050,185000,7229050])
// A return attributed to another manager creates a legitimate negative fact. No fictitious receipts or negative bonus.
db.exec("INSERT INTO returns VALUES (2,1,'2026-12-16',400,'completed'); INSERT INTO payments VALUES (7,'2026-12-16',40);")
r = await report('2026-12-16','2026-12-16')
a = byId(r.managerPlans,1)
assert.deepEqual(values(a),[0,400,-400])
assert.equal(a.completionRate,-400/5000000)
assert.equal(a.bonusAmount,0)
assert.equal(a.totalSalary,100000)
assertCash(byId(r.departmentPlans,1))
r = await report('2027-02-01','2027-02-28')
assert.deepEqual(r.managerPlans,[])
assert.deepEqual(r.departmentPlans,[])
db.close()
console.log('PASS plan range: screenshot totals, both boundaries, overlapping and empty plans, operation date, retail-only, returns attribution, negative cash, bonus and unchanged target')
