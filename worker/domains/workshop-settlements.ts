// Stage04-C: one shared Workshop ledger (ordinary + Kaspi).
// Server-owned debt, payment and reversal logic; no user-supplied balance or date.
import { cleanText } from '../core/text.ts'

export class WorkshopSettlementError extends Error {
  readonly status: number
  readonly code: string
  constructor(message: string, status = 409, code = 'workshop_settlement_conflict') {
    super(message)
    this.name = 'WorkshopSettlementError'
    this.status = status
    this.code = code
  }
}

type SettlementInput = { requestId?: unknown; amount?: unknown; method?: unknown; comment?: unknown }
type ReversalInput = { reason?: unknown }
type ActivationInput = { openingDebt?: unknown }
type PaymentRow = {
  id: number; event_key: string; amount_delta: number; payment_method: string | null;
  comment: string | null; actor_user_id: number | null; related_event_id: number | null;
  event_type: string; business_date: string
}

function validMoney(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0 || value > 1_000_000_000_000) {
    throw new WorkshopSettlementError('Укажите положительную сумму выплаты в целых тенге.', 400, 'invalid_payment_amount')
  }
  return value
}

function validRequestId(value: unknown): string {
  const id = cleanText(value)
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    throw new WorkshopSettlementError('Для безопасной записи выплаты требуется уникальный идентификатор запроса.', 400, 'idempotency_required')
  }
  return id.toLowerCase()
}

function validatedText(value: unknown, label: string, maxLength: number, required: boolean): string {
  const result = cleanText(value)
  if (result.length > maxLength || (required && !result)) {
    throw new WorkshopSettlementError(label, 400, 'invalid_settlement_input')
  }
  return result
}

function requireActor(actorId: number): void {
  if (!Number.isSafeInteger(actorId) || actorId <= 0) {
    throw new WorkshopSettlementError('Не удалось определить сотрудника.', 403, 'actor_required')
  }
}

export async function assertWorkshopSettlementSchema(db: D1Database): Promise<boolean> {
  try {
    await db.prepare('SELECT payment_method FROM workshop_settlement_events LIMIT 1').first()
    const row = await db.prepare('SELECT enabled FROM workshop_settlement_capture_control WHERE id=1').first<{ enabled: number }>()
    if (!row) throw new Error('capture control missing')
    return Number(row.enabled) === 1
  } catch {
    throw new WorkshopSettlementError('Расчёты с цехом ещё не подготовлены. Сообщите администратору.', 503, 'workshop_settlement_schema_not_ready')
  }
}

async function findPaymentByKey(db: D1Database, key: string): Promise<PaymentRow | null> {
  return await db.prepare(
    'SELECT id,event_key,event_type,amount_delta,payment_method,comment,actor_user_id,related_event_id,business_date FROM workshop_settlement_events WHERE event_key=?'
  ).bind(key).first<PaymentRow>()
}

function assertExistingPayment(row: PaymentRow, amount: number, method: string, comment: string, actorId: number) {
  if (row.event_type !== 'payment' || row.amount_delta !== -amount
    || cleanText(row.payment_method) !== method || cleanText(row.comment) !== comment
    || Number(row.actor_user_id) !== actorId) {
    throw new WorkshopSettlementError('Этот идентификатор уже использован для другой выплаты.', 409, 'idempotency_conflict')
  }
}

