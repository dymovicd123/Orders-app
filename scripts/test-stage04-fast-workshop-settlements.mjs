import assert from 'node:assert/strict'
import fs from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import {
  postWorkshopSettlementPayment,reverseWorkshopSettlementPayment,postWorkshopManualDebt,reverseWorkshopManualDebt,correctWorkshopDebt,
  readWorkshopSettlementSummary,readWorkshopSettlementLedger,
} from '../worker/domains/workshop-settlements.ts'

const d=new DatabaseSync(':memory:')
d.exec(fs.readFileSync('migrations/0083_v72_workshop_settlement_foundation.sql','utf8'))
d.exec(fs.readFileSync('migrations/0107_v72_workshop_settlement_payment_method.sql','utf8'))
d.exec("CREATE TABLE workshop_settlement_capture_control(id INTEGER PRIMARY KEY,enabled INTEGER NOT NULL);INSERT INTO workshop_settlement_capture_control VALUES(1,1)")
let queries=[]
const db={
  prepare(sql){
    queries.push(sql)
    let args=[]
    return {bind(...values){args=values;return this},
      async first(){return d.prepare(sql).get(...args)??null},
      async all(){return {results:d.prepare(sql).all(...args)}},
      async run(){return {meta:d.prepare(sql).run(...args)}},
    }
  }
}
const today=new Date(Date.now()+5*3600000).toISOString().slice(0,10)
const yesterday=new Date(Date.parse(today+'T00:00:00Z')-86400000).toISOString().slice(0,10)
const ins=d.prepare(`INSERT INTO workshop_settlement_events
 (event_key,event_type,business_date,occurred_at,workshop_task_id,order_id,product_name_snapshot,
 quantity,unit_cost,amount_delta,related_event_id)
 VALUES(?,?,?,?,?,?,?,?,?,?,?)`)
ins.run('old','completion',yesterday,yesterday+'T10:00:00Z',1,1,'Старый шапан',2,3000,6000,null)
ins.run('old-unknown','completion',yesterday,yesterday+'T10:00:00Z',2,1,'Старое платье',1,null,null,null)
ins.run('late-cost','price_adjustment',today,today+'T10:00:00Z',2,1,'Старое платье',1,2000,2000,2)
ins.run('today','completion',today,today+'T10:00:00Z',3,1,'Новый шапан',1,5000,5000,null)
const rid='00000000-0000-4000-8000-000000000099'
const payment=await postWorkshopSettlementPayment(db,{requestId:rid,amount:2500},1)
assert.equal(payment.replayed,false)
const recorded=d.prepare('SELECT payment_method FROM workshop_settlement_events WHERE id=?').get(payment.id)
assert.equal(recorded.payment_method,null,'unknown payment source must remain explicitly unknown')
assert.equal((await postWorkshopSettlementPayment(db,{requestId:rid,amount:2500,method:''},1)).replayed,true)
await assert.rejects(postWorkshopSettlementPayment(db,{requestId:rid,amount:2500,method:'Kaspi Pay'},1),
  e=>e.code==='idempotency_conflict')
queries=[]
let summary=await readWorkshopSettlementSummary(db)
assert.equal(summary.ok,true)
assert.equal(summary.captureEnabled,true)
assert.equal(summary.confirmedDebt,10500)
assert.equal(summary.today.completed,5000,'late Catalog correction is not work completed today')
assert.equal(summary.today.costConfirmed,2000,'late cost separately reported')
assert.equal(summary.today.paid,2500)
assert.equal(summary.unresolvedPrices,0)
assert.equal(summary.recent[0].event_type,'payment')
assert.equal(queries.length,4,'summary must require schema preflight and only two business queries')
assert.equal(queries.filter(q=>q.includes('business_date BETWEEN')).length,0,'no date-scoped full ledger for overview')
assert.ok(!queries.some(q=>q.includes('LIMIT 51')),'no full 50-event page for overview')
const range=new URL('https://example.test/api/workshop/settlements?from='+yesterday+'&to='+today)
const ledger=await readWorkshopSettlementLedger(db,range)
assert.equal(ledger.confirmedDebt,10500)
const currentDay=ledger.days.find(row=>row.date===today)
assert.equal(currentDay.completed,5000)
assert.equal(currentDay.costConfirmed,2000)
assert.equal(currentDay.paid,2500)
assert.equal(ledger.days.find(row=>row.date===yesterday).completed,6000)
const priceDetail=ledger.events.find(row=>row.event_type==='price_adjustment')
assert.equal(priceDetail.source_business_date,yesterday)
assert.equal(priceDetail.product_name_snapshot,'Старое платье')
assert.equal(priceDetail.quantity,1)
assert.equal(priceDetail.unit_cost,2000)
assert.equal(priceDetail.related_event_id,2)
assert.equal(summary.recent.find(x=>x.event_type==='price_adjustment').source_business_date,yesterday)

