import { activeDdsArticle, readDdsDirectory } from './dds-directory.ts'
import type { AuthUser } from '../core/types.ts'

export type DdsKind = 'funding' | 'expense' | 'reversal_funding' | 'reversal_expense'
type DdsInput = {
  amount?: unknown; businessDate?: unknown; category?: unknown; article?: unknown
  comment?: unknown; requestId?: unknown
}
type DdsRow = {
  id: number; request_id: string; kind: DdsKind; amount: number; business_date: string
  category: string; article: string; comment: string
  reverses_entry_id: number | null; created_by_user_id: number | null; created_at: string
}
function invalid(message: string, status = 400) {
  const error = new Error(message) as Error & { status: number }
  error.status = status
  return error
}
function text(value: unknown) { return typeof value === 'string' ? value.trim() : '' }
function businessToday() {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Almaty', year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(new Date())
  const get = (type: string) => parts.find(item => item.type === type)?.value || ''
  return `${get('year')}-${get('month')}-${get('day')}`
}
function validDate(value: unknown) {
  const date = text(value)
  if (!/^20\d{2}-\d{2}-\d{2}$/.test(date)) throw invalid('Укажите правильную дату расхода.')
  const parsed = new Date(date + 'T00:00:00Z')
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date || date > businessToday())
    throw invalid('Дата расхода должна быть существующей датой, не позднее сегодняшней.')
  return date
}
function requestId(value: unknown) {
  const id = text(value)
  if (!/^[A-Za-z0-9_-]{10,100}$/.test(id)) throw invalid('Не удалось определить операцию. Обновите страницу.')
  return id
}
function amount(value: unknown) {
  const n = Number(value)
  if (!Number.isSafeInteger(n) || n <= 0 || n > 1_000_000_000)
    throw invalid('Укажите сумму целым числом тенге от 1 до 1 000 000 000.')
  return n
}
export function canManageDds(actor: AuthUser | null) {
  return Boolean(actor && (actor.role === 'admin' || actor.employeeRole === 'Завсклад'))
}
function checkRole(actor: AuthUser | null, adminOnly = false) {
  if (!actor || (actor.role !== 'admin' && actor.role !== 'manager'))
    throw invalid('Доступ к ДДС ограничен сотрудниками.', 403)
  if (adminOnly && !canManageDds(actor)) throw invalid('Исправлять ДДС может только администратор или завсклад.', 403)
}
// Same signed ledger arithmetic for serialized write guards and reporting.
const adjustmentCategory = '__dds_balance_adjustment_v1__'
const isAdjustment = (row:DdsRow) => row.category===adjustmentCategory && row.reverses_entry_id===null && ['funding','reversal_funding'].includes(row.kind)
const adjustmentPredicate = (prefix='') => `${prefix}category='${adjustmentCategory}' AND ${prefix}reverses_entry_id IS NULL AND ${prefix}kind IN ('funding','reversal_funding')`
const signedAmount = "CASE kind WHEN 'funding' THEN amount WHEN 'reversal_expense' THEN amount WHEN 'expense' THEN -amount WHEN 'reversal_funding' THEN -amount END"
const rowSelect = `SELECT id, request_id, kind, amount, business_date, category, article, comment,
  reverses_entry_id, created_by_user_id, created_at FROM dds_entries`