// One-time launch: preserve the immutable ledger and do not backfill old ready items.
export async function activateWorkshopSettlements(db:D1Database,input:ActivationInput,actorId:number) {
  requireActor(actorId)
  const debt=input.openingDebt
  if(typeof debt!=='number'||!Number.isSafeInteger(debt)||debt<0||debt>1_000_000_000_000)
    throw new WorkshopSettlementError('Введите начальный долг в целых тенге (можно 0).',400,'invalid_opening_debt')
  const enabled=await assertWorkshopSettlementSchema(db)
  const key='workshop:opening-balance:v1'
  const existing=await db.prepare("SELECT amount_delta FROM workshop_settlement_events WHERE event_key=? AND event_type='opening_balance'")
    .bind(key).first<{amount_delta:number}>()
  if(enabled){
    if(existing&&Number(existing.amount_delta)===debt)return {ok:true,openingDebt:debt,replayed:true}
    throw new WorkshopSettlementError('Учёт уже включён. Повторная установка начального долга недоступна.',409,'already_activated')
  }
  if(await db.prepare('SELECT id FROM workshop_settlement_events LIMIT 1').first())
    throw new WorkshopSettlementError('В журнале уже есть операции. Сверьте их до запуска, чтобы не удвоить долг.',409,'nonempty_settlement_ledger')

  // Cloudflare D1 batch runs in a single transaction. Guard both statements for races.
  await db.batch([
    db.prepare(`INSERT INTO workshop_settlement_events
      (event_key,event_type,business_date,occurred_at,amount_delta,actor_user_id,comment)
      SELECT ?,'opening_balance',date('now','+5 hours'),
        strftime('%Y-%m-%dT%H:%M:%fZ','now'),?,?,'Начальный долг при запуске учёта'
      WHERE (SELECT enabled FROM workshop_settlement_capture_control WHERE id=1)=0
        AND NOT EXISTS(SELECT 1 FROM workshop_settlement_events)`).bind(key,debt,actorId),
    db.prepare(`UPDATE workshop_settlement_capture_control SET enabled=1,
      activated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
      WHERE id=1 AND enabled=0
        AND (SELECT COUNT(*) FROM workshop_settlement_events)=1
        AND EXISTS(SELECT 1 FROM workshop_settlement_events
          WHERE event_key=? AND event_type='opening_balance' AND amount_delta=?)`).bind(key,debt),
  ])
  const [active,recorded]=await Promise.all([
    assertWorkshopSettlementSchema(db),
    db.prepare("SELECT amount_delta FROM workshop_settlement_events WHERE event_key=? AND event_type='opening_balance'")
      .bind(key).first<{amount_delta:number}>(),
  ])
  if(!active||!recorded||Number(recorded.amount_delta)!==debt)
    throw new WorkshopSettlementError('Запуск не подтверждён. Обновите страницу и проверьте долг.',409,'activation_conflict')
  return {ok:true,openingDebt:debt,replayed:false}
}

export async function postWorkshopSettlementPayment(
  db: D1Database, input: SettlementInput, actorId: number
) {
  requireActor(actorId)
  const amount = validMoney(input.amount)
  const requestId = validRequestId(input.requestId)
  const method = validatedText(input.method, 'Способ выплаты слишком длинный.', 80, false)
  const comment = validatedText(input.comment, 'Комментарий к выплате слишком длинный.', 500, false)
  const eventKey = 'workshop:payment:' + requestId

  const enabled = await assertWorkshopSettlementSchema(db)
  const previous = await findPaymentByKey(db, eventKey)
  if (previous) {
    assertExistingPayment(previous, amount, method, comment, actorId)
    return { ok: true, id: previous.id, replayed: true }
  }
  if (!enabled) {
    throw new WorkshopSettlementError('Запись выплат ещё не включена. Сначала завершите настройку расчётов.', 409, 'settlements_not_active')
  }

  // One atomic conditional INSERT: the balance is read inside the same SQLite
  // write statement, so concurrent requests cannot independently spend it.
  // This is NOT SELECT -> application comparison -> unconditional INSERT.
  await db.prepare(`
    INSERT INTO workshop_settlement_events (
      event_key,event_type,business_date,occurred_at,amount_delta,
      payment_method,comment,actor_user_id
    )
    SELECT ?, 'payment', date('now','+5 hours'),
      strftime('%Y-%m-%dT%H:%M:%fZ','now'), ?, ?, ?, ?
    WHERE (SELECT enabled FROM workshop_settlement_capture_control WHERE id=1)=1
      AND (SELECT COALESCE(SUM(amount_delta),0) FROM workshop_settlement_events) >= ?
      AND NOT EXISTS (
        SELECT 1 FROM workshop_settlement_events WHERE event_key=?
      )
  `).bind(eventKey, -amount, method || null, comment || null, actorId, amount, eventKey).run()

  const inserted = await findPaymentByKey(db, eventKey)
  if (inserted) {
    assertExistingPayment(inserted, amount, method, comment, actorId)
    return { ok: true, id: inserted.id, replayed: false }
  }
  // A different request may have won a race or a cutover may have been disabled.
  if (!(await assertWorkshopSettlementSchema(db))) {
    throw new WorkshopSettlementError('Расчёты временно выключены. Обновите страницу.', 409, 'settlements_not_active')
  }
  throw new WorkshopSettlementError('Сумма выплаты больше текущего подтверждённого долга. Обновите расчёты.', 409, 'payment_exceeds_debt')
}