const workOnly=await readWorkshopSettlementLedger(db,new URL(range.toString()+'&scope=work'))
assert.ok(workOnly.events.length>0)
assert.ok(workOnly.events.every(x=>['completion','completion_reversal','price_adjustment'].includes(x.event_type)))
assert.ok(workOnly.events.some(x=>x.event_type==='price_adjustment'))
assert.ok(workOnly.events.every(x=>x.event_type!=='payment'))
await assert.rejects(readWorkshopSettlementLedger(db,new URL(range.toString()+'&scope=invalid')),
  e=>e.code==='invalid_history_scope')


const reversed=await reverseWorkshopSettlementPayment(db,payment.id,{reason:'Тестовая ошибка'},1)
assert.equal(reversed.replayed,false)
summary=await readWorkshopSettlementSummary(db)
assert.equal(summary.confirmedDebt,13000)
assert.equal(summary.today.paymentCorrections,2500)
assert.equal(summary.today.costConfirmed,2000)
// Financial history must explain a work reversal through the original frozen
// item/quantity/cost, without modifying that original event or inventing money.
ins.run('work-return','completion_reversal',today,today+'T12:00:00Z',1,1,null,null,null,-6000,1)
summary=await readWorkshopSettlementSummary(db)
assert.equal(summary.confirmedDebt,7000)
assert.equal(summary.today.completed,5000)
assert.equal(summary.today.completionCorrections,-6000)
assert.equal(summary.recent[0].product_name_snapshot,'Старый шапан')
assert.equal(summary.recent[0].source_business_date,yesterday)
assert.equal(summary.recent[0].quantity,2)
assert.equal(summary.recent[0].unit_cost,3000)
const explained=await readWorkshopSettlementLedger(db,range)
const workReturn=explained.events.find(row=>row.event_type==='completion_reversal')
assert.equal(workReturn.related_event_id,1)
assert.equal(workReturn.source_business_date,yesterday)
assert.equal(workReturn.product_name_snapshot,'Старый шапан')
assert.equal(workReturn.quantity,2)
assert.equal(workReturn.unit_cost,3000)
const reversedPayment=explained.events.find(row=>row.event_type==='payment_reversal')
assert.equal(reversedPayment.related_event_id,payment.id)
assert.equal(reversedPayment.comment,'Тестовая ошибка')
assert.equal(reversedPayment.source_business_date,today)
const todayReconciled=explained.days.find(day=>day.date===today)
assert.equal(todayReconciled.completionCorrections,-6000)
assert.equal(todayReconciled.netChange,1000) // 5000 + 2000 - 6000 + refunded 2500, paid 2500 => 1000
assert.equal(explained.confirmedDebt,7000)

await assert.rejects(postWorkshopSettlementPayment(db,{requestId:'00000000-0000-4000-8000-000000000100',amount:7001},1),
  e=>e.code==='payment_exceeds_debt')

// Display tests: short home request, full/partial payout, optional method,
// clear debt before approval and hidden full filters/ledger until chosen.
const ui=fs.readFileSync('src/features/workshop/WorkshopSettlementsPanel.tsx','utf8')
const style=fs.readFileSync('src/styles/stage04-workshop-settlements.css','utf8')
const worker=fs.readFileSync('worker/index.ts','utf8')
assert.match(ui,/\/api\/workshop\/settlements\/summary/)
assert.match(ui,/if\(view==='home'\)return/)
assert.match(ui,/Выплатили полностью/)
assert.match(ui,/Выплатили часть/)
assert.match(ui,/Подтвердить выплату/)
// The original Stage04 optional-method UI is tested in frozen historical
// replays. The current approved payout screen intentionally has no payment
// method chooser: only amount and optional comment. Both must be explicit.
if (ui.includes('Дополнительно (необязательно)')) {
  assert.match(ui,/Не указывать/,'Historical optional-method selector disappeared')
} else {
  assert.match(ui,/Сумма выплаты, тенге/,'Current simple payout must retain its amount field')
  assert.match(ui,/const body=\{amount:amountValue,comment:comment\.trim\(\)\}/,
    'Current payout must not send a payment-method choice')
  assert.doesNotMatch(ui,/ws-payment-method/,'Current payout must not restore the removed payment-method selector')
}
assert.match(ui,/costConfirmed/)
assert.match(ui,/Уточнена стоимость/)
assert.match(ui,/Подтвердить начисление/)
assert.match(ui,/paymentIdempotency/)
assert.match(ui,/source_business_date/)
assert.match(ui,/Операции дня →/)
assert.match(ui,/openDayHistory\(day.date\)/)
assert.match(ui,/Возвраты в работу/)
assert.match(ui,/Изменение долга/)
assert.match(ui,/Причина отмены:/)
assert.match(ui,/setDetails\(null\)/)
assert.match(ui,/generation!==detailGeneration.current/)