function sameEntry(old: DdsRow, expected: Omit<DdsRow,'id' | 'created_by_user_id' | 'created_at'>) {
  return old.kind === expected.kind && Number(old.amount) === expected.amount
    && old.business_date === expected.business_date && old.category === expected.category
    && old.article === expected.article && old.comment === expected.comment
    && Number(old.reverses_entry_id || 0) === Number(expected.reverses_entry_id || 0)
}
async function insertEntry(db: D1Database, input: Omit<DdsRow,'id' | 'created_by_user_id' | 'created_at'>, actor: AuthUser) {
  const query = db.prepare(rowSelect + ' WHERE request_id = ?')
  const replay = await query.bind(input.request_id).first<DdsRow>()
  if (replay) {
    if (!sameEntry(replay, input)) throw invalid('Операция с таким номером уже существует с другими данными.', 409)
    return { ok: true, id: replay.id, alreadySaved: true }
  }
  try {
    const result = await db.prepare(`INSERT INTO dds_entries
      (request_id,kind,amount,business_date,category,article,comment,reverses_entry_id,created_by_user_id,created_at)
      SELECT ?,?,?,?,?,?,?,?,?,?
      WHERE ? NOT IN ('expense','reversal_funding')
        OR (SELECT COALESCE(SUM(${signedAmount}),0) FROM dds_entries) >= ?`).bind(
      input.request_id, input.kind, input.amount, input.business_date,
      input.category, input.article, input.comment, input.reverses_entry_id,
      actor.id, new Date().toISOString(), input.kind, input.amount,
    ).run()
    if(Number(result.meta?.changes||0)!==1){
      const existing=await query.bind(input.request_id).first<DdsRow>()
      if(existing){
        if(!sameEntry(existing,input))throw invalid('Операция с таким номером уже существует с другими данными.',409)
        return {ok:true,id:existing.id,alreadySaved:true}
      }
      throw invalid('Недостаточно денег в ДДС. Попросите администратора пополнить остаток.',409)
    }
    return { ok: true, id: Number(result.meta?.last_row_id || 0), alreadySaved: false }
  } catch (error) {
    const existing = await query.bind(input.request_id).first<DdsRow>()
    if (existing) {
      if (!sameEntry(existing, input)) throw invalid('Операция с таким номером уже существует с другими данными.', 409)
      return { ok: true, id: existing.id, alreadySaved: true }
    }
    const reason = String(error)
    if (reason.includes('DDS_INSUFFICIENT_FUNDS')) throw invalid('Недостаточно денег в ДДС. Попросите администратора пополнить остаток.', 409)
    if (reason.includes('DDS_INVALID_ARTICLE')) throw invalid('Статья больше недоступна. Обновите справочник ДДС.', 409)
    if (input.reverses_entry_id && /unique|constraint/i.test(reason))
      throw invalid('Эта запись уже отменена. Обновите журнал.', 409)
    throw error
  }
}
export async function adjustDdsBalance(db:D1Database,input:{expectedBalance?:unknown;actualBalance?:unknown;reason?:unknown;requestId?:unknown},actor:AuthUser|null){
  checkRole(actor,true)
  const expected=input.expectedBalance, actual=input.actualBalance
  if(typeof expected!=='number'||!Number.isSafeInteger(expected)||typeof actual!=='number'||!Number.isSafeInteger(actual)||actual<0)
    throw invalid('Укажите фактический остаток целым неотрицательным числом тенге.')
  const delta=actual-expected
  if(!Number.isSafeInteger(delta)||Math.abs(delta)>1_000_000_000||delta===0)
    throw invalid('Остаток должен отличаться от текущего не более чем на 1 000 000 000 ₸.')
  const id=requestId(input.requestId)
  const reason=text(input.reason)
  if(reason.length>500)throw invalid('Комментарий слишком длинный.')
  const kind:DdsKind=delta>0?'funding':'reversal_funding'
  const article=JSON.stringify({expected,actual})
  const query=db.prepare(rowSelect+' WHERE request_id=?')
  const replay=async()=>{
    const old=await query.bind(id).first<DdsRow>()
    if(!old)return null
    if(old.category!==adjustmentCategory||old.article!==article||old.kind!==kind||Number(old.amount)!==Math.abs(delta)||old.comment!==reason||old.reverses_entry_id!==null||old.created_by_user_id!==actor!.id)
      throw invalid('Операция с таким номером уже существует с другими данными.',409)
    return {ok:true,id:old.id,alreadySaved:true}
  }
  const previous=await replay()
  if(previous)return previous
  try{
    const result=await db.prepare(`INSERT INTO dds_entries
      (request_id,kind,amount,business_date,category,article,comment,reverses_entry_id,created_by_user_id,created_at)
      SELECT ?,?,?,?,?,?,?,NULL,?,?
      WHERE (SELECT COALESCE(SUM(${signedAmount}),0) FROM dds_entries)=?`)
      .bind(id,kind,Math.abs(delta),businessToday(),adjustmentCategory,article,reason,actor!.id,new Date().toISOString(),expected).run()
    if(Number(result.meta?.changes||0)===1)return {ok:true,id:Number(result.meta?.last_row_id||0),alreadySaved:false}
  }catch(error){
    const saved=await replay()
    if(saved)return saved
    throw error
  }
  const saved=await replay()
  if(saved)return saved
  throw invalid('Остаток изменился. Обновите ДДС и повторите корректировку.',409)
}