// Manual debt is not completed production, a payout, or a store cash entry.
export async function postWorkshopManualDebt(db:D1Database,input:SettlementInput,actorId:number){
  requireActor(actorId)
  const amount=validMoney(input.amount), requestId=validRequestId(input.requestId)
  const comment=validatedText(input.comment,'Комментарий слишком длинный.',500,false)
  const key='workshop:manual-debt:'+requestId
  const enabled=await assertWorkshopSettlementSchema(db)
  const previous=await findPaymentByKey(db,key)
  const check=(row:PaymentRow)=>{
    if(row.event_type!=='balance_adjustment'||row.amount_delta!==amount||
       cleanText(row.comment)!==comment||Number(row.actor_user_id)!==actorId)
      throw new WorkshopSettlementError('Этот номер уже использован для другого начисления.',409,'idempotency_conflict')
  }
  if(previous){check(previous);return {ok:true,id:previous.id,replayed:true}}
  if(!enabled)throw new WorkshopSettlementError('Учёт цеха ещё не включён.',409,'settlements_not_active')
  const result=await db.prepare(`
    INSERT INTO workshop_settlement_events(event_key,event_type,business_date,occurred_at,amount_delta,comment,actor_user_id)
    SELECT ?,'balance_adjustment',date('now','+5 hours'),strftime('%Y-%m-%dT%H:%M:%fZ','now'),?,?,?
    WHERE (SELECT enabled FROM workshop_settlement_capture_control WHERE id=1)=1
    AND NOT EXISTS(SELECT 1 FROM workshop_settlement_events WHERE event_key=?)
  `).bind(key,amount,comment||null,actorId,key).run()
  const saved=await findPaymentByKey(db,key)
  if(!saved)throw new WorkshopSettlementError('Не удалось сохранить долг. Обновите расчёты.',409,'settlements_not_active')
  check(saved)
  return {ok:true,id:saved.id,replayed:Number(result.meta?.changes||0)!==1}
}
// Set the reconciled debt by appending a signed correction, never a payout.
export async function correctWorkshopDebt(db:D1Database,input:{requestId?:unknown;expectedBalance?:unknown;newDebt?:unknown;reason?:unknown},actorId:number){
  requireActor(actorId)
  const expected=input.expectedBalance,target=input.newDebt
  if(typeof expected!=='number'||!Number.isSafeInteger(expected)||typeof target!=='number'||!Number.isSafeInteger(target)||target<0||target>1_000_000_000_000)
    throw new WorkshopSettlementError('Укажите корректную сумму долга в целых тенге.',400,'invalid_correction_amount')
  const delta=target-expected
  if(!Number.isSafeInteger(delta)||delta===0)throw new WorkshopSettlementError('Сумма долга не изменилась.',400,'invalid_correction_amount')
  const reason=validatedText(input.reason,'Укажите причину корректировки (не менее 5 символов).',500,true)
  if(reason.length<5)throw new WorkshopSettlementError('Укажите причину корректировки (не менее 5 символов).',400,'correction_reason_required')
  const key='workshop:debt-correction:'+validRequestId(input.requestId)
  const snapshot=JSON.stringify({expectedBalance:expected,newDebt:target})
  const read=()=>db.prepare('SELECT id,event_type,amount_delta,comment,actor_user_id,details_snapshot FROM workshop_settlement_events WHERE event_key=?').bind(key).first<PaymentRow & {details_snapshot:string|null}>()
  const check=(row:PaymentRow & {details_snapshot:string|null})=>{
    if(row.event_type!=='balance_adjustment'||row.amount_delta!==delta||cleanText(row.comment)!==reason||Number(row.actor_user_id)!==actorId||row.details_snapshot!==snapshot)
      throw new WorkshopSettlementError('Этот номер уже использован для другой корректировки.',409,'idempotency_conflict')
  }
  const enabled=await assertWorkshopSettlementSchema(db)
  const previous=await read()
  if(previous){check(previous);return {ok:true,id:previous.id,replayed:true}}
  if(!enabled)throw new WorkshopSettlementError('Учёт цеха ещё не включён.',409,'settlements_not_active')
  const result=await db.prepare(`
    INSERT INTO workshop_settlement_events(event_key,event_type,business_date,occurred_at,amount_delta,comment,actor_user_id,details_snapshot)
    SELECT ?,'balance_adjustment',date('now','+5 hours'),strftime('%Y-%m-%dT%H:%M:%fZ','now'),?,?,?,?
    WHERE (SELECT enabled FROM workshop_settlement_capture_control WHERE id=1)=1
      AND (SELECT COALESCE(SUM(amount_delta),0) FROM workshop_settlement_events)=?
      AND NOT EXISTS(SELECT 1 FROM workshop_settlement_events WHERE event_key=?)
  `).bind(key,delta,reason,actorId,snapshot,expected,key).run()
  const saved=await read()
  if(!saved)throw new WorkshopSettlementError('Долг изменился или учёт отключён. Закройте форму, обновите расчёты и проверьте сумму.',409,'stale_debt_balance')
  check(saved)
  return {ok:true,id:saved.id,replayed:Number(result.meta?.changes||0)!==1}
}