assert.match(ui,/const amountValue=Number\(amountDraft\)/,'full payout amount stays frozen while form is open')
assert.match(style,/ws-fast-overview/)
assert.match(style,/workshop-channel-tabs:has\(> \.is-settlements\)/)
assert.match(worker,/\/api\/workshop\/settlements\/summary/)
assert.match(worker,/requireAdminUser\(authUser/)
const manualRequest='00000000-0000-4000-8000-000000000123'
const manual=await postWorkshopManualDebt(db,{requestId:manualRequest,amount:1200},1)
assert.equal(manual.replayed,false)
assert.equal((await postWorkshopManualDebt(db,{requestId:manualRequest,amount:1200,comment:''},1)).replayed,true)
await assert.rejects(postWorkshopManualDebt(db,{requestId:manualRequest,amount:1300},1),e=>e.code==='idempotency_conflict')
await assert.rejects(postWorkshopManualDebt(db,{requestId:'00000000-0000-4000-8000-000000000124',amount:0},1),e=>e.code==='invalid_payment_amount')
summary=await readWorkshopSettlementSummary(db)
assert.equal(summary.confirmedDebt,8200)
assert.equal(summary.today.completed,5000)
assert.equal(summary.today.paid,2500)
assert.equal(summary.recent[0].event_key,'workshop:manual-debt:'+manualRequest)
let manualLedger=await readWorkshopSettlementLedger(db,range)
assert.equal(manualLedger.days.find(row=>row.date===today).manualChange,1200)
assert.equal(manualLedger.events.find(e=>e.id===manual.id).isReversed,0)
await assert.rejects(reverseWorkshopManualDebt(db,payment.id,{reason:'Wrong kind'},1),e=>e.code==='manual_debt_not_found')
const undo=await reverseWorkshopManualDebt(db,manual.id,{reason:'Ошибочный долг'},1)
assert.equal(undo.replayed,false)
assert.equal((await reverseWorkshopManualDebt(db,manual.id,{reason:'Ошибочный долг'},1)).replayed,true)
assert.equal((await readWorkshopSettlementSummary(db)).confirmedDebt,7000)
manualLedger=await readWorkshopSettlementLedger(db,range)
assert.equal(manualLedger.days.find(row=>row.date===today).manualChange,0)
assert.equal(manualLedger.events.find(e=>e.id===manual.id).isReversed,1)
assert.match(ui,/Добавить долг/)
assert.match(worker,/Ручное начисление долга доступно только администратору/)
const corrId=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0')
const corr={requestId:corrId(201),expectedBalance:7000,newDebt:3000,reason:'Сверка с цехом'}
await assert.rejects(correctWorkshopDebt(db,{...corr,reason:''},1),e=>e.status===400)
await assert.rejects(correctWorkshopDebt(db,{...corr,newDebt:-1},1),e=>e.status===400)
const savedCorrection=await correctWorkshopDebt(db,corr,1)
assert.equal(savedCorrection.replayed,false)
assert.equal((await correctWorkshopDebt(db,corr,1)).replayed,true)
await assert.rejects(correctWorkshopDebt(db,{...corr,expectedBalance:8000,newDebt:4000},1),e=>e.code==='idempotency_conflict')
await assert.rejects(correctWorkshopDebt(db,{...corr,requestId:corrId(202)},1),e=>e.code==='stale_debt_balance')
summary=await readWorkshopSettlementSummary(db)
assert.equal(summary.confirmedDebt,3000)
assert.equal(summary.today.completed,5000)
assert.equal(summary.today.paid,2500)
assert.equal(summary.recent[0].amount_delta,-4000)
assert.deepEqual(JSON.parse(summary.recent[0].details_snapshot),{expectedBalance:7000,newDebt:3000})
const attempts=await Promise.allSettled([correctWorkshopDebt(db,{requestId:corrId(203),expectedBalance:3000,newDebt:5000,reason:'Уточнённый долг'},1),correctWorkshopDebt(db,{requestId:corrId(204),expectedBalance:3000,newDebt:0,reason:'Другая сверка'},1)])
assert.equal(attempts.filter(x=>x.status==='fulfilled').length,1)
const current=(await readWorkshopSettlementSummary(db)).confirmedDebt
if(current>0)await correctWorkshopDebt(db,{requestId:corrId(205),expectedBalance:current,newDebt:0,reason:'Обнуление по сверке'},1)
assert.equal((await readWorkshopSettlementSummary(db)).confirmedDebt,0)
await correctWorkshopDebt(db,{requestId:corrId(206),expectedBalance:0,newDebt:1500,reason:'Уточнение остатка'},1)
assert.equal((await readWorkshopSettlementSummary(db)).confirmedDebt,1500)
assert.equal((await readWorkshopSettlementLedger(db,range)).days.find(r=>r.date===today).manualChange,-5500)
assert.match(ui,/Скорректировать долг/)
assert.match(worker,/Корректировка долга доступна только администратору/)
d.close()
console.log('STAGE04 FAST SETTLEMENTS PASSED — optional method, no duplicate retries, lazy overview, distinct late pricing, safe full/partial UX and reversals')