export async function addDdsFunds(db: D1Database, input: DdsInput, actor: AuthUser | null) {
  checkRole(actor, true)
  const value = amount(input.amount)
  const date = validDate(input.businessDate)
  const id = requestId(input.requestId)
  const comment = text(input.comment).slice(0, 500)
  return insertEntry(db, {
    request_id: id, kind: 'funding', amount: value, business_date: date,
    category: '', article: '', comment, reverses_entry_id: null,
  }, actor!)
}
export async function addDdsExpense(db: D1Database, input: DdsInput, actor: AuthUser | null) {
  checkRole(actor)
  const value = amount(input.amount)
  const date = validDate(input.businessDate)
  const id = requestId(input.requestId)
  const category = text(input.category), article = text(input.article)
  if (!(await activeDdsArticle(db, category, article))) throw invalid('Выберите действующую статью из справочника ДДС.')
  const comment = text(input.comment).slice(0, 500)
  if ((category.startsWith('Зарплата') || article === 'Прочее') && !comment)
    throw invalid('Укажите в комментарии сотрудника или назначение расхода.')
  return insertEntry(db, {
    request_id: id, kind: 'expense', amount: value, business_date: date,
    category, article, comment, reverses_entry_id: null,
  }, actor!)
}
export async function reverseDdsEntry(db: D1Database, originId: number, input: { requestId?: unknown; comment?: unknown }, actor: AuthUser | null) {
  checkRole(actor, true)
  if (!Number.isSafeInteger(originId) || originId <= 0) throw invalid('Неверный номер записи.')
  const origin = await db.prepare(rowSelect + ' WHERE id = ?').bind(originId).first<DdsRow>()
  if (!origin || isAdjustment(origin) || !['funding','expense'].includes(origin.kind)) throw invalid('Исходная операция не найдена.', 404)
  const id = requestId(input.requestId)
  const note = text(input.comment).slice(0, 500)
  if (note.length < 3) throw invalid('Укажите причину отмены не короче трёх символов.')
  const old = await db.prepare('SELECT id,request_id FROM dds_entries WHERE reverses_entry_id = ?').bind(originId).first<{id:number;request_id:string}>()
  if (old && old.request_id !== id) throw invalid('Эта запись уже отменена.', 409)
  return insertEntry(db, {
    request_id: id,
    kind: origin.kind === 'funding' ? 'reversal_funding' : 'reversal_expense',
    amount: origin.amount, business_date: businessToday(),
    category: '', article: '', comment: note, reverses_entry_id: originId,
  }, actor!)
}
function ddsMonthRange(monthInput:unknown) {
  const month = text(monthInput) || businessToday().slice(0,7)
  if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month)) throw invalid('Выберите корректный месяц.')
  const from = month + '-01'
  const until = month === '2099-12' ? '2100-01-01' : (
    (Number(month.slice(5,7)) === 12 ? Number(month.slice(0,4))+1 : Number(month.slice(0,4))) +
    '-' + String(Number(month.slice(5,7)) === 12 ? 1 : Number(month.slice(5,7))+1).padStart(2,'0') + '-01'
  )
  return {month,from,until}
}
export async function readDdsMonth(db: D1Database, monthInput: unknown, actor: AuthUser | null) {
  checkRole(actor)
  const {month,from,until}=ddsMonthRange(monthInput)
  const signed = `CASE kind WHEN 'funding' THEN amount WHEN 'reversal_expense' THEN amount
    WHEN 'expense' THEN -amount WHEN 'reversal_funding' THEN -amount END`
  const totals = await db.prepare(`SELECT
    COALESCE(SUM(${signed}),0) AS current_balance,
    COALESCE(SUM(CASE WHEN business_date < ? THEN ${signed} ELSE 0 END),0) AS opening_balance,
    COALESCE(SUM(CASE WHEN business_date >= ? AND business_date < ? AND kind = 'funding' AND NOT (${adjustmentPredicate()}) THEN amount
      WHEN business_date >= ? AND business_date < ? AND kind = 'reversal_funding' AND NOT (${adjustmentPredicate()}) THEN -amount ELSE 0 END),0) AS month_added,
    COALESCE(SUM(CASE WHEN business_date >= ? AND business_date < ? AND kind = 'expense' THEN amount
      WHEN business_date >= ? AND business_date < ? AND kind = 'reversal_expense' THEN -amount ELSE 0 END),0) AS month_spent,
    COALESCE(SUM(CASE WHEN business_date >= ? AND business_date < ? AND (${adjustmentPredicate()}) THEN ${signed} ELSE 0 END),0) AS month_adjusted
    FROM dds_entries`).bind(from,from,until,from,until,from,until,from,until,from,until).first<{
      current_balance:number;opening_balance:number;month_added:number;month_spent:number;month_adjusted:number
    }>()
  const grouped = await db.prepare(`SELECT
      CASE WHEN e.kind='expense' THEN e.category ELSE origin.category END AS category,
      CASE WHEN e.kind='expense' THEN e.article ELSE origin.article END AS article,
      SUM(CASE WHEN e.kind='expense' THEN e.amount ELSE -e.amount END) AS amount
    FROM dds_entries e LEFT JOIN dds_entries origin ON origin.id=e.reverses_entry_id
    WHERE e.business_date >= ? AND e.business_date < ? AND e.kind IN ('expense','reversal_expense')
    GROUP BY 1,2 ORDER BY SUM(CASE WHEN e.kind='expense' THEN e.amount ELSE -e.amount END) DESC,1,2`)
    .bind(from,until).all<{category:string;article:string;amount:number}>()
  const lines = await db.prepare(`SELECT e.id,CASE WHEN (${adjustmentPredicate('e.')}) THEN
      CASE WHEN e.kind='funding' THEN 'balance_adjustment_up' ELSE 'balance_adjustment_down' END ELSE e.kind END AS kind,
    e.amount,e.business_date AS businessDate,
    CASE WHEN (${adjustmentPredicate('e.')}) THEN '' WHEN e.kind LIKE 'reversal_%' THEN origin.category ELSE e.category END AS category,
    CASE WHEN (${adjustmentPredicate('e.')}) THEN '' WHEN e.kind LIKE 'reversal_%' THEN origin.article ELSE e.article END AS article,
    CASE WHEN (${adjustmentPredicate('e.')}) AND json_valid(e.article) THEN json_extract(e.article,'$.expected') END AS balanceBefore,
    CASE WHEN (${adjustmentPredicate('e.')}) AND json_valid(e.article) THEN json_extract(e.article,'$.actual') END AS balanceAfter,
    e.created_by_user_id AS createdByUserId,e.comment,e.created_at AS createdAt,e.reverses_entry_id AS reversesEntryId,
    e.edit_version AS editVersion,e.last_edited_at AS editedAt,
    EXISTS (SELECT 1 FROM dds_entries r WHERE r.reverses_entry_id=e.id) AS reversed
    FROM dds_entries e LEFT JOIN dds_entries origin ON origin.id=e.reverses_entry_id
    WHERE e.business_date >= ? AND e.business_date < ?
    ORDER BY e.business_date DESC,e.id DESC LIMIT 2000`).bind(from,until).all()
  const directory = await readDdsDirectory(db,actor)
  const allNames = [...new Set([...directory.map(item=>item.name), ...(grouped.results||[]).map(item=>item.category)])]
  const opening = Number(totals?.opening_balance||0), added = Number(totals?.month_added||0), spent=Number(totals?.month_spent||0)
  return {
    ok: true, month, permissions: { canEdit: canManageDds(actor) },
    currentBalance: Number(totals?.current_balance||0),
    openingBalance: opening, monthAdded: added, monthSpent: spent,
    monthAdjusted: Number(totals?.month_adjusted||0),
    closingBalance: opening+added-spent+Number(totals?.month_adjusted||0),
    categories: allNames.map(name => ({
      name,
      total: (grouped.results||[]).filter(row => row.category===name).reduce((s,row)=>s+Number(row.amount||0),0),
      articles: (grouped.results||[]).filter(row => row.category===name)
        .map(row => ({name:row.article,amount:Number(row.amount||0)})),
    })),
    directory,
    entries: lines.results || [],
  }
}