export async function reverseWorkshopManualDebt(db:D1Database,id:number,input:ReversalInput,actorId:number){
  requireActor(actorId)
  if(!Number.isSafeInteger(id)||id<=0)throw new WorkshopSettlementError('Начисление не найдено.',404,'manual_debt_not_found')
  const reason=validatedText(input.reason,'Укажите причину отмены (не менее 5 символов).',500,true)
  if(reason.length<5)throw new WorkshopSettlementError('Укажите причину отмены (не менее 5 символов).',400,'reversal_reason_required')
  const enabled=await assertWorkshopSettlementSchema(db)
  if(!enabled)throw new WorkshopSettlementError('Учёт цеха ещё не включён.',409,'settlements_not_active')
  const key='workshop:manual-debt-reversal:'+id
  const result=await db.prepare(`
    INSERT INTO workshop_settlement_events(event_key,event_type,business_date,occurred_at,amount_delta,comment,actor_user_id,related_event_id)
    SELECT ?,'balance_adjustment',date('now','+5 hours'),strftime('%Y-%m-%dT%H:%M:%fZ','now'),-e.amount_delta,?,?,e.id
    FROM workshop_settlement_events e WHERE e.id=? AND e.event_type='balance_adjustment'
      AND e.event_key LIKE 'workshop:manual-debt:%' AND e.amount_delta>0
      AND (SELECT enabled FROM workshop_settlement_capture_control WHERE id=1)=1
      AND NOT EXISTS(SELECT 1 FROM workshop_settlement_events WHERE event_key=?)
  `).bind(key,reason,actorId,id,key).run()
  const saved=await findPaymentByKey(db,key)
  if(!saved)throw new WorkshopSettlementError('Ручное начисление не найдено.',404,'manual_debt_not_found')
  if(cleanText(saved.comment)!==reason)throw new WorkshopSettlementError('Начисление уже отменено.',409,'reversal_conflict')
  return {ok:true,id:saved.id,replayed:Number(result.meta?.changes||0)!==1}
}

