// @ts-nocheck -- extracted view renderer; controller remains typed in App.tsx.
import {CompareTable} from '../../components/mobile/CompareTable'
import { salesChannelLabel } from '../finance/SalesChannelSelector'
import { CityOrdersExplorer } from './CityOrdersExplorer'

type RendererContext = Record<string, any>

export function FinanceReportContentRenderer(ctx: RendererContext) {
  const {
    apiFetch,
    openOrderFromFinance,
    exportSelectedFinanceReportWord,
    financeReport,
    financeReportOptions,
    financeReportType,
    formatDateShort,
    formatMoney,
    formatPercent,
    ManagerBadge,
    managerColorFor,
    printSelectedFinanceReportPdf,
  } = ctx

    if (!financeReport || (financeReport.reportType && financeReport.reportType !== financeReportType)) {
      return <div className="empty-state">Выберите тип отчёта и нажмите «Показать отчёт».</div>
    }

    const option = financeReportOptions.find((entry) => entry.value === financeReportType)
    const periodText = `${formatDateShort(financeReport.startDate)} — ${formatDateShort(financeReport.endDate)}`
    const activeReturns = financeReport.reports.returns.filter((row) => row.status !== 'cancelled')
    const closedDebtTotal = financeReport.reports.closedDebts.reduce((sum, row) => sum + Number(row.amount || 0), 0)
    const activeReturnTotal = activeReturns.reduce((sum, row) => sum + Number(row.amount || 0), 0)
    const paymentTotal = financeReport.reports.paymentMethods.reduce((sum, row) => sum + Number(row.total || 0), 0)
    const paymentMethodsByDay = financeReport.reports.paymentMethodsByDay || []
    const paymentMethodReconciliation = financeReport.reports.paymentMethodReconciliation || []
    const paymentReconciliationByDay = financeReport.reports.paymentReconciliationByDay || []
    const reconciliationTotals = paymentMethodReconciliation.reduce((acc, row) => ({
      orderPayments: acc.orderPayments + Number(row.orderPayments || 0),
      debtClosures: acc.debtClosures + Number(row.debtClosures || 0),
      exchangeExtras: acc.exchangeExtras + Number(row.exchangeExtras || 0),
      grossInflow: acc.grossInflow + Number(row.grossInflow || 0),
      refunds: acc.refunds + Number(row.refunds || 0),
      deliveryExpenses: acc.deliveryExpenses + Number(row.deliveryExpenses || 0),
      netMovement: acc.netMovement + Number(row.netMovement || 0),
    }), { orderPayments: 0, debtClosures: 0, exchangeExtras: 0, grossInflow: 0, refunds: 0, deliveryExpenses: 0, netMovement: 0 })
    const managerDays = financeReport.reports.managerDays || []
    const productDays = financeReport.reports.productDays || []
    const cityDays = financeReport.reports.cityDays || []
    const returnDays = financeReport.reports.returnDays || []
    const closedDebtDays = financeReport.reports.closedDebtDays || []
    const paymentMethodNames = financeReport.reports.paymentMethods.map((row) => row.method || '—')

    const renderStatsTable = (stats: { label: string; value: string | number }[], title = 'Общая статистика за период') => (
      <section className="report-stat-section">
        <h3>{title}</h3>
        <div className="table-shell">
          <table className="data-table strict-report-table report-stat-table">
            <thead><tr>{stats.map((stat) => <th key={`stat-head-${stat.label}`}>{stat.label}</th>)}</tr></thead>
            <tbody><tr>{stats.map((stat) => <td data-metric={stat.label} key={`stat-value-${stat.label}`}>{stat.value}</td>)}</tr></tbody>
          </table>
        </div>
      </section>
    )

    const renderHeader = (subtitle?: string) => (
      <div className="strict-report-header">
        <div className="strict-report-title-row">
          <div>
            <h2>{option?.label || 'Отчёт'}</h2>
            <p className="strict-report-note">{subtitle || option?.note || 'Строгий табличный отчёт за выбранный период.'}</p>
          </div>
          <span className="strict-report-period">{periodText}</span>
        </div>
      </div>
    )

    const renderActions = () => (
      <div className="report-export-actions">
        <button className="secondary compact" type="button" onClick={exportSelectedFinanceReportWord}>Скачать Word</button>
        <button className="secondary compact" type="button" onClick={printSelectedFinanceReportPdf}>PDF / печать</button>
      </div>
    )

    const largestPayment = paymentMethodReconciliation.reduce((max,row) => Math.max(max, Number(row.grossInflow)||0),0)
    const renderPaymentReport = () => (
      <>
        {renderHeader('Фактически поступившие оплаты за выбранный период. Каждая сумма стоит в своей дате оплаты.')}
        {renderStatsTable([
          { label: 'Все поступления', value: formatMoney(reconciliationTotals.grossInflow || paymentTotal) },
          { label: 'Оплаты заказов', value: formatMoney(reconciliationTotals.orderPayments) },
          { label: 'Закрыли долг', value: formatMoney(reconciliationTotals.debtClosures) },
          { label: 'Доплата по обмену', value: formatMoney(reconciliationTotals.exchangeExtras) },
          { label: 'Возврат', value: formatMoney(reconciliationTotals.refunds || activeReturnTotal) },
          { label: 'Расход на доставку', value: formatMoney(reconciliationTotals.deliveryExpenses) },
          { label: 'Чистое движение', value: formatMoney(paymentMethodReconciliation.length ? reconciliationTotals.netMovement : paymentTotal - activeReturnTotal) },
        ], 'Сверка денег за период')}
        {largestPayment>0&&<section className="report-inflow-plot" aria-label="Поступления по способам оплаты">
          <h3>Поступления по способам оплаты</h3>
          {paymentMethodReconciliation.map((row,index)=><div key={index}>
            <span>{row.method||'—'}</span><strong>{formatMoney(row.grossInflow)} ₸</strong>
            <i aria-hidden="true"><i style={{width:(100*Math.max(0,Number(row.grossInflow)||0)/largestPayment)+'%'}}/></i>
          </div>)}
        </section>}
        <section className="report-table-card">
          <div className="strict-section-head"><h3>Сверка по способам оплаты</h3><span className="soft-badge">без двойного счёта</span></div>
          <p className="strict-report-note">Все поступления = оплаты заказов + закрытие долга + доплаты по обменам. Чистое движение = все поступления − возвраты − расходы на доставку.</p>
          <div className="table-shell"><CompareTable className="data-table strict-report-table"><thead><tr><th>Способ оплаты</th><th className="num">Оплаты заказов</th><th className="num">Закрыли долг</th><th className="num">Доплата</th><th className="num">Все поступления</th><th className="num">Возврат</th><th className="num">Расход на доставку</th><th className="num">Чистое движение</th></tr></thead><tbody>
            {paymentMethodReconciliation.map((row) => <tr key={`payment-reconciliation-${row.method}`}><td>{row.method || '—'}</td><td className="num">{formatMoney(row.orderPayments)}</td><td className="num">{formatMoney(row.debtClosures)}</td><td className="num">{formatMoney(row.exchangeExtras)}</td><td className="num"><strong>{formatMoney(row.grossInflow)}</strong></td><td className="num">{formatMoney(row.refunds)}</td><td className="num">{formatMoney(row.deliveryExpenses||0)}</td><td className="num"><strong>{formatMoney(row.netMovement)}</strong></td></tr>)}
            {!paymentMethodReconciliation.length ? <tr><td colSpan={8} className="empty-state">Нет денежных операций за выбранный период.</td></tr> : null}
            {paymentMethodReconciliation.length ? <tr className="total-row"><td>ИТОГО</td><td className="num">{formatMoney(reconciliationTotals.orderPayments)}</td><td className="num">{formatMoney(reconciliationTotals.debtClosures)}</td><td className="num">{formatMoney(reconciliationTotals.exchangeExtras)}</td><td className="num">{formatMoney(reconciliationTotals.grossInflow)}</td><td className="num">{formatMoney(reconciliationTotals.refunds)}</td><td className="num">{formatMoney(reconciliationTotals.deliveryExpenses)}</td><td className="num">{formatMoney(reconciliationTotals.netMovement)}</td></tr> : null}
          </tbody></CompareTable></div>
        </section>
        <section className="report-table-card">
          <div className="strict-section-head"><h3>Сверка по дням</h3><span className="soft-badge">фактические даты операций</span></div>
          <div className="table-shell"><CompareTable className="data-table strict-report-table"><thead><tr><th>Дата</th><th className="num">Оплаты заказов</th><th className="num">Закрыли долг</th><th className="num">Доплата</th><th className="num">Поступления</th><th className="num">Возврат</th><th className="num">Расход на доставку</th><th className="num">Чистое</th></tr></thead><tbody>
            {paymentReconciliationByDay.map((row) => <tr key={`payment-reconciliation-day-${row.date}`}><td>{formatDateShort(row.date)}</td><td className="num">{formatMoney(row.orderPayments)}</td><td className="num">{formatMoney(row.debtClosures)}</td><td className="num">{formatMoney(row.exchangeExtras)}</td><td className="num">{formatMoney(row.grossInflow)}</td><td className="num">{formatMoney(row.refunds)}</td><td className="num">{formatMoney(row.deliveryExpenses||0)}</td><td className="num"><strong>{formatMoney(row.netMovement)}</strong></td></tr>)}
            {!paymentReconciliationByDay.length ? <tr><td colSpan={8} className="empty-state">Нет денежных операций за выбранный период.</td></tr> : null}
          </tbody></CompareTable></div>
        </section>
        <section className="report-table-card">
          <div className="strict-section-head"><h3>Оплаты по дням</h3><span className="soft-badge">фактическая дата оплаты</span></div>
          <div className="table-shell"><CompareTable className="data-table strict-report-table"><thead><tr><th>Дата оплаты</th>{paymentMethodNames.map((method) => <th className="num" key={`method-head-${method}`}>{method}</th>)}<th className="num">Итого</th></tr></thead><tbody>
            {paymentMethodsByDay.map((row) => <tr key={`payment-day-${row.date}`}><td>{formatDateShort(row.date)}</td>{paymentMethodNames.map((method) => <td className="num" key={`${row.date}-${method}`}>{formatMoney(row.methods?.[method] || 0)}</td>)}<td className="num"><strong>{formatMoney(row.total)}</strong></td></tr>)}
            {!paymentMethodsByDay.length ? <tr><td colSpan={paymentMethodNames.length + 2} className="empty-state">Нет оплат за выбранный период.</td></tr> : null}
          </tbody></CompareTable></div>
        </section>
      </>
    )

    const renderManagerReport = () => (
      <>
        {renderHeader('Продажи — по дате заказа; поступления и возвраты — по датам операций. Чистые поступления (факт плана) = поступило минус возвраты.')}
        {renderStatsTable([
          { label: 'Продажи', value: formatMoney(financeReport.overview.totalSales) },
          { label: 'Получено', value: formatMoney(financeReport.overview.totalReceived) },
          { label: 'Заказов', value: financeReport.overview.orderCount },
          { label: 'Долг заказов периода', value: formatMoney(financeReport.overview.periodDebt) },
          { label: 'Возвраты по дате операции', value: formatMoney(activeReturnTotal) },
          { label: 'Чистые поступления', value: formatMoney(Number(financeReport.overview.totalReceived || 0) - activeReturnTotal) },
        ])}
        <section className="report-table-card"><div className="strict-section-head"><h3>Итог по менеджерам</h3><span className="soft-badge">таблица за период</span></div><div className="table-shell"><CompareTable className="data-table strict-report-table manager-cash-report-table"><thead><tr><th>Менеджер</th><th className="num">Заказов</th><th className="num">Продажи</th><th className="num">Поступило</th><th className="num">Возвраты</th><th className="num">Чистые поступления</th><th className="num">Долг</th><th className="num">Средний чек</th></tr></thead><tbody>
          {financeReport.reports.managers.map((row) => <tr key={`manager-total-${row.manager_id || row.manager}`}><td><ManagerBadge name={row.manager} colorKey={row.color_key} compact /></td><td className="num">{row.order_count}</td><td className="num">{formatMoney(row.total_sales)}</td><td className="num">{formatMoney(row.total_received)}</td><td className="num">{formatMoney(row.total_returns)}</td><td className="num"><strong>{formatMoney(Number(row.total_received || 0) - Number(row.total_returns || 0))}</strong></td><td className="num">{formatMoney(row.total_debt)}</td><td className="num">{formatMoney(row.avg_check)}</td></tr>)}
          {!financeReport.reports.managers.length ? <tr><td colSpan={8} className="empty-state">Нет заказов за период.</td></tr> : null}
        </tbody></CompareTable></div></section>
        <section className="strict-report-section"><div className="strict-section-head"><h3>Детализация по дням</h3><span className="soft-badge">день → менеджеры</span></div>
          {managerDays.map((day) => <article className="strict-day-card" key={`manager-day-${day.date}`}><div className="strict-day-head"><strong>{formatDateShort(day.date)}</strong><span>{`продажи ${formatMoney(day.totalSales)} · поступило ${formatMoney(day.totalReceived)} · чистые ${formatMoney(Number(day.totalReceived || 0) - Number(day.totalReturns || 0))}`}</span></div><div className="table-shell"><CompareTable className="data-table strict-report-table manager-cash-report-table"><thead><tr><th>Менеджер</th><th className="num">Заказов</th><th className="num">Продажи</th><th className="num">Поступило</th><th className="num">Оплаты заказов</th><th className="num">Закрытие долгов</th><th className="num">Доплаты обмена</th><th className="num">Возвраты</th><th className="num">Чистые поступления</th><th className="num">Долг</th></tr></thead><tbody>{day.managers.map((row) => <tr key={`${day.date}-${row.managerId || row.manager}`}><td><ManagerBadge name={row.manager} colorKey={row.colorKey} compact /></td><td className="num">{row.order_count}</td><td className="num">{formatMoney(row.total_sales)}</td><td className="num">{formatMoney(row.total_received)}</td><td className="num">{formatMoney(row.primary_received)}</td><td className="num">{formatMoney(Number(row.debt_closed || 0) + Number(row.order_extra_received || 0))}</td><td className="num">{formatMoney(row.extra_received || 0)}</td><td className="num">{formatMoney(row.total_returns)}</td><td className="num"><strong>{formatMoney(Number(row.total_received || 0) - Number(row.total_returns || 0))}</strong></td><td className="num">{formatMoney(row.total_debt)}</td></tr>)}</tbody></CompareTable></div></article>)}
          {!managerDays.length ? <div className="empty-state">Детализации по дням нет.</div> : null}
        </section>
      </>
    )

    const renderProductReport = () => (
      <>
        {renderHeader('Товары из заказов с бизнес-датой заказа в выбранном периоде. Товары расположены по количеству проданных единиц. Средняя цена считается по продажам, где цена товара была сохранена отдельно. Старые заказы без цены по позиции в расчёт не входят.')}
        {renderStatsTable([
          { label: 'Единиц в заказах', value: productDays.reduce((sum, day) => sum + Number(day.quantity || 0), 0) },
          { label: 'Товаров', value: financeReport.reports.products.length },
          { label: 'Заказов с товарами', value: productDays.reduce((sum, day) => sum + Number(day.orderCount || 0), 0) },
          { label: 'Лидер продаж', value: financeReport.reports.products[0]?.product || '—' },
          
        ])}
        <section className="report-table-card"><div className="strict-section-head"><h3>Самые востребованные товары</h3><span className="soft-badge">по текущему составу заказов периода</span></div><div className="table-shell"><CompareTable className="data-table strict-report-table"><thead><tr><th>Товар</th><th className="num">В заказах</th><th className="num">Заказов</th><th className="num">Средняя цена продажи</th><th>Данные для средней цены</th></tr></thead><tbody>
          {financeReport.reports.products.map((row) => {
            const exactQuantity = Math.max(0, Number(row.itemized_quantity || 0))
            const totalQuantity = Math.max(0, Number(row.quantity || 0))
            const legacyQuantity = Math.max(0, Number(row.legacy_quantity || 0))
            return <tr key={`product-total-${row.product}`}>
              <td>{row.product}</td>
              <td className="num">{totalQuantity}</td>
              <td className="num">{row.order_count}</td>
              <td className="num">{exactQuantity > 0 && row.average_sold_price !== null && row.average_sold_price !== undefined ? formatMoney(row.average_sold_price) : '—'}</td>
              <td>{exactQuantity > 0
                ? legacyQuantity > 0
                  ? `учтено ${exactQuantity} из ${totalQuantity} шт.; по ${legacyQuantity} шт. цена позиции не сохранена`
                  : `учтены все ${exactQuantity} шт.`
                : 'Нет данных по цене отдельных позиций'}</td>
            </tr>
          })}
          {!financeReport.reports.products.length ? <tr><td colSpan={5} className="empty-state">Нет товаров за период.</td></tr> : null}
        </tbody></CompareTable></div></section>
        <section className="strict-report-section"><div className="strict-section-head"><h3>По датам заказов</h3><span className="soft-badge">дата заказа → товары</span></div>
          {productDays.map((day) => <article className="strict-day-card" key={`product-day-${day.date}`}><div className="strict-day-head"><strong>{formatDateShort(day.date)}</strong><span>{`${day.quantity} шт. · заказов ${day.orderCount}`}</span></div><div className="table-shell"><CompareTable className="data-table strict-report-table"><thead><tr><th>Товар</th><th className="num">Количество</th><th className="num">Заказов</th></tr></thead><tbody>{day.products.map((row) => <tr key={`${day.date}-${row.product}`}><td>{row.product}</td><td className="num">{row.quantity}</td><td className="num">{row.order_count}</td></tr>)}</tbody></CompareTable></div></article>)}
          {!productDays.length ? <div className="empty-state">Данных по датам заказов нет.</div> : null}
        </section>
      </>
    )

    const renderCityReport = () => (
      <>
        {renderHeader('Продажи по городам считаются по дате заказа, поступления — по фактической дате оплаты.')}
        {renderStatsTable([
          { label: 'Заказов', value: financeReport.overview.orderCount },
          { label: 'Городов', value: financeReport.reports.cities.length },
          { label: 'Сумма заказов', value: formatMoney(financeReport.overview.totalSales) },
          { label: 'Получено', value: formatMoney(financeReport.overview.totalReceived) },
          { label: 'Долг', value: formatMoney(financeReport.overview.periodDebt) },
          { label: 'Лидер', value: financeReport.reports.cities[0]?.city || '—' },
        ])}
        <CityOrdersExplorer rows={financeReport.reports.cities} apiFetch={apiFetch} onOpenOrder={openOrderFromFinance} startDate={financeReport.startDate} endDate={financeReport.endDate} salesChannel={financeReport.salesChannel} formatDateShort={formatDateShort} formatMoney={formatMoney} />
        <section className="strict-report-section"><div className="strict-section-head"><h3>По дням</h3><span className="soft-badge">продажи по дате заказа · деньги по дате операции</span></div>
          {cityDays.map((day) => <article className="strict-day-card" key={`city-day-${day.date}`}><div className="strict-day-head"><strong>{formatDateShort(day.date)}</strong><span>{`заказов ${day.orderCount} · сумма ${formatMoney(day.totalSales)}`}</span></div><div className="table-shell"><CompareTable className="data-table strict-report-table"><thead><tr><th>Город</th><th className="num">Заказов</th><th className="num">Сумма</th><th className="num">Получено</th><th className="num">Долг</th><th className="num">Клиентов</th><th className="num">Менеджеров</th><th className="num">Средний чек</th></tr></thead><tbody>{day.cities.map((row) => <tr key={`${day.date}-${row.city}`}><td>{row.city}</td><td className="num">{row.order_count}</td><td className="num">{formatMoney(row.total_sales)}</td><td className="num">{formatMoney(row.total_received)}</td><td className="num">{formatMoney(row.total_debt)}</td><td className="num">{row.clients}</td><td className="num">{row.managers}</td><td className="num">{formatMoney(row.avg_check)}</td></tr>)}</tbody></CompareTable></div></article>)}
          {!cityDays.length ? <div className="empty-state">Данных по датам заказов нет.</div> : null}
        </section>
      </>
    )

    const renderReturnsReport = () => (
      <>
        {renderHeader('Возвраты за выбранный период по фактической дате возврата.')}
        {renderStatsTable([
          { label: 'Количество возвратов', value: activeReturns.length },
          { label: 'Сумма возвратов', value: formatMoney(activeReturnTotal) },
          { label: 'Менеджеров', value: new Set(activeReturns.map((row) => row.manager || '—')).size },
        ])}
        <section className="report-table-card"><div className="strict-section-head"><h3>По менеджерам</h3><span className="soft-badge">итог за период</span></div><div className="table-shell"><CompareTable className="data-table strict-report-table"><thead><tr><th>Менеджер</th><th className="num">Сумма возвратов</th></tr></thead><tbody>
          {Object.entries(activeReturns.reduce<Record<string, number>>((acc, row) => { acc[row.manager || '—'] = (acc[row.manager || '—'] || 0) + Number(row.amount || 0); return acc }, {})).map(([manager, total]) => <tr key={`return-manager-${manager}`}><td><ManagerBadge name={manager} colorKey={managerColorFor(manager)} compact /></td><td className="num">{formatMoney(total)}</td></tr>)}
          {!activeReturns.length ? <tr><td colSpan={2} className="empty-state">За выбранный период возвратов нет.</td></tr> : null}
        </tbody></CompareTable></div></section>
        <section className="strict-report-section"><div className="strict-section-head"><h3>Возвраты по дням</h3><span className="soft-badge">фактическая дата возврата</span></div>
          {returnDays.map((day) => <article className="strict-day-card" key={`return-day-${day.date}`}><div className="strict-day-head"><strong>{formatDateShort(day.date)}</strong><span>{`${day.count} возвратов · ${formatMoney(day.total)}`}</span></div><div className="table-shell"><CompareTable className="data-table strict-report-table"><thead><tr><th>ID</th><th>Дата заказа</th><th>Дата возврата</th><th>Менеджер</th><th>Клиент</th><th className="num">Сумма</th><th>Товары</th><th>Комментарий</th></tr></thead><tbody>{day.returns.map((row) => <tr key={`return-row-${row.id}`}><td>{row.external_id}</td><td>{formatDateShort(row.order_date)}</td><td>{formatDateShort(row.operation_date || row.order_date)}</td><td><ManagerBadge name={row.manager} colorKey={managerColorFor(row.manager)} compact /></td><td>{row.customer}</td><td className="num">{formatMoney(row.amount)}</td><td>{row.items || '—'}</td><td>{row.comment || '—'}</td></tr>)}</tbody></CompareTable></div></article>)}
          {!returnDays.length ? <div className="empty-state">Детализации по возвратам нет.</div> : null}
        </section>
      </>
    )

    const renderDebtReport = () => (
      <>
        {renderHeader('Закрытия долгов за выбранный период по фактической дате оплаты.')}
        {renderStatsTable([
          { label: 'Количество закрытий', value: financeReport.reports.closedDebts.length },
          { label: 'Сумма закрытий', value: formatMoney(closedDebtTotal) },
          { label: 'Заказов', value: new Set(financeReport.reports.closedDebts.map((row) => row.order_id)).size },
          { label: 'Менеджеров', value: closedDebtDays.reduce((set, day) => { day.rows.forEach((row) => set.add(row.manager)); return set }, new Set<string>()).size },
        ])}
        <section className="report-table-card"><div className="strict-section-head"><h3>По менеджерам</h3><span className="soft-badge">итог за период</span></div><div className="table-shell"><CompareTable className="data-table strict-report-table"><thead><tr><th>Менеджер</th><th className="num">Сумма закрытий</th></tr></thead><tbody>
          {Object.entries(closedDebtDays.flatMap((day) => day.rows).reduce<Record<string, number>>((acc, row) => { acc[row.manager || '—'] = (acc[row.manager || '—'] || 0) + Number(row.amount || 0); return acc }, {})).map(([manager, total]) => <tr key={`debt-manager-${manager}`}><td><ManagerBadge name={manager} colorKey={managerColorFor(manager)} compact /></td><td className="num">{formatMoney(total)}</td></tr>)}
          {!financeReport.reports.closedDebts.length ? <tr><td colSpan={2} className="empty-state">За выбранный период закрытий долга нет.</td></tr> : null}
        </tbody></CompareTable></div></section>
        <section className="strict-report-section"><div className="strict-section-head"><h3>Закрытия по дням</h3><span className="soft-badge">фактическая дата оплаты</span></div>
          {closedDebtDays.map((day) => <article className="strict-day-card" key={`debt-day-${day.date}`}><div className="strict-day-head"><strong>{formatDateShort(day.date)}</strong><span>{`${day.count} закрытий · ${formatMoney(day.total)}`}</span></div><div className="table-shell"><CompareTable className="data-table strict-report-table"><thead><tr><th>Заказ</th><th>Дата заказа</th><th>Дата оплаты</th><th>Менеджер</th><th>Клиент</th><th>Город</th><th className="num">Сумма</th><th>Способ</th><th>Комментарий</th></tr></thead><tbody>{day.rows.map((row) => <tr key={`debt-row-${row.id}`}><td>{row.external_id}</td><td>{formatDateShort(row.order_date)}</td><td>{formatDateShort(row.operation_date || row.order_date)}</td><td><ManagerBadge name={row.manager} colorKey={managerColorFor(row.manager)} compact /></td><td>{row.customer}</td><td>{row.city || '—'}</td><td className="num">{formatMoney(row.amount)}</td><td>{row.method || '—'}</td><td>{row.comment || '—'}</td></tr>)}</tbody></CompareTable></div></article>)}
          {!closedDebtDays.length ? <div className="empty-state">Детализации по закрытым долгам нет.</div> : null}
        </section>
      </>
    )

    const renderLeadReport = () => {
      const totals = financeReport.reports.leadsTotals
      return <>{renderHeader('Лиды за период: принятые, неквал, квал, продажи и конверсия.')}
        {renderStatsTable([
          { label: 'Принято', value: totals?.acceptedCount || 0 },
          { label: 'Неквал', value: totals?.badCount || 0 },
          { label: 'Квал', value: totals?.qualifiedCount || 0 },
          { label: 'Продажи', value: totals?.salesCount || 0 },
          { label: 'Общая конверсия', value: formatPercent((totals?.qualifiedCount || 0) > 0 ? (totals?.salesCount || 0) / totals.qualifiedCount : 0) },
        ])}
        <section className="report-table-card"><div className="strict-section-head"><h3>Лиды по менеджерам</h3><span className="soft-badge">таблица за период</span></div><div className="table-shell"><CompareTable className="data-table strict-report-table"><thead><tr><th>Дата</th><th>Менеджер</th><th className="num">Принято</th><th className="num">Неквал</th><th className="num">Квал</th><th className="num">Продажи</th><th className="num">Конверсия</th></tr></thead><tbody>{(financeReport.reports.leads || []).map((row) => <tr key={`lead-report-row-${row.id}`}><td>{formatDateShort(row.date)}</td><td><ManagerBadge name={row.manager} colorKey={managerColorFor(row.manager, row.managerId, row.managerColor)} compact /></td><td className="num">{row.acceptedCount}</td><td className="num">{row.badCount}</td><td className="num">{row.qualifiedCount}</td><td className="num">{row.salesCount}</td><td className="num">{formatPercent(row.conversionRate)}</td></tr>)}{!(financeReport.reports.leads || []).length ? <tr><td colSpan={8} className="empty-state">Лидов за период нет.</td></tr> : null}</tbody></CompareTable></div></section></>
    }

    const renderCallCentreReport = () => {
      const totals = financeReport.reports.callCentreTotals
      return <>{renderHeader('Call Centre: звонки, фейки, отказники, потенциалы и процент дозвона.')}
        {renderStatsTable([
          { label: 'Лиды', value: totals?.acceptedLeads || 0 },
          { label: 'Звонки', value: totals?.callsMade || 0 },
          { label: 'Принято', value: totals?.callsAccepted || 0 },
          { label: 'Потенциалы', value: totals?.potentialCount || 0 },
        ])}
        <section className="report-table-card"><div className="strict-section-head"><h3>Call Centre по менеджерам</h3><span className="soft-badge">таблица за период</span></div><div className="table-shell"><CompareTable className="data-table strict-report-table"><thead><tr><th>Дата</th><th>Менеджер</th><th className="num">Лиды</th><th className="num">Звонки</th><th className="num">Принято</th><th className="num">Фейки</th><th className="num">Отказники</th><th className="num">Потенциалы</th><th className="num">% дозвона</th></tr></thead><tbody>{(financeReport.reports.callCentre || []).map((row) => <tr key={`cc-report-row-${row.id}`}><td>{formatDateShort(row.date)}</td><td><ManagerBadge name={row.manager} colorKey={managerColorFor(row.manager, row.managerId, row.managerColor)} compact /></td><td className="num">{row.acceptedLeads}</td><td className="num">{row.callsMade}</td><td className="num">{row.callsAccepted}</td><td className="num">{row.fakeCount}</td><td className="num">{row.refusalCount}</td><td className="num">{row.potentialCount}</td><td className="num">{formatPercent(row.callAcceptanceRate)}</td></tr>)}{!(financeReport.reports.callCentre || []).length ? <tr><td colSpan={9} className="empty-state">Call Centre за период нет.</td></tr> : null}</tbody></CompareTable></div></section></>
    }

    return (
      <div id="selectedFinanceReportExport" className="finance-report-shell selected-report-shell strict-report-shell">
        {financeReport.salesChannel&&<div className="strict-report-note">Канал продаж: {salesChannelLabel(financeReport.salesChannel)}</div>}
        {renderActions()}
        {financeReportType === 'payments' ? renderPaymentReport() : null}
        {financeReportType === 'managers' ? renderManagerReport() : null}
        {financeReportType === 'products' ? renderProductReport() : null}
        {financeReportType === 'cities' ? renderCityReport() : null}
        {financeReportType === 'returns' ? renderReturnsReport() : null}
        {financeReportType === 'debts' ? renderDebtReport() : null}
        {financeReportType === 'leads' ? renderLeadReport() : null}
        {financeReportType === 'callCentre' ? renderCallCentreReport() : null}
      </div>
    )
  
}
