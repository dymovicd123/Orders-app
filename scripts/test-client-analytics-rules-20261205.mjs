import assert from 'node:assert/strict'
import {calendarTrendWindows} from '../shared/warehouse-model-trends.ts'
import {expenseGroup,automaticProfit} from '../shared/automatic-profit.ts'
import {unifiedCoverageMetrics} from '../worker/domains/warehouse-stock-coverage.ts'
const now=new Date('2026-12-05T17:00:00Z')
assert.deepEqual(calendarTrendWindows(now,'2026-12'),{current:{start:'2026-12-01',end:'2026-12-05'},previous:{start:'2026-11-01',end:'2026-11-05'}})
assert.deepEqual(calendarTrendWindows(now,'2026-11'),{current:{start:'2026-11-01',end:'2026-11-30'},previous:{start:'2026-10-01',end:'2026-10-31'}})
assert.equal(expenseGroup('Зарплата — остальные','Программист'),'payroll')
assert.equal(expenseGroup('Упаковка','Пакет'),'packaging')
assert.equal(expenseGroup('Закуп товара','Закуп - пакет'),'packaging')
assert.equal(expenseGroup('Помещение','Охрана'),'premises')
assert.equal(expenseGroup('Помещение','Ремонт и оборудование'),'unclassified')
const r={active:1,stockRows:1,physical:2,reserved:0,activeReserved:0,issued:4,regularRetailIssued:4,regularRetailDays:2,regularRetailOrders:2}
assert.equal(unifiedCoverageMetrics(r,true,true).hitWarning,true)
assert.equal(unifiedCoverageMetrics({...r,physical:3},true,true).hitWarning,undefined)
console.log('CLIENT_ANALYTICS_REQUIREMENTS_PASS')