export async function reverseWorkshopSettlementPayment(
  db: D1Database, paymentId: number, input: ReversalInput, actorId: number
) {
  requireActor(actorId)
  if (!Number.isSafeInteger(paymentId) || paymentId <= 0) {
    throw new WorkshopSettlementError('Выплата не найдена.', 404, 'payment_not_found')
  }
  const reason = validatedText(input.reason, 'Для отмены выплаты укажите причину (не менее 5 символов).', 500, true)
  if (reason.length < 5) {
    throw new WorkshopSettlementError('Для отмены выплаты укажите причину (не менее 5 символов).', 400, 'reversal_reason_required')
  }
  await assertWorkshopSettlementSchema(db)
  const key = 'workshop:payment-reversal:' + paymentId

  const existing = await findPaymentByKey(db, key)
  if (existing) {
    if (cleanText(existing.comment) !== reason) {
      throw new WorkshopSettlementError('Эта выплата уже отменена с другой причиной.', 409, 'reversal_conflict')
    }
    return { ok: true, id: existing.id, paymentId, replayed: true }
  }

  await db.prepare(`
    INSERT INTO workshop_settlement_events (
      event_key,event_type,business_date,occurred_at,
      related_event_id,amount_delta,payment_method,comment,actor_user_id
    )
    SELECT ?, 'payment_reversal', date('now','+5 hours'),
      strftime('%Y-%m-%dT%H:%M:%fZ','now'),
      p.id, -p.amount_delta, p.payment_method, ?, ?
    FROM workshop_settlement_events p
    WHERE p.id=? AND p.event_type='payment'
      AND NOT EXISTS (
        SELECT 1 FROM workshop_settlement_events r
        WHERE r.related_event_id=p.id AND r.event_type='payment_reversal'
      )
  `).bind(key, reason, actorId, paymentId).run()

  const written = await findPaymentByKey(db, key)
  if (written) {
    if (cleanText(written.comment) !== reason) {
      throw new WorkshopSettlementError('Эта выплата уже отменена с другой причиной.', 409, 'reversal_conflict')
    }
    return { ok: true, id: written.id, paymentId, replayed: false }
  }
  const payment = await db.prepare(
    "SELECT id FROM workshop_settlement_events WHERE id=? AND event_type='payment'"
  ).bind(paymentId).first<{ id: number }>()
  if (!payment) throw new WorkshopSettlementError('Выплата не найдена.', 404, 'payment_not_found')
  throw new WorkshopSettlementError('Эта выплата уже отменена. Обновите расчёты.', 409, 'already_reversed')
}

function validDate(value: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value + 'T00:00:00Z'))
    || new Date(value + 'T00:00:00Z').toISOString().slice(0,10) !== value) {
    throw new WorkshopSettlementError('Укажите корректную дату.', 400, 'invalid_date')
  }
  return value
}

// Lightweight first-screen request: no 90-day aggregation or paginated full journal.
export async function readWorkshopSettlementSummary(db: D1Database) {
  const enabled = await assertWorkshopSettlementSchema(db)
  const [totals, latest] = await Promise.all([
    db.prepare(`
      SELECT COALESCE(SUM(amount_delta),0) AS balance,
        COUNT(*) AS eventCount,
        COALESCE(SUM(CASE WHEN business_date=date('now','+5 hours')
          AND event_type='completion' THEN amount_delta ELSE 0 END),0) AS completedToday,
        COALESCE(SUM(CASE WHEN business_date=date('now','+5 hours')
          AND event_type='price_adjustment' THEN amount_delta ELSE 0 END),0) AS pricedToday,
        COALESCE(SUM(CASE WHEN business_date=date('now','+5 hours')
          AND event_type='completion_reversal' THEN amount_delta ELSE 0 END),0) AS revertedToday,
        COALESCE(SUM(CASE WHEN business_date=date('now','+5 hours')
          AND event_type='payment' THEN -amount_delta ELSE 0 END),0) AS paidToday,
        COALESCE(SUM(CASE WHEN business_date=date('now','+5 hours')
          AND event_type='payment_reversal' THEN amount_delta ELSE 0 END),0) AS reversedToday,
        (SELECT COUNT(*) FROM workshop_settlement_events c
          WHERE c.event_type='completion' AND c.amount_delta IS NULL
            AND NOT EXISTS (SELECT 1 FROM workshop_settlement_events r
              WHERE r.related_event_id=c.id AND r.event_type='completion_reversal')
            AND NOT EXISTS (SELECT 1 FROM workshop_settlement_events a
              WHERE a.related_event_id=c.id AND a.event_type='price_adjustment')
        ) AS unresolvedPrices
      FROM workshop_settlement_events
    `).first<Record<string,number>>(),
    db.prepare(`
      SELECT e.id,e.event_type,e.business_date,
             COALESCE(e.product_name_snapshot,original.product_name_snapshot) AS product_name_snapshot,
             COALESCE(e.quantity,original.quantity) AS quantity,
             COALESCE(e.unit_cost,original.unit_cost) AS unit_cost,
             e.amount_delta,e.payment_method,e.comment,e.related_event_id,e.event_key,e.details_snapshot,
             original.business_date AS source_business_date
      FROM workshop_settlement_events e
      LEFT JOIN workshop_settlement_events original ON original.id=e.related_event_id
      ORDER BY e.id DESC LIMIT 6
    `).all<Record<string,unknown>>(),
  ])
  const balance=Number(totals?.balance||0)
  return {
    ok:true, captureEnabled:enabled,
    canInitialize:!enabled&&Number(totals?.eventCount||0)===0,
    confirmedDebt:Math.max(0,balance), correctionCredit:Math.max(0,-balance),
    unresolvedPrices:Number(totals?.unresolvedPrices||0),
    today:{
      completed:Number(totals?.completedToday||0),
      costConfirmed:Number(totals?.pricedToday||0),
      completionCorrections:Number(totals?.revertedToday||0),
      paid:Number(totals?.paidToday||0),
      paymentCorrections:Number(totals?.reversedToday||0),
    },
    recent:latest.results||[],
  }
}