// Same period/category/article and signed expense semantics as readDdsMonth.
// Read only, paginated on demand. A reversal belongs to its own operation date
// and the original expense's category/article even when the expense was in another month.
export async function readDdsExpenseDetails(db:D1Database,query:{
  month?:unknown;category?:unknown;article?:unknown;beforeDate?:unknown;beforeId?:unknown
},actor:AuthUser|null) {
  checkRole(actor)
  const {month,from,until}=ddsMonthRange(query.month)
  if(typeof query.category!=='string'||query.category.length>500||
    (query.article!==undefined&&(typeof query.article!=='string'||query.article.length>500)))throw invalid('Выберите категорию и статью расходов.')
  const category=query.category, article=query.article
  const categorySql="CASE WHEN e.kind='expense' THEN e.category ELSE origin.category END"
  const articleSql="CASE WHEN e.kind='expense' THEN e.article ELSE origin.article END"
  const signed="CASE WHEN e.kind='expense' THEN e.amount ELSE -e.amount END"
  const scope=`FROM dds_entries e LEFT JOIN dds_entries origin ON origin.id=e.reverses_entry_id
    WHERE e.business_date >= ? AND e.business_date < ? AND e.kind IN ('expense','reversal_expense')
      AND (${categorySql}) = ?${article!==undefined?` AND (${articleSql}) = ?`:''}`
  const bindings:(string|number)[]=[from,until,category]
  if(typeof article==='string')bindings.push(article)
  const paged: (string|number)[]=[...bindings]
  let cursorSql=''
  if(query.beforeDate!==undefined||query.beforeId!==undefined){
    const date=validDate(query.beforeDate),id=Number(query.beforeId)
    if(!date.startsWith(month+'-')||!Number.isSafeInteger(id)||id<1)throw invalid('Неверная страница расходов.')
    cursorSql=' AND (e.business_date < ? OR (e.business_date = ? AND e.id < ?))'
    paged.push(date,date,id)
  }
  const pageSize=50
  type DetailRow={id:number;kind:'expense'|'reversal_expense';businessDate:string;amount:number;article:string;comment:string;originalComment:string;reversesEntryId:number|null;reversedOn:string|null}
  const results=await db.batch([
    db.prepare(`SELECT COUNT(*) AS count,COALESCE(SUM(${signed}),0) AS total ${scope}`).bind(...bindings),
    db.prepare(`SELECT e.id,e.kind,e.business_date AS businessDate,${signed} AS amount,
      ${articleSql} AS article,COALESCE(e.comment,'') AS comment,
      CASE WHEN e.kind='reversal_expense' THEN COALESCE(origin.comment,'') ELSE '' END AS originalComment,
      e.reverses_entry_id AS reversesEntryId,
      (SELECT r.business_date FROM dds_entries r WHERE r.reverses_entry_id=e.id LIMIT 1) AS reversedOn
      ${scope}${cursorSql} ORDER BY e.business_date DESC,e.id DESC LIMIT ?`).bind(...paged,pageSize+1)
  ])
  const summary=(results[0].results||[])[0] as {count:number;total:number}|undefined
  const rows=(results[1].results||[]) as DetailRow[]
  const entries=rows.slice(0,pageSize),last=entries[entries.length-1]
  return {ok:true,month,category,article:article??null,total:Number(summary?.total||0),count:Number(summary?.count||0),entries,
    hasMore:rows.length>pageSize,nextCursor:rows.length>pageSize&&last?{beforeDate:last.businessDate,beforeId:last.id}:null}
}

