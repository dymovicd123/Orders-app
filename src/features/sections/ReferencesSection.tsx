// @ts-nocheck -- view extracted from the legacy monolith; typed view-models are the next refactor stage.
import { MobileFold, usePhone } from '../../components/mobile/MobileWorkspace'
import { useEffect, useState } from 'react'
import { ReferenceIntegrityPanel } from './ReferenceIntegrityPanel'
import { ReferenceMergeWorkspace } from './ReferenceMergeWorkspace'
import { CatalogUndoCases } from './CatalogUndoCases'
import '../../styles/reference-integrity-entry.css'
type SectionContext = Record<string, any>

export function ReferencesSection({ ctx }: { ctx: SectionContext }) {
  const phone = usePhone()
  const showEditor = () => {
    if (phone) requestAnimationFrame(() => document.getElementById('reference-form')?.scrollIntoView({block:'start'}))
  }
  const selectRow = (item) => {
    setReferenceDraft({id:item.id, value:item.value, sortOrder:String(item.sortOrder ?? 0), isActive:item.isActive})
    showEditor()
  }
  const {
    apiFetch,
    askActionConfirmation,
    filteredReferenceItems,
    formatDateShort,
    FriendlyNumberInput,
    isAdmin,
    loadReferenceItems,
    normalizeSuggestion,
    referenceBusy,
    referenceDraft,
    referenceGroups,
    referenceItems,
    referenceKind,
    referenceSearch,
    referenceStats,
    referenceStatusFilter,
    removeReferenceEntry,
    resetReferenceDraft,
    saveReferenceEntry,
    sectorStyle,
    selectedReferenceKindConfig,
    selectReferenceKind,
    setReferenceDraft,
    setReferenceSearch,
    setReferenceStatusFilter,
  } = ctx

  // Keep the daily reference list first; maintenance tools load only on request.
  type MaintenanceView = 'duplicates' | 'merge' | 'cases'
  const [maintenanceView, setMaintenanceView] = useState<MaintenanceView | null>(null)
  const [navigationRequest, setNavigationRequest] = useState<{ view: MaintenanceView; sequence: number } | null>(null)
  const showMaintenance = (view: MaintenanceView) => {
    setMaintenanceView(view)
    // Increment even when already open: every shortcut click must navigate.
    setNavigationRequest(previous => ({ view, sequence: (previous?.sequence ?? 0) + 1 }))
  }
  useEffect(() => {
    if (!navigationRequest) return
    // Wait until React has opened the target details and laid out its contents.
    const frame = window.requestAnimationFrame(() => {
      const id = navigationRequest.view === 'merge' ? 'reference-merge-actions'
        : navigationRequest.view === 'cases' ? 'reference-undo-cases-actions'
        : 'reference-duplicates-actions'
      const summary = document.getElementById(id)?.querySelector<HTMLElement>('summary')
      if (!summary) return
      summary.focus({ preventScroll: true })
      summary.scrollIntoView({
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
        block: 'start',
      })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [navigationRequest])

  return (
    <section className="card wide sector-references" id="references" style={sectorStyle('references')}>
              <div className="references-hero">
                <div className="references-hero-main">
                  <div className="card-label">Справочники</div>
                  <h2>Все рабочие справочники</h2>
                  <p>
                    Единое место для городов, доставки, способов оплаты, цветов, материалов, длин,
                    размеров и причин операций. Эти значения доступны и в соответствующих рабочих формах.
                  </p>
                  <div className="reference-hero-badges">
                    <span className="status-pill status-online">Активных: {referenceStats.active}</span>
                    <span className="status-pill status-offline">Отключённых: {referenceStats.inactive}</span>
                    <span className="status-pill">Всего в выбранном списке: {referenceStats.total}</span>
                    <span className="status-pill">Списков всего: {referenceStats.kinds}</span>
                  </div>
                </div>
                <div className="references-hero-aside">
                  <div className="references-hero-aside-title">Текущий раздел</div>
                  <strong>{selectedReferenceKindConfig.label}</strong>
                  <span>{selectedReferenceKindConfig.help}</span>
                  <button
                    className="secondary compact"
                    type="button"
                    onClick={() => selectReferenceKind(referenceKind)}
                  >
                    Обновить список
                  </button>
                </div>
              </div>
    
              <div className="reference-routing-note">
                <span><strong>Справочники</strong> — центральное место для значений.</span>
                <span><strong>Склад → Товары</strong> — быстрый доступ к характеристикам.</span>
                <span><strong>Команда</strong> — сотрудники и их доступ.</span>
              </div>
    
              <label className="mobile-field">Справочник
                <select value={referenceKind} onChange={event=>selectReferenceKind(event.target.value)}>
                  {referenceGroups.map(group=><option key={group.kind} value={group.kind}>{group.label} · {group.count}</option>)}
                </select>
              </label>
              <div className="reference-kind-grid">
                {referenceGroups.map((group) => (
                  <button
                    key={group.kind}
                    type="button"
                    className={`reference-kind-card ${referenceKind === group.kind ? 'is-active' : ''}`}
                    onClick={() => selectReferenceKind(group.kind)}
                  >
                    <span className="reference-kind-card-top">
                      <strong>{group.label}</strong>
                      <span>{group.count}</span>
                    </span>
                    <small>{group.help}</small>
                  </button>
                ))}
              </div>
    
              <MobileFold title="Дубли и объединение">
              <div className="reference-maintenance-shortcuts" aria-label="Дополнительные действия со справочниками">
                <span>Нужно исправить повторяющиеся значения?</span>
                <div className="reference-maintenance-shortcut-actions">
                  <button className="secondary compact" type="button" onClick={() => showMaintenance('duplicates')}>
                    Найти дубли
                  </button>
                  <button className="secondary compact" type="button" onClick={() => showMaintenance('merge')}>
                    Объединить значения
                  </button>
                  {isAdmin ? <button className="secondary compact" type="button" onClick={() => showMaintenance('cases')}>
                    Разобрать прежнее объединение
                  </button> : null}
                </div>
              </div>

              </MobileFold>
              <div className="references-toolbar" id="reference-search">
                <label className="inventory-search">
                  <span>Поиск</span>
                  <div className="references-search-shell">
                    <input
                      value={referenceSearch}
                      onChange={(event) => setReferenceSearch(event.target.value)}
                      placeholder="Поиск по значению, порядку или статусу"
                    />
                    {referenceSearch ? (
                      <button
                        className="secondary compact reference-clear-btn"
                        type="button"
                        onClick={() => setReferenceSearch('')}
                      >
                        Очистить
                      </button>
                    ) : null}
                  </div>
                </label>
    
                <div className="reference-status-filters">
                  <button
                    type="button"
                    className={`secondary compact ${referenceStatusFilter === 'all' ? 'is-active' : ''}`}
                    onClick={() => setReferenceStatusFilter('all')}
                  >
                    Все
                  </button>
                  <button
                    type="button"
                    className={`secondary compact ${referenceStatusFilter === 'active' ? 'is-active' : ''}`}
                    onClick={() => setReferenceStatusFilter('active')}
                  >
                    Активные
                  </button>
                  <button
                    type="button"
                    className={`secondary compact ${referenceStatusFilter === 'inactive' ? 'is-active' : ''}`}
                    onClick={() => setReferenceStatusFilter('inactive')}
                  >
                    Отключённые
                  </button>
                </div>
    
                <button className="secondary compact" type="button" onClick={() => void loadReferenceItems(referenceKind, true)}>
                  {referenceBusy ? 'Загружаю...' : 'Обновить'}
                </button>
              </div>
    
              <div className="references-layout">
                <section className="mini-panel reference-list-panel">
                  <div className="mini-panel-head">
                    <div>
                      <h3>{selectedReferenceKindConfig.label}</h3>
                      <p className="mini-panel-note">
                        Показано {referenceStats.filtered} из {referenceStats.total}. Здесь доступны и активные, и отключённые значения.
                      </p>
                    </div>
                    <button
                      className="secondary compact"
                      type="button"
                      onClick={() => { resetReferenceDraft(); showEditor() }}
                    >
                      Новый элемент
                    </button>
                  </div>
    
                  <div className="reference-list">
                    {referenceBusy && !referenceItems.length ? (
                      <div className="empty-state">Загружаю значения...</div>
                    ) : filteredReferenceItems.length ? (
                      filteredReferenceItems.map((item) => (
                        <div
                          key={item.id}
                          className={`reference-row ${item.isActive ? '' : 'is-disabled'} ${referenceDraft.id === item.id ? 'is-selected' : ''}`}
                          role="button"
                          tabIndex={0}
                          onClick={() => selectRow(item)}
                          onKeyDown={event => {
                            if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
                              event.preventDefault()
                              selectRow(item)
                            }
                          }}
                        >
                          <div className="reference-row-main">
                            <div className="reference-row-title">
                              <strong>{item.value}</strong>
                              <span className={`status-pill ${item.isActive ? 'status-online' : 'status-offline'}`}>
                                {item.isActive ? 'Активно' : 'Отключено'}
                              </span>
                            </div>
                            <span>
                              Порядок: {item.sortOrder ?? 0} · Обновлено: {formatDateShort(item.updatedAt || item.createdAt || '')}
                            </span>
                          </div>
                          <div className="reference-row-side">
                            <span className="reference-row-order">#{item.sortOrder ?? 0}</span>
                            {isAdmin ? (
                              <div className="reference-row-actions">
                                <button
                                  className="secondary compact"
                                  type="button"
                                  onClick={(event) => {
                                    event.stopPropagation()
                                    selectRow(item)
                                  }}
                                >
                                  Править
                                </button>
                                <button
                                  className="ghost danger compact"
                                  type="button"
                                  onClick={async (event) => {
                                    event.stopPropagation()
                                    if (await askActionConfirmation('Удалить «' + item.value + '» из списка выбора? Ранее оформленные заказы сохранятся. Если нужно заменить название в заказах текущего месяца, сначала используйте объединение.')) {
                                      void removeReferenceEntry(item.id)
                                    }
                                  }}
                                >
                                  Удалить из списка
                                </button>
                              </div>
                            ) : null}
                          </div>
                        </div>
                      ))
                    ) : (
                      <div className="empty-state">По запросу ничего не найдено.</div>
                    )}
                  </div>
                </section>
    
                <section className="mini-panel reference-editor-panel" id="reference-form">
                  {phone && <button className="secondary" type="button" onClick={() => document.getElementById('reference-search')?.scrollIntoView({block:'start'})}>← К списку</button>}
                  <div className="mini-panel-head">
                    <div>
                      <h3>{referenceDraft.id ? 'Редактирование' : 'Добавление'}</h3>
                      <p className="mini-panel-note">
                        Значение сохранится в верхнем регистре и сразу попадёт в списки формы.
                      </p>
                    </div>
                  </div>
    
                  <div className="reference-editor-preview">
                    <span className="status-pill status-online">Раздел: {selectedReferenceKindConfig.label}</span>
                    <strong>{normalizeSuggestion(referenceDraft.value) || selectedReferenceKindConfig.placeholder}</strong>
                    <p>{selectedReferenceKindConfig.help}</p>
                  </div>
    
                  <div className="subgrid reference-form-grid">
                    <label className="wide-field">
                      <span>Значение</span>
                      <input
                        value={referenceDraft.value}
                        onChange={(event) => setReferenceDraft((current) => ({ ...current, value: event.target.value.toUpperCase() }))}
                        placeholder={selectedReferenceKindConfig.placeholder}
                      />
                    </label>
                    <label>
                      <span>Порядок</span>
                      <FriendlyNumberInput
                        type="number"
                        value={referenceDraft.sortOrder}
                        onChange={(event) => setReferenceDraft((current) => ({ ...current, sortOrder: event.target.value }))}
                        placeholder="0"
                      />
                    </label>
                    <label className="checkbox-row reference-active-toggle">
                      <input
                        type="checkbox"
                        checked={referenceDraft.isActive}
                        onChange={(event) => setReferenceDraft((current) => ({ ...current, isActive: event.target.checked }))}
                      />
                      Активно
                    </label>
                  </div>
    
                  <div className="actions">
                    <button className="primary" type="button" disabled={!isAdmin} onClick={() => void saveReferenceEntry()}>
                      {referenceDraft.id ? 'Сохранить изменения' : 'Добавить значение'}
                    </button>
                    <button className="secondary" type="button" onClick={() => resetReferenceDraft()}>
                      Сбросить
                    </button>
                  </div>
                </section>
              </div>
              <section className="reference-maintenance" id="reference-maintenance" aria-label="Дополнительные действия со справочниками">
                <div className="reference-maintenance-heading">
                  <h3>Дополнительные действия</h3>
                  <p>Для повседневной работы используйте список и форму выше. Здесь можно найти повторы и объединить значения, когда это действительно нужно.</p>
                </div>
                <details
                  className="reference-integrity-entry"
                  id="reference-duplicates-actions"
                  data-feature="reference-duplicates"
                  open={maintenanceView === 'duplicates'}
                >
                  <summary className="reference-integrity-entry-summary"
                    onClick={(event) => { event.preventDefault(); setMaintenanceView(current => current === 'duplicates' ? null : 'duplicates') }}>
                    <span className="reference-integrity-entry-copy">
                      <strong>Найти похожие записи и варианты товаров</strong>
                      <small>Проверить совпадения, остатки и связанные заказы, прежде чем убирать лишнее.</small>
                    </span>
                    <span className="reference-integrity-entry-open">{maintenanceView === 'duplicates' ? 'Свернуть' : 'Посмотреть совпадения'}</span>
                  </summary>
                  {maintenanceView === 'duplicates' ? (
                    isAdmin ? (
                      <ReferenceIntegrityPanel
                        apiFetch={apiFetch}
                        isAdmin={isAdmin}
                        askActionConfirmation={askActionConfirmation}
                        onHidden={async () => {
                          await Promise.all([
                            ctx.loadReferencesData(true),
                            ctx.loadReferenceItems(ctx.referenceKind, true),
                            ctx.loadReferenceKindCounts(ctx.referenceGroups.map((group: any) => group.kind), true),
                          ])
                        }}
                      />
                    ) : (
                      <p className="reference-integrity-entry-restricted">
                        Проверка и объединение дублей доступны администратору. Войдите с административной учётной записью.
                      </p>
                    )
                  ) : null}
                </details>
                <details
                  className="reference-integrity-entry reference-merge-entry"
                  id="reference-merge-actions"
                  open={maintenanceView === 'merge'}
                >
                  <summary className="reference-integrity-entry-summary"
                    onClick={(event) => { event.preventDefault(); setMaintenanceView(current => current === 'merge' ? null : 'merge') }}>
                    <span className="reference-integrity-entry-copy">
                      <strong>Объединить значения</strong>
                      <small>Выбрать, какое название убрать и какое сохранить. Перед изменениями система покажет последствия.</small>
                    </span>
                    <span className="reference-integrity-entry-open">{maintenanceView === 'merge' ? 'Свернуть' : 'Открыть объединение'}</span>
                  </summary>
                  {maintenanceView === 'merge' ? (
                    <ReferenceMergeWorkspace apiFetch={apiFetch} isAdmin={isAdmin} initialKind={referenceKind} askActionConfirmation={askActionConfirmation}
                      onMerged={async () => {
                        await Promise.all([
                          ctx.loadReferencesData(true),
                          ctx.loadReferenceItems(ctx.referenceKind, true),
                          ctx.loadReferenceKindCounts(ctx.referenceGroups.map((group: any) => group.kind), true),
                        ])
                      }} />
                  ) : null}
                </details>
                {isAdmin ? <details
                  className="reference-integrity-entry reference-undo-entry"
                  id="reference-undo-cases-actions"
                  open={maintenanceView === 'cases'}
                >
                  <summary className="reference-integrity-entry-summary"
                    onClick={(event) => { event.preventDefault(); setMaintenanceView(current => current === 'cases' ? null : 'cases') }}>
                    <span className="reference-integrity-entry-copy">
                      <strong>Разобрать прежнее объединение товаров</strong>
                      <small>Проверить связанные заказы, резервы и движения склада. Получить план исправления без опасного автоматического отката.</small>
                    </span>
                    <span className="reference-integrity-entry-open">{maintenanceView === 'cases' ? 'Свернуть' : 'Открыть разбор'}</span>
                  </summary>
                  {maintenanceView === 'cases' ? <CatalogUndoCases apiFetch={apiFetch} isAdmin={isAdmin} /> : null}
                </details> : null}
              </section>
            </section>
  )
}