export async function readWorkshopSettlementLedger(db: D1Database, url: URL) {
  const enabled = await assertWorkshopSettlementSchema(db)
  const today = new Date(Date.now() + 5 * 3600000).toISOString().slice(0,10)
  const end = validDate(url.searchParams.get('to') || today)
  const startDefault = new Date(Date.parse(end + 'T00:00:00Z') - 29 * 86400000).toISOString().slice(0,10)
  const start = validDate(url.searchParams.get('from') || startDefault)
  const range = (Date.parse(end + 'T00:00:00Z') - Date.parse(start + 'T00:00:00Z')) / 86400000
  if (range < 0 || range > 89) {
    throw new WorkshopSettlementError('Выберите период не более 90 дней.', 400, 'invalid_period')
  }
  const scope = url.searchParams.get('scope') || 'all'
  if (!['all','work'].includes(scope)) {
    throw new WorkshopSettlementError('Некорректный тип истории.',400,'invalid_history_scope')
  }
  const beforeRaw = url.searchParams.get('beforeId')
  const beforeId = beforeRaw === null ? Number.MAX_SAFE_INTEGER : Number(beforeRaw)
  if (!Number.isSafeInteger(beforeId) || beforeId <= 0) {
    throw new WorkshopSettlementError('Некорректная страница истории.', 400, 'invalid_cursor')
  }

  const [total, opening, daily, history, todaySummary] = await Promise.all([
    db.prepare(`
      SELECT COALESCE(SUM(amount_delta),0) AS balance,
        COALESCE(SUM(CASE WHEN event_type IN ('completion','price_adjustment') THEN amount_delta ELSE 0 END),0) AS charged,
        COALESCE(SUM(CASE WHEN event_type='payment' THEN -amount_delta ELSE 0 END),0) AS paid,
        COALESCE(SUM(CASE WHEN event_type='payment_reversal' THEN amount_delta ELSE 0 END),0) AS paymentsReversed,
        (SELECT COUNT(*) FROM workshop_settlement_events c
         WHERE c.event_type='completion' AND c.amount_delta IS NULL
           AND NOT EXISTS(SELECT 1 FROM workshop_settlement_events r
             WHERE r.event_type='completion_reversal' AND r.related_event_id=c.id)
           AND NOT EXISTS(SELECT 1 FROM workshop_settlement_events a
             WHERE a.event_type='price_adjustment' AND a.related_event_id=c.id)
        ) AS unresolvedPrices
      FROM workshop_settlement_events
    `).first<Record<string, number>>(),
    db.prepare('SELECT COALESCE(SUM(amount_delta),0) AS balance FROM workshop_settlement_events WHERE business_date < ?')
      .bind(start).first<{ balance: number }>(),
    db.prepare(`
      SELECT business_date AS date,
        COALESCE(SUM(CASE WHEN event_type='completion' THEN amount_delta ELSE 0 END),0) AS completed,
        COALESCE(SUM(CASE WHEN event_type='price_adjustment' THEN amount_delta ELSE 0 END),0) AS costConfirmed,
        COALESCE(SUM(CASE WHEN event_type='completion_reversal' THEN amount_delta ELSE 0 END),0) AS completionCorrections,
        COALESCE(SUM(CASE WHEN event_type='payment' THEN -amount_delta ELSE 0 END),0) AS paid,
        COALESCE(SUM(CASE WHEN event_type='payment_reversal' THEN amount_delta ELSE 0 END),0) AS paymentCorrections,
        COALESCE(SUM(CASE WHEN event_type IN ('opening_balance','balance_adjustment') THEN amount_delta ELSE 0 END),0) AS manualChange,
        COALESCE(SUM(amount_delta),0) AS netChange,
        SUM(CASE WHEN event_type='completion' AND amount_delta IS NULL THEN 1 ELSE 0 END) AS unpricedNewCount
      FROM workshop_settlement_events WHERE business_date BETWEEN ? AND ?
      GROUP BY business_date ORDER BY business_date DESC
    `).bind(start,end).all<Record<string, unknown>>(),
    db.prepare(`
      SELECT e.id,e.event_type,e.business_date,e.occurred_at,e.workshop_task_id,e.order_item_id,
        COALESCE(e.external_order_id,original.external_order_id) AS external_order_id,
        COALESCE(e.product_name_snapshot,original.product_name_snapshot) AS product_name_snapshot,
        COALESCE(e.quantity,original.quantity) AS quantity,
        COALESCE(e.unit_cost,original.unit_cost) AS unit_cost,
        e.amount_delta,e.payment_method,e.comment,e.actor_user_id,e.related_event_id,e.event_key,
        original.business_date AS source_business_date,
        EXISTS(SELECT 1 FROM workshop_settlement_events r
          WHERE (r.event_type='payment_reversal' OR r.event_key LIKE 'workshop:manual-debt-reversal:%') AND r.related_event_id=e.id) AS isReversed
      FROM workshop_settlement_events e
      LEFT JOIN workshop_settlement_events original ON original.id=e.related_event_id
      WHERE e.business_date BETWEEN ? AND ? AND e.id < ?
        AND (?='all' OR e.event_type IN ('completion','completion_reversal','price_adjustment'))
      ORDER BY e.id DESC LIMIT 51
    `).bind(start,end,beforeId,scope).all<Record<string, unknown>>(),
    db.prepare(`
      SELECT COALESCE(SUM(CASE WHEN event_type IN ('completion','price_adjustment')
          THEN amount_delta ELSE 0 END),0) AS completed,
        COALESCE(SUM(CASE WHEN event_type='completion_reversal'
          THEN amount_delta ELSE 0 END),0) AS completionCorrections,
        COALESCE(SUM(CASE WHEN event_type='payment'
          THEN -amount_delta ELSE 0 END),0) AS paid,
        COALESCE(SUM(CASE WHEN event_type='payment_reversal'
          THEN amount_delta ELSE 0 END),0) AS paymentCorrections
      FROM workshop_settlement_events WHERE business_date=date('now','+5 hours')
    `).first<Record<string,number>>(),
  ])
  const events = history.results || []
  const balance = Number(total?.balance || 0)
  return {
    ok: true, captureEnabled: enabled,
    balance, confirmedDebt: Math.max(0,balance),
    correctionCredit: Math.max(0,-balance),
    charged: Number(total?.charged || 0),
    paid: Number(total?.paid || 0),
    paymentsReversed: Number(total?.paymentsReversed || 0),
    unresolvedPrices: Number(total?.unresolvedPrices || 0),
    today: { completed: Number(todaySummary?.completed || 0),
      completionCorrections: Number(todaySummary?.completionCorrections || 0),
      paid: Number(todaySummary?.paid || 0),
      paymentCorrections: Number(todaySummary?.paymentCorrections || 0) },
    range: { from: start, to: end, openingBalance: Number(opening?.balance || 0) },
    days: daily.results || [],
    events: events.slice(0,50),
    hasMore: events.length > 50,
    nextBeforeId: events.length > 50 ? Number(events[49].id) : null,
  }
}