export async function readDdsHistoryPage(
  db: D1Database,
  query: { beforeDate?: unknown; beforeId?: unknown; throughDate?: unknown },
  actor: AuthUser | null,
) {
  checkRole(actor)
  const through = text(query.throughDate)
  if (through) validDate(through)
  const beforeDate = text(query.beforeDate) || '9999-12-31'
  const beforeId = query.beforeId === undefined ? 9_007_199_254_740_991 : Number(query.beforeId)
  if (beforeDate !== '9999-12-31') validDate(beforeDate)
  if (!Number.isSafeInteger(beforeId) || beforeId < 1) throw invalid('Неверная страница истории.')
  const params: Array<string | number> = [beforeDate, beforeDate, beforeId]
  let throughSql = ''
  if (through) {
    throughSql = ' AND e.business_date <= ?'
    params.push(through)
  }
  const pageSize = 30
  const result = await db.prepare(`SELECT e.id,CASE WHEN (${adjustmentPredicate('e.')}) THEN
      CASE WHEN e.kind='funding' THEN 'balance_adjustment_up' ELSE 'balance_adjustment_down' END ELSE e.kind END AS kind,
    e.amount,e.business_date AS businessDate,
    CASE WHEN (${adjustmentPredicate('e.')}) THEN '' WHEN e.kind LIKE 'reversal_%' THEN origin.category ELSE e.category END AS category,
    CASE WHEN (${adjustmentPredicate('e.')}) THEN '' WHEN e.kind LIKE 'reversal_%' THEN origin.article ELSE e.article END AS article,
    CASE WHEN (${adjustmentPredicate('e.')}) AND json_valid(e.article) THEN json_extract(e.article,'$.expected') END AS balanceBefore,
    CASE WHEN (${adjustmentPredicate('e.')}) AND json_valid(e.article) THEN json_extract(e.article,'$.actual') END AS balanceAfter,
    e.created_by_user_id AS createdByUserId,e.comment,e.created_at AS createdAt,e.reverses_entry_id AS reversesEntryId,
    e.edit_version AS editVersion,e.last_edited_at AS editedAt,
    EXISTS (SELECT 1 FROM dds_entries r WHERE r.reverses_entry_id=e.id) AS reversed
    FROM dds_entries e LEFT JOIN dds_entries origin ON origin.id=e.reverses_entry_id
    WHERE (e.business_date < ? OR (e.business_date = ? AND e.id < ?))${throughSql}
    ORDER BY e.business_date DESC,e.id DESC LIMIT ?`).bind(...params,pageSize+1).all()
  const entries = (result.results || []).slice(0,pageSize) as Array<{ id:number; businessDate:string }>
  const last = entries[entries.length-1]
  return {
    ok:true, entries,
    hasMore:(result.results || []).length > pageSize,
    nextCursor:last ? { beforeDate:last.businessDate,beforeId:last.id } : null,
  }
}

