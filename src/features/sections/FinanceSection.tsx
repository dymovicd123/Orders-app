// @ts-nocheck -- view extracted from the legacy monolith; typed view-models are the next refactor stage.
import { SalesChannelSelector } from '../finance/SalesChannelSelector'
import { FinanceDashboardRenderer } from '../renderers/FinanceDashboardRenderer'
import {MobileFold} from '../../components/mobile/MobileWorkspace'
type SectionContext = Record<string, any>

export function FinanceSection({ ctx }: { ctx: SectionContext }) {
  const {
    financeMode,
    financeReportBusy,
    financeReportFilters,
    getPeriodRange,
    financeDashboardCtx,
    sectorStyle,
    setFinanceReportFilters,
  } = ctx
  const singleDay = Boolean(financeReportFilters.dateFrom && financeReportFilters.dateFrom === financeReportFilters.dateTo)
  const periodApplies = !['cash', 'methods', 'dds'].includes(financeMode)

  return (
    <article className={ctx.designB?'b-finance':'card wide sector-finance'} id="finance" style={sectorStyle('finance')}>
      {!ctx.designB && <div className="card-label">Финансы</div>}

      {ctx.salesChannelsEnabled && periodApplies && <SalesChannelSelector value={ctx.salesChannel} onChange={ctx.setSalesChannel}/>}
      {ctx.salesChannelsEnabled && !periodApplies && <div className="muted-note">Общий учёт компании</div>}
      {periodApplies ? (
        <MobileFold title={'Период · '+financeReportFilters.dateFrom.split('-').reverse().join('.')+' — '+financeReportFilters.dateTo.split('-').reverse().join('.')}>
        <div className={ctx.designB?'b-range':'orders-filter-panel finance-workspace-panel'}>
          <div className={ctx.designB?'b-presets':'reports-filter-header'}>
            <div>
              <h3>{singleDay ? 'День' : 'Период'}</h3>
              <div className="muted-note">{financeMode==='profitability'?'Период анализа прибыльности и расчёта чистой прибыли.':'Все операции ниже относятся именно к выбранным датам. Поздний ввод помечается отдельно.'}</div>
            </div>
            <div className={ctx.designB?'b-tabs b-periods':'reports-period-buttons'} role="group" aria-label="Период финансов">
              <button className="secondary compact" type="button" aria-pressed={singleDay} onClick={() => setFinanceReportFilters(getPeriodRange('today'))}>Выбрать день</button>
              <button className="secondary compact" type="button" onClick={() => setFinanceReportFilters(getPeriodRange('yesterday'))}>Вчера</button>
              <button className="secondary compact" type="button" onClick={() => setFinanceReportFilters(getPeriodRange('month'))}>Месяц</button>
              <button className="secondary compact" type="button" onClick={() => setFinanceReportFilters(getPeriodRange('year'))}>Год</button>
            </div>
          </div>
          <div className={ctx.designB?'b-dates':'orders-filter-grid reports-main-filter-grid'}>
            {singleDay ? (
              <label>Дата<input type="date" value={financeReportFilters.dateFrom} onChange={(event) => setFinanceReportFilters({ dateFrom: event.target.value, dateTo: event.target.value })} /></label>
            ) : <>
              <label>
                С
                <input type="date" value={financeReportFilters.dateFrom} onChange={(event) => setFinanceReportFilters((current) => ({ ...current, dateFrom: event.target.value }))} />
              </label>
              <label>
                По
                <input type="date" value={financeReportFilters.dateTo} onChange={(event) => setFinanceReportFilters((current) => ({ ...current, dateTo: event.target.value }))} />
              </label>
            </>}
            {financeMode!=='profitability'&&<div className="finance-auto-refresh" aria-live="polite">
              <span className={`status-pill ${financeReportBusy ? 'status-warning' : 'status-online'}`}>
                {financeReportBusy ? 'Обновляю...' : 'Данные актуальны'}
              </span>
            </div>}
          </div>
        </div>
        </MobileFold>
      ) : financeMode === 'dds' ? null : (
        <div className="muted-note finance-current-scope-note">
          {financeMode === 'cash'
            ? 'Касса показывает текущее состояние наличных. Выбранный на других вкладках период здесь не применяется.'
            : 'Справочник способов оплаты не зависит от выбранного периода.'}
        </div>
      )}

      {FinanceDashboardRenderer({...financeDashboardCtx,designB:ctx.designB,canViewReports:ctx.canViewReports,financeActive:ctx.active,performancePeriod:financeReportFilters,performanceChannel:ctx.salesChannelsEnabled?ctx.salesChannel:'all',financeReport: ctx.salesChannelsEnabled && (financeDashboardCtx.financeReport?.salesChannel || 'all')!==ctx.salesChannel ? null : financeDashboardCtx.financeReport})}
    </article>
  )
}
