// @ts-nocheck -- view extracted from the legacy monolith; typed view-models are the next refactor stage.
import {MobileFold,usePhone} from '../../components/mobile/MobileWorkspace'
import {useState} from 'react'
import {SalesChannelSelector,retailOnlyReport} from '../finance/SalesChannelSelector'
import {WholesaleFinanceReport} from './WholesaleFinanceReport'
import { FinanceReportContentRenderer } from '../renderers/FinanceReportContentRenderer'
type SectionContext = Record<string, any>

export function ReportsSection({ ctx }: { ctx: SectionContext }) {
  const {
    financeReportBusy,
    financeReportFilters,
    financeReportOptions,
    financeReportType,
    getPeriodRange,
    reloadFinanceReports,
    financeReportContentCtx,
    sectorStyle,
    setFinanceReportFilters,
    setFinanceReportType,
  } = ctx

  const [salesChannels,setSalesChannels]=useState(false)
  const [salesBusy,setSalesBusy]=useState(false)
  const [salesRevision,setSalesRevision]=useState(0)
  const channelMode=Boolean(ctx.wholesaleReportsEnabled&&salesChannels)
  const phone=usePhone()
  const control=(<label>
                    Тип отчёта
                    <select value={channelMode?'sales-channels':financeReportType} onChange={(event) => {const value=event.target.value;setSalesChannels(value==='sales-channels');if(value!=='sales-channels')setFinanceReportType(value as FinanceReportType)}}>
                      {ctx.wholesaleReportsEnabled&&<option value="sales-channels">Продажи и маржинальность</option>}
                      {financeReportOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                    </select>
                  </label>)
  const period=(<div className={ctx.designB?'b-presets':'reports-filter-header'}>
                  <div>
                    <h3>Сводные отчёты</h3>
                    {!channelMode&&<div className="muted-note">{financeReportOptions.find(o=>o.value===financeReportType)?.note}</div>}
                  </div>
                  <div className={ctx.designB?'b-tabs b-periods':'reports-period-buttons'} role="tablist" aria-label="Период отчёта">
                    <button className="secondary compact" type="button" onClick={() => setFinanceReportFilters(getPeriodRange('today'))}>Сегодня</button>
                    <button className="secondary compact" type="button" onClick={() => setFinanceReportFilters(getPeriodRange('yesterday'))}>Вчера</button>
                    <button className="secondary compact" type="button" onClick={() => setFinanceReportFilters(getPeriodRange('month'))}>Месяц</button>
                    <button className="secondary compact" type="button" onClick={() => setFinanceReportFilters(getPeriodRange('year'))}>Год</button>
                  </div>
                </div>)
  const dates=(<><label>
                    Начало периода
                    <input
                      type="date"
                      value={financeReportFilters.dateFrom}
                      onChange={(event) => setFinanceReportFilters((current) => ({ ...current, dateFrom: event.target.value }))}
                    />
                  </label>
                  <label>
                    Конец периода
                    <input
                      type="date"
                      value={financeReportFilters.dateTo}
                      onChange={(event) => setFinanceReportFilters((current) => ({ ...current, dateTo: event.target.value }))}
                    />
                  </label></>)
  const actions=(<div className="actions orders-filter-actions">
                    <button className="primary" type="button" disabled={channelMode?salesBusy:financeReportBusy} onClick={() => channelMode?setSalesRevision(v=>v+1):void reloadFinanceReports()}>
                      {(channelMode?salesBusy:financeReportBusy) ? 'Считаю…' : 'Показать отчёт'}
                    </button>
                  </div>)
  return (
    <article className={ctx.designB?'b-report':'card wide sector-reports'} id="reports" style={sectorStyle('reports')}>
              {ctx.designB ? ctx.canViewFinance&&<a className="b-to-finance" href="#finance">← Финансы</a> : <div className="card-label">Отчёты</div>}
              <div className="card-meta">
                Выберите показатель и период.
              </div>
    
              {ctx.wholesaleReportsEnabled && (channelMode || !retailOnlyReport(financeReportType) ? <SalesChannelSelector value={ctx.salesChannel} onChange={ctx.setSalesChannel}/> : <div className="muted-note">Только розничные продажи</div>)}
              <div className={ctx.designB?'b-report-filters':'orders-filter-panel reports-workspace-panel'}>
                {phone?<>{control}
                  <MobileFold title={'Период · '+[financeReportFilters.dateFrom,financeReportFilters.dateTo].map(s=>s?.split('-').reverse().join('.')).join(' — ')}>
                    {period}
                    <div className={ctx.designB?'b-dates':'orders-filter-grid reports-main-filter-grid'}>{dates}</div>
                  </MobileFold>
                  {!channelMode&&<small>{financeReportOptions.find(o=>o.value===financeReportType)?.note}</small>}
                  {actions}
                </>:<>{period}
                  <div className={ctx.designB?'b-dates':'orders-filter-grid reports-main-filter-grid'}>{control}{dates}{actions}</div>
                </>}
              </div>
    
              {channelMode ? (ctx.reportsActive&&<WholesaleFinanceReport apiFetch={financeReportContentCtx.apiFetch} from={financeReportFilters.dateFrom} to={financeReportFilters.dateTo} revision={salesRevision} onBusy={setSalesBusy} selectedChannel={ctx.salesChannel}/>) : financeReportBusy ? <div className="mobile-read" role="status">Обновляем отчёт…</div>:FinanceReportContentRenderer({...financeReportContentCtx,financeReport:ctx.wholesaleReportsEnabled&&(financeReportContentCtx.financeReport?.salesChannel||'all')!==ctx.effectiveReportChannel?null:financeReportContentCtx.financeReport})}
            </article>
  )
}