export async function readDdsEntryEdits(db:D1Database, entryId:number, actor:AuthUser|null) {
  checkRole(actor,true)
  if (!Number.isSafeInteger(entryId) || entryId<1) throw invalid('Неверная запись.')
  const result=await db.prepare(`SELECT edit_version AS editVersion,
    changed_at AS changedAt,changed_by_user_id AS changedByUserId,reason,
    old_amount AS oldAmount,new_amount AS newAmount,
    old_business_date AS oldBusinessDate,new_business_date AS newBusinessDate,
    old_category AS oldCategory,new_category AS newCategory,
    old_article AS oldArticle,new_article AS newArticle,
    old_comment AS oldComment,new_comment AS newComment
    FROM dds_entry_edits WHERE entry_id=? ORDER BY id DESC LIMIT 100`
  ).bind(entryId).all()
  return {ok:true,edits:result.results || []}
}

export async function editDdsEntry(
  db:D1Database,
  entryId:number,
  input: DdsInput & { expectedVersion?:unknown; reason?:unknown },
  actor:AuthUser|null,
) {
  checkRole(actor,true)
  if (!Number.isSafeInteger(entryId) || entryId<1) throw invalid('Неверная запись.')
  const id=requestId(input.requestId)
  const old=await db.prepare(rowSelect.replace(' FROM dds_entries', ', edit_version, last_edit_request_id FROM dds_entries') + ` WHERE id=?`).bind(entryId).first<DdsRow & {
    edit_version:number; last_edit_request_id:string|null
  }>()
  if (!old) throw invalid('Запись не найдена.',404)
  if(isAdjustment(old))throw invalid('Корректировку остатка нельзя редактировать. Создайте новую корректировку.',409)
  if (old.last_edit_request_id===id) return {ok:true,id:entryId,alreadySaved:true}
  const pastRequest=await db.prepare(
    'SELECT entry_id FROM dds_entry_edits WHERE edit_request_id=? LIMIT 1'
  ).bind(id).first<{entry_id:number}>()
  if (pastRequest) {
    if (pastRequest.entry_id!==entryId) throw invalid('Этот номер исправления уже использован.',409)
    return {ok:true,id:entryId,alreadySaved:true}
  }
  if (old.kind!=='expense' && old.kind!=='funding') throw invalid('Записи отмены нельзя редактировать.',409)
  const reverse=await db.prepare('SELECT id FROM dds_entries WHERE reverses_entry_id=? LIMIT 1')
    .bind(entryId).first<{id:number}>()
  if (reverse) throw invalid('Запись уже отменена. Редактирование недоступно.',409)
  const version=Number(input.expectedVersion)
  if (!Number.isSafeInteger(version) || version<0 || version!==Number(old.edit_version||0))
    throw invalid('Запись изменилась. Обновите историю перед исправлением.',409)
  const correctedAmount=amount(input.amount)
  const correctedDate=validDate(input.businessDate)
  const correctedCategory=old.kind==='expense'?text(input.category):''
  const correctedArticle=old.kind==='expense'?text(input.article):''
  if (old.kind==='expense' && (correctedCategory!==old.category || correctedArticle!==old.article)
    && !(await activeDdsArticle(db,correctedCategory,correctedArticle)))
    throw invalid('Выберите действующую категорию и статью ДДС.',409)
  const comment=text(input.comment).slice(0,500)
  if (old.kind==='expense' && (correctedCategory.startsWith('Зарплата') || correctedArticle==='Прочее') && !comment)
    throw invalid('Для зарплаты и прочих расходов нужен комментарий.')
  const reason=text(input.reason).slice(0,500)
  if (reason.length<3) throw invalid('Укажите причину исправления не короче трёх символов.')
  if (correctedAmount===Number(old.amount) && correctedDate===old.business_date
    && correctedCategory===old.category && correctedArticle===old.article && comment===old.comment)
    throw invalid('Данные не изменились.')
  // Corrections may improve an existing deficit but must never worsen it.
  const delta=(old.kind==='funding'?1:-1)*(correctedAmount-Number(old.amount))
  const result=await db.prepare(`UPDATE dds_entries
    SET amount=?,business_date=?,category=?,article=?,comment=?,
        edit_version=edit_version+1,last_edit_request_id=?,last_edited_by_user_id=?,
        last_edited_at=?,last_edit_reason=?
    WHERE id=? AND edit_version=? AND kind IN ('expense','funding')
      AND NOT EXISTS (SELECT 1 FROM dds_entries r WHERE r.reverses_entry_id=dds_entries.id)
      AND (? >= 0 OR (SELECT COALESCE(SUM(${signedAmount}),0) FROM dds_entries) + ? >= 0)`
  ).bind(correctedAmount,correctedDate,correctedCategory,correctedArticle,comment,
    id,actor!.id,new Date().toISOString(),reason,entryId,version,delta,delta).run().catch((error:unknown)=>{
      const message=String(error)
      if (message.includes('DDS_EDIT_') || /UNIQUE constraint/.test(message))
        throw invalid('Запись была изменена или отменена. Обновите историю.',409)
      throw error
    })
  if (Number(result.meta?.changes||0)!==1)
    throw invalid('Недостаточно средств для исправления или запись изменилась. Обновите историю.',409)
  return {ok:true,id:entryId,alreadySaved:false}
}
