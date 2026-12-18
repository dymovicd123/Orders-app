import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'

const nativeRequire = createRequire(import.meta.url)
function load(file) {
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText
  const module = { exports: {} }
  const require = name => {
    if (!name.startsWith('.')) return nativeRequire(name)
    if (name.endsWith('SalesChannelSelector')) return { salesChannelLabel: () => 'Розница' }
    if (name.endsWith('CityOrdersExplorer')) return { CityOrdersExplorer: () => null }
    if (name.endsWith('MobileWorkspace')) return { usePhone: () => false }
    if (name.endsWith('/utils')) return { escapeHtmlText: String }
    if (name.endsWith('CompareTable')) return load(path.resolve(path.dirname(file), name + '.tsx'))
    throw Error('Unexpected dependency: ' + name)
  }
  new Function('require', 'module', 'exports', code)(require, module, module.exports)
  return module.exports
}

const { FinanceReportContentRenderer: render } = load('src/features/renderers/FinanceReportContentRenderer.tsx')
const { makeExportHtml } = load('src/features/export/documentExport.ts')
const rows = [
  { manager_id: 1, manager: 'Айым', order_count: 70, total_sales: 2722550, total_received: 2775050, total_returns: 45000, total_debt: 27500, avg_check: 40037.5 },
  { manager_id: 2, manager: 'Айторы', order_count: 67, total_sales: 2511000, total_received: 2531000, total_returns: 15000, total_debt: 0, avg_check: 38045 },
  { manager_id: 3, manager: 'Адина', order_count: 39, total_sales: 1519000, total_received: 1614000, total_returns: 95000, total_debt: 0, avg_check: 41054 },
  { manager_id: 4, manager: 'Макпал', order_count: 2, total_sales: 49500, total_received: 49500, total_returns: 0, total_debt: 0, avg_check: 24750 },
]
const negative = { manager_id: 1, managerId: 1, manager: 'Айым', order_count: 0, total_sales: 0, total_received: 0, total_returns: 45000, total_debt: 0, primary_received: 0 }
const report = {
  startDate: '2026-12-01', endDate: '2026-12-16', reportType: 'managers', salesChannel: 'retail',
  overview: { totalSales: 6802050, totalReceived: 6969550, periodDebt: 27500, orderCount: 178, totalReturns: 155000, netCash: 6810000 },
  reports: {
    returns: [...rows.map(r => ({ amount: r.total_returns, status: 'completed' })), { amount: 123456, status: 'cancelled' }],
    closedDebts: [], paymentMethods: [], managers: rows,
    managerDays: [{ date: '2026-12-16', totalReceived: 0, totalReturns: 45000, totalSales: 0, managers: [negative] }],
  },
}
function html(r, type = 'managers') {
  return renderToStaticMarkup(render({
    financeReport: r, financeReportType: type, financeReportOptions: [{ value: type, label: type }],
    formatMoney: String, formatDateShort: String, formatPercent: String, ManagerBadge: ({ name }) => name,
    exportSelectedFinanceReportWord: () => {}, printSelectedFinanceReportPdf: () => {},
  }))
}
function cells(row, tag) {
  return [...row.matchAll(new RegExp('<'+tag+'(?:\\s[^>]*)?>([\\s\\S]*?)</'+tag+'>','g'))].map(m => m[1].replace(/<[^>]*>/g,''))
}
function tables(markup) {
  return [...markup.matchAll(/<table(?:\s[^>]*)?>[\s\S]*?<\/table>/g)].map(m => {
    const rows = [...m[0].matchAll(/<tr(?:\s[^>]*)?>([\s\S]*?)<\/tr>/g)].map(r => r[1])
    return { headers: cells(rows[0], 'th'), rows: rows.slice(1).map(row => cells(row, 'td')), html: m[0] }
  })
}
const markup = html(report)
assert.match(markup, /id="selectedFinanceReportExport"/)
const [overview, managers, days] = tables(markup)
assert.equal(overview.rows[0][overview.headers.indexOf('Чистые поступления')], '6814550')
assert.equal(managers.headers.length, 8)
for (const [name, fact] of [['Айым',2730050],['Айторы',2516000],['Адина',1519000],['Макпал',49500]]) {
  const row = managers.rows.find(row => row[0] === name)
  assert.ok(row, name)
  assert.equal(row.length, 8)
  assert.equal(row[managers.headers.indexOf('Чистые поступления')], String(fact))
}
assert.equal(days.headers.length, 10)
assert.equal(days.rows[0].length, 10)
assert.equal(days.rows[0][days.headers.indexOf('Чистые поступления')], '-45000')
assert.match(markup, /чистые -45000/)
const exported = makeExportHtml('Отчёт менеджеров', markup)
assert.match(exported, /table\.manager-cash-report-table th,table\.manager-cash-report-table td\{display:table-cell!important/)
assert.deepEqual(tables(exported).map(t => [t.headers,t.rows]), tables(markup).map(t => [t.headers,t.rows]))
const empty = html({...report, overview: { totalSales: 0, totalReceived: 0, periodDebt: 0, orderCount: 0 }, reports: { ...report.reports, returns: [], managers: [], managerDays: [] }})
assert.match(empty, /colspan="8"/i)
assert.match(empty, /Нет заказов за период/)
const exportActions=fs.readFileSync('src/features/export/reportExportActions.ts','utf8')
assert.match(exportActions, /exportElementWord\('selectedFinanceReportExport'/)
assert.match(exportActions, /printElementPdf\('selectedFinanceReportExport'/)
console.log('PASS manager net receipts: overview, screenshot amounts, return-only negative day, empty state, Word/PDF source and mobile export cell visibility')
