import {SectionJump} from '../../../components/mobile/MobileWorkspace'
import { useEffect, useMemo, useState } from 'react'
import type { CatalogResponse, CatalogVariantRecord, InventoryResponse } from '../../../app/types'
import { skuBarcodeForVariantId } from '../../../../shared/barcode-sku.ts'
import { renderPrintSheet } from './barcodePrintSheet'
import { PrintSettings, usePrintFormat } from './PrintSettings'
import { MAX_BARCODE_PRINT_LABELS, labelBatch, labelGrid } from './barcodePrintPages'
import { BarcodeScannerCheck } from './BarcodeScannerCheck'
import './barcodePrintWorkspace.css'

type Source = 'warehouse' | 'boutique'
type StockSnapshots = Record<Source, InventoryResponse | null>
type Props = {
  catalog: CatalogResponse | null
  stock: StockSnapshots
  onReload: () => Promise<{ catalog: CatalogResponse; warehouse: InventoryResponse; boutique: InventoryResponse } | null>
  receipt?: ArrivalSkuPrintReceipt
  onDismiss?: () => void
  embeddedAfterArrival?: boolean
  receiptKind?: 'arrival' | 'stocktake' | 'receiving'
  dismissLabel?: string
}

export type ArrivalSkuPrintReceipt = {
  operationId: string
  source: 'warehouse' | 'boutique'
  items: Array<{ variantId: number; productName: string; variantLabel: string; quantity: number }>
}

type PrintItem = { variant: CatalogVariantRecord; quantity: number }
type VerifiedPrintItem = PrintItem & { barcode: string; productName: string }

const MAX_LABELS = MAX_BARCODE_PRINT_LABELS

const textOf = (value: unknown) => String(value ?? '').trim()
const visibleAttribute = (value: unknown) => {
  const raw = textOf(value)
  return raw && raw !== 'СТАНДАРТ' ? raw : ''
}
const stockNumber = (value: unknown) => Math.max(0, Number(value) || 0)
const displayLabel = (variant: CatalogVariantRecord) =>
  [variant.color || 'Без цвета', variant.gender, visibleAttribute(variant.material),
    visibleAttribute(variant.length), variant.sizeLabel ? 'Размер ' + variant.sizeLabel : 'Без размера']
    .filter(Boolean).join(' · ')
const normalized = (value: string) => value.toLocaleLowerCase('ru-RU').replace(/ё/g, 'е').trim()
export function BarcodePrintWorkspace({ catalog, stock, onReload, receipt, onDismiss, embeddedAfterArrival = false, receiptKind = 'arrival', dismissLabel = 'Не печатать' }: Props) {
  const [search, setSearch] = useState('')
  const [selectedProductId, setSelectedProductId] = useState<number | null>(null)
  const [onlyStocked, setOnlyStocked] = useState(true)
  const [variantQuery, setVariantQuery] = useState('')
  const [colorFilter, setColorFilter] = useState('')
  const [sizeFilter, setSizeFilter] = useState('')
  const [openedColors, setOpenedColors] = useState<Record<string, boolean>>({})
  const [quantityDrafts, setQuantityDrafts] = useState<Record<number, string>>({})
  const format = usePrintFormat()
  const [fillSource, setFillSource] = useState<Source | 'both'>('warehouse')
  const [counts, setCounts] = useState<Record<number, number>>(() => {
    const initial: Record<number, number> = {}
    for (const item of receipt?.items || []) {
      const id = Number(item.variantId)
      const quantity = Number(item.quantity)
      if (!Number.isSafeInteger(id) || id <= 0 ||
        !Number.isSafeInteger(quantity) || quantity <= 0) continue
      initial[id] = (initial[id] || 0) + quantity
    }
    return initial
  })
  const [beforeFill,setBeforeFill] = useState<Record<number,number> | null>(null)
  const [refreshing, setRefreshing] = useState(true)
  const [printing, setPrinting] = useState(false)
  const [error, setError] = useState('')
  const [loadError, setLoadError] = useState('')
  const [notice, setNotice] = useState('')

  const refresh = async () => {
    setRefreshing(true)
    setError('')
    setLoadError('')
    try {
      if (!await onReload()) throw new Error('Не удалось загрузить актуальные товары и остатки.')
      setNotice('')
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Не удалось обновить остатки.'
      setLoadError(message)
      setError(message)
    } finally {
      setRefreshing(false)
    }
  }

  useEffect(() => { void refresh() }, [])

  const ready = Boolean(!refreshing && !loadError && catalog?.ok && stock.warehouse?.ok && stock.boutique?.ok)
  const balances = useMemo(() => {
    const values = new Map<number, { warehouse: number; boutique: number }>()
    const repeated = new Set<number>()
    const seen = new Set<string>()
    for (const source of ['warehouse', 'boutique'] as const) {
      for (const row of stock[source]?.items || []) {
        const id = Number(row.variantId)
        if (!Number.isSafeInteger(id) || id <= 0) continue
        const value = values.get(id) || { warehouse: 0, boutique: 0 }
        const key = source + ':' + id
        if (seen.has(key)) repeated.add(id)
        seen.add(key)
        value[source] += stockNumber(row.quantity)
        values.set(id, value)
      }
    }
    return { values, repeated }
  }, [stock.warehouse, stock.boutique])

  const activeVariants = useMemo(() => {
    const activeProducts = new Set((catalog?.products || []).filter(product => product.isActive).map(product => product.id))
    return (catalog?.variants || []).filter(variant => variant.isActive && activeProducts.has(variant.productId))
  }, [catalog])

  const byProduct = useMemo(() => {
    const result = new Map<number, CatalogVariantRecord[]>()
    for (const variant of activeVariants) {
      const list = result.get(variant.productId) || []
      list.push(variant)
      result.set(variant.productId, list)
    }
    for (const list of result.values()) {
      list.sort((a, b) => displayLabel(a).localeCompare(displayLabel(b), 'ru', { numeric: true }))
    }
    return result
  }, [activeVariants])

  const productRows = useMemo(() => (catalog?.products || [])
    .filter(product => product.isActive && (byProduct.get(product.id)?.length || 0) > 0)
    .map(product => ({
      product, variants: byProduct.get(product.id) || [],
      stockTotal: (byProduct.get(product.id) || []).reduce((sum, variant) => {
        const entry = balances.values.get(variant.id)
        return sum + (entry?.warehouse || 0) + (entry?.boutique || 0)
      }, 0),
    }))
    .sort((a, b) => a.product.name.localeCompare(b.product.name, 'ru')),
  [catalog, byProduct, balances])

  const products = productRows.filter(row => {
    if (onlyStocked && row.stockTotal <= 0) return false
    const words = normalized(search).split(/\s+/).filter(Boolean)
    return words.every(word => normalized(row.product.name).includes(word))
  })

  const selected = products.find(row => row.product.id === selectedProductId) || products[0] || null
  const choices = selected?.variants || []
  const availableColors = [...new Set(choices.map(variant => variant.color || 'Без цвета'))]
    .sort((a, b) => a.localeCompare(b, 'ru'))
  const availableSizes = [...new Set(choices.map(variant => variant.sizeLabel || 'Без размера'))]
    .sort((a, b) => a.localeCompare(b, 'ru', { numeric: true }))
  const visibleVariants = choices.filter(variant => {
    if (colorFilter && colorFilter !== (variant.color || 'Без цвета')) return false
    if (sizeFilter && sizeFilter !== (variant.sizeLabel || 'Без размера')) return false
    const words = normalized(variantQuery).split(/\s+/).filter(Boolean)
    if (!words.every(word => normalized(displayLabel(variant)).includes(word))) return false
    if (!onlyStocked) return true
    const amount = balances.values.get(variant.id)
    return (amount?.warehouse || 0) + (amount?.boutique || 0) > 0 || (counts[variant.id] || 0) > 0
  })
  const colorGroups = [...new Set(visibleVariants.map(variant => variant.color || 'Без цвета'))].map(color => {
    const variants = visibleVariants.filter(variant => (variant.color || 'Без цвета') === color)
    const physical = variants.reduce((sum, variant) => {
      const value = balances.values.get(variant.id)
      return sum + (value?.warehouse || 0) + (value?.boutique || 0)
    }, 0)
    const marked = variants.filter(variant => (counts[variant.id] || 0) > 0).length
    return { color, variants, physical, marked, key: String(selected?.product.id || '') + ':' + color }
  })

  const selectedPrint: PrintItem[] = activeVariants
    .filter(variant => Number(counts[variant.id] || 0) > 0)
    .map(variant => ({ variant, quantity: counts[variant.id] }))
  const totalLabels = selectedPrint.reduce((sum, item) => sum + item.quantity, 0)
  const excess = selectedPrint.filter(item => {
    const balance = balances.values.get(item.variant.id)
    return item.quantity > (balance?.warehouse || 0) + (balance?.boutique || 0)
  })
  const missingReceiptVariants = (receipt?.items || []).filter(item =>
    !activeVariants.some(variant => variant.id === Number(item.variantId)))
  const invalidStock = selectedPrint.some(item => balances.repeated.has(item.variant.id))
  const [batchIndex,setBatchIndex]=useState(0)
  useEffect(()=>setBatchIndex(0),[counts])
  const batchNumber=Math.min(batchIndex,Math.max(0,Math.ceil(totalLabels/MAX_LABELS)-1))
  const canPrint = ready && !printing && totalLabels > 0 && missingReceiptVariants.length === 0

  const canTrial = ready && !printing && totalLabels > 0 && !missingReceiptVariants.length
  const hiddenCount = receipt ? 0 : selectedPrint.filter(item =>
    !visibleVariants.some(row => row.id === item.variant.id)).reduce((n,item) => n + item.quantity, 0)
  const print = async (trial = false) => {
    if (trial ? !canTrial : !canPrint) return
    const batch = trial ? [{ ...selectedPrint[0], quantity:1 }] : totalLabels <= MAX_LABELS ? selectedPrint : labelBatch(selectedPrint,batchNumber*MAX_LABELS)
    const target = window.open('', '_blank', format.mode === 'a4' ? 'width=1080,height=850' : 'width=680,height=650')
    if (!target) {
      setError('Браузер заблокировал печать. Разрешите всплывающие окна для Orders-app.')
      return
    }
    target.document.body.innerHTML = '<p style="font:14px Arial,sans-serif;padding:18px">Проверяю ' +
      batch.length + ' вариантов перед печатью…</p>'
    setPrinting(true)
    setError('')
    setNotice('')
    try {
      const verified: VerifiedPrintItem[] = new Array(batch.length)
      let nextIndex = 0
      const verifyOne = async () => {
        while (nextIndex < batch.length) {
          const itemIndex = nextIndex++
          const item = batch[itemIndex]
          const result = await fetch('/api/barcodes/sku/' + encodeURIComponent(String(item.variant.id)), {
            method: 'GET', credentials: 'same-origin', cache: 'no-store',
          })
          const record = await result.json() as {
            ok?: boolean; active?: boolean; physicalUnit?: boolean; barcode?: string
            variantId?: number; productName?: string; color?: string; gender?: string
            material?: string; length?: string; size?: string; message?: string
          }
          if (!result.ok || !record.ok || !record.active || record.physicalUnit !== false ||
            record.variantId !== item.variant.id ||
            !record.barcode || record.barcode !== skuBarcodeForVariantId(item.variant.id) ||
            textOf(record.color) !== textOf(item.variant.color) || textOf(record.gender) !== textOf(item.variant.gender) ||
            textOf(record.material) !== textOf(item.variant.material) || textOf(record.length) !== textOf(item.variant.length) ||
            textOf(record.size) !== textOf(item.variant.sizeLabel)) {
            throw new Error('Один из вариантов изменён или удалён. Обновите список перед печатью.')
          }
          verified[itemIndex] = { ...item, barcode: record.barcode, productName: record.productName || item.variant.productName }
        }
      }
      await Promise.all(Array.from({ length: Math.min(6, batch.length) }, () => verifyOne()))
      if (!target.closed) {
        renderPrintSheet(target, verified, format)
        setNotice('Макет открыт в новой вкладке. Нажмите «Печатать / Сохранить в PDF».')
      }
    } catch (cause) {
      if (!target.closed) target.close()
      setError(cause instanceof Error ? cause.message : 'Не удалось проверить коды перед печатью.')
    } finally {
      setPrinting(false)
    }
  }

  const updateCount = (id: number, raw: string) => {
    if (!/^\d*$/.test(raw)) return
    const text = raw.replace(/^0+(?=\d)/, '')
    const amount = text ? Number(text) : 0
    if (!Number.isSafeInteger(amount) || amount > 99999) return
    setBeforeFill(null)
    setQuantityDrafts(current => ({ ...current, [id]: text }))
    setCounts(current => ({ ...current, [id]: amount }))
    setError('')
    setNotice('')
  }
  const finishCount = (id: number) => {
    setQuantityDrafts(current => {
      if (!Object.prototype.hasOwnProperty.call(current, id)) return current
      const next = { ...current }
      delete next[id]
      return next
    })
  }
  const chooseProduct = (id: number) => {
    setSelectedProductId(id)
    setVariantQuery('')
    setColorFilter('')
    setSizeFilter('')
  }
  const fillQuantity = (id: number) => {
    const value = balances.values.get(id)
    if (!value) return 0
    return fillSource === 'both' ? value.warehouse + value.boutique : value[fillSource]
  }
  const fillTotal = visibleVariants.reduce((n,v) => n + fillQuantity(v.id),0)
  const useVisibleStock = () => {
    setBeforeFill(counts)
    setNotice('')
    setCounts(current => {
      const next = { ...current }
      for (const variant of visibleVariants) {
        next[variant.id] = fillQuantity(variant.id)
      }
      return next
    })
    setQuantityDrafts(current => {
      const next = { ...current }
      for (const variant of visibleVariants) delete next[variant.id]
      return next
    })
  }

  return <section className="barcode-workspace" aria-label="Штрихкоды товаров">
    <SectionJump sections={[['barcode-select','Выбор товара'],['barcode-setup','Печать · '+totalLabels]]}/>
    <div className="barcode-page-head" id="barcode-select">
      <div>{receipt ? <>
        {!embeddedAfterArrival ? <span className="barcode-arrival-success">{receiptKind === 'stocktake' ? 'Ревизия завершена' : receiptKind==='receiving'?'Товар принят':'Приход сохранён'}</span> : null}
        <h3>{embeddedAfterArrival ? 'Выберите количество этикеток' : 'Распечатать этикетки?'}</h3>
        <p>{receiptKind === 'stocktake' ? 'Новые позиции, учтённые при ревизии, уже выбраны. Можно изменить количество копий. Печать необязательна.' : 'Поступившие варианты уже выбраны. Можно изменить количество копий. Печать не обязательна.'}</p>
      </> : <><h3>Штрихкоды</h3><p>Выберите модель, цвет и размер. Укажите, сколько этикеток напечатать.</p></>}</div>
      <div className="barcode-arrival-head-actions">
        {receipt && onDismiss ? <button type="button" className="secondary compact"
          disabled={printing} onClick={onDismiss}>{dismissLabel}</button> : null}
        <button type="button" className="secondary compact" onClick={() => void refresh()} disabled={refreshing || printing}>
          {refreshing ? 'Обновляю…' : 'Обновить остатки'}
        </button>
      </div>
    </div>
    {!receipt ? <BarcodeScannerCheck/> : null}
    <p className="barcode-workflow-note">Все копии одного варианта имеют одинаковый код. Остатки служат ориентиром. Печать не меняет остатки.</p>
    {error ? <p className="barcode-workspace-error" role="alert">{error}</p> : null}
    {refreshing ? <p className="barcode-workspace-status" role="status">Загружаю актуальный каталог и остатки обеих точек…</p> : null}
    {!refreshing && !ready && !error ?
      <p className="barcode-workspace-error" role="alert">Не все данные загрузились. Нажмите «Обновить остатки». Печать недоступна.</p> : null}
    {ready && <>
      {receipt ? <div className="barcode-arrival-rows" role="list" aria-label={receiptKind === 'stocktake' ? 'Новые позиции после ревизии' : 'Поступившие варианты'}>
        {[...new Map(receipt.items.map(item => [item.variantId, item])).values()].map(item => {
          const variant = activeVariants.find(row => row.id === item.variantId)
          const balance = balances.values.get(item.variantId) || { warehouse: 0, boutique: 0 }
          const received = receipt.items.filter(row => row.variantId === item.variantId)
            .reduce((sum, row) => sum + row.quantity, 0)
          return <div className="barcode-arrival-row" role="listitem" key={item.variantId}>
            <div className="barcode-arrival-identity">
              <strong>{item.productName}</strong><span>{item.variantLabel}</span>
              {!variant ? <small className="barcode-print-warning">Вариант отсутствует в действующем каталоге</small> : null}
            </div>
            <div className="barcode-arrival-actual">
              {receiptKind === 'stocktake' ? <span>Найдено <strong>{received} шт.</strong></span> : <span>Поступило <strong>{received} шт.</strong></span>}
              <small>Сейчас {receipt.source === 'warehouse' ? 'на складе' : 'в бутике'}: {
                receipt.source === 'warehouse' ? balance.warehouse : balance.boutique
              } шт.</small>
            </div>
            <label className="barcode-arrival-quantity">
              <span>Этикеток</span>
              <input type="text" inputMode="numeric" pattern="[0-9]*" placeholder="0"
                autoComplete="off"
                value={quantityDrafts[item.variantId] ?? (counts[item.variantId] ? String(counts[item.variantId]) : '')}
                onFocus={event => event.currentTarget.select()}
                onChange={event => updateCount(item.variantId, event.target.value)}
                onBlur={() => finishCount(item.variantId)}
                disabled={printing || !variant}
                aria-label={'Количество этикеток: ' + item.productName + ' · ' + item.variantLabel}/>
            </label>
          </div>
        })}
        {missingReceiptVariants.length ? <p className="barcode-workspace-error" role="alert">
          Некоторые варианты не найдены в каталоге. Печать недоступна, но {receiptKind === 'stocktake' ? 'результат ревизии уже сохранён' : 'приход уже сохранён'}.
        </p> : null}
      </div> : <div className="barcode-workspace-layout">
        <div className="barcode-models">
          <label className="barcode-model-search"><span>Поиск товара</span>
            <input value={search} onChange={event => {
                setSearch(event.target.value)
                setSelectedProductId(null)
                setColorFilter('')
                setSizeFilter('')
                setVariantQuery('')
              }}
              type="search" placeholder="Название модели…" autoComplete="off"/>
          </label>
          <label className="barcode-only-stock">
            <input type="checkbox" checked={onlyStocked} onChange={event => setOnlyStocked(event.target.checked)}/>
            Только товары с остатком
          </label>
          <div className="barcode-models-count">{products.length} моделей найдено</div>
          <div className="barcode-model-list" role="list" aria-label="Модели товаров">
            {products.map(row => <button type="button" key={row.product.id} role="listitem"
              className={'barcode-model-button' + (selected?.product.id === row.product.id ? ' is-active' : '')}
              onClick={() => chooseProduct(row.product.id)}>
              <strong>{row.product.name}</strong>
              <span>Вариантов — {row.variants.length} · всего {row.stockTotal} шт.</span>
            </button>)}
            {!products.length ? <p className="barcode-workspace-empty">
              Ничего не найдено. Измените запрос или отключите фильтр остатков.
            </p> : null}
          </div>
        </div>
        <div className="barcode-variants">
          {selected ? <>
            <div className="barcode-variants-head barcode-compact-head">
              <div><span className="barcode-section-kicker">Модель</span>
                <h4>{selected.product.name}</h4>
                <p>Вариантов — {choices.length} · всего {selected.stockTotal} шт.</p>
              </div>
            </div>
            <div className="barcode-variant-filters">
              <label className="barcode-variant-filter">
                <span>Цвет</span>
                <select value={colorFilter} onChange={event => setColorFilter(event.target.value)}>
                  <option value="">Все цвета</option>
                  {availableColors.map(color => <option value={color} key={color}>{color}</option>)}
                </select>
              </label>
              <label className="barcode-variant-filter">
                <span>Размер</span>
                <select value={sizeFilter} onChange={event => setSizeFilter(event.target.value)}>
                  <option value="">Все размеры</option>
                  {availableSizes.map(size => <option value={size} key={size}>{size}</option>)}
                </select>
              </label>
              <label className="barcode-variant-filter barcode-variant-filter-search">
                <span>Уточнить исполнение</span>
                <input type="search" autoComplete="off" value={variantQuery}
                  placeholder="Пол, материал, длина…"
                  onChange={event => setVariantQuery(event.target.value)}/>
              </label>
            </div>
            <div className="barcode-variant-tools">
              <span>Показано {visibleVariants.length} из {choices.length} вариантов</span>
              <div className="barcode-fill">
                <select aria-label="Откуда взять остатки для этикеток" value={fillSource} disabled={printing}
                  onChange={event => setFillSource(event.target.value as Source | 'both')}>
                  <option value="warehouse">Склад</option><option value="boutique">Бутик</option>
                  <option value="both">Обе точки</option>
                </select>
                <button className="secondary compact" type="button" disabled={!fillTotal || printing}
                  onClick={useVisibleStock}>По остатку · {fillTotal} шт.</button>
              </div>
            </div>
            <div className="barcode-color-groups">
              {colorGroups.map((group, index) => {
                const expanded = openedColors[group.key] ??
                  (Boolean(colorFilter || sizeFilter || variantQuery.trim()) || index === 0)
                return <section key={group.key} className="barcode-color-group">
                  <button type="button" className="barcode-color-heading"
                    aria-expanded={expanded} onClick={() => {
                      setOpenedColors(current => ({ ...current, [group.key]: !expanded }))
                    }}>
                    <span className="barcode-color-chevron" aria-hidden="true">{expanded ? '⌄' : '›'}</span>
                    <strong>{group.color}</strong>
                    <small>{group.variants.length} вар. · в наличии {group.physical} шт.</small>
                    {group.marked > 0 ? <span className="barcode-color-selected">Вариантов · {group.marked}</span> : null}
                  </button>
                  {expanded ? <div className="barcode-color-items">
                    {group.variants.map(variant => {
                      const balance = balances.values.get(variant.id) || { warehouse: 0, boutique: 0 }
                      const physical = balance.warehouse + balance.boutique
                      const other = [variant.gender, visibleAttribute(variant.material),
                        visibleAttribute(variant.length)].filter(Boolean).join(' · ')
                      return <div className={'barcode-variant-row' + ((counts[variant.id] || 0) ? ' has-selection' : '')}
                        key={variant.id}>
                        <div className="barcode-variant-name">
                          <strong>{variant.sizeLabel ? 'Размер ' + variant.sizeLabel : 'Без размера'}</strong>
                          {other ? <small title={other}>{other}</small> : null}
                        </div>
                        <div className="barcode-variant-stocks">
                          <span><small>Склад</small> <strong>{balance.warehouse}</strong></span>
                          <span><small>Бутик</small> <strong>{balance.boutique}</strong></span>
                          <small>Всего {physical} шт.</small>
                        </div>
                        <label className="barcode-variant-input">
                          <span className="barcode-count-label">Этикеток</span>
                          <input type="text" inputMode="numeric" pattern="[0-9]*" placeholder="0"
                            autoComplete="off" value={quantityDrafts[variant.id] ??
                              (counts[variant.id] ? String(counts[variant.id]) : '')}
                            onFocus={event => event.currentTarget.select()}
                            onChange={event => updateCount(variant.id, event.target.value)}
                            onBlur={() => finishCount(variant.id)} disabled={printing}
                            aria-label={'Количество этикеток: ' + selected.product.name + ' · ' + displayLabel(variant)}/>
                        </label>
                      </div>
                    })}
                  </div> : null}
                </section>
              })}
              {!visibleVariants.length ? <p className="barcode-workspace-empty">
                Нет подходящих вариантов. Уберите фильтр цвета, размера или снимите ограничение по остатку.
              </p> : null}
            </div>
          </> : <div className="barcode-variant-welcome">
            <strong>Выберите модель</strong><p>Здесь появятся её варианты и остатки по двум точкам.</p>
          </div>}
        </div>
      </div>}
      <div id="barcode-setup" className="barcode-print-footer">
        <div className="barcode-print-summary">
          <strong>{totalLabels ? 'Этикеток — ' + totalLabels : 'Пока ничего не выбрано'}</strong>
          <span>Вариантов — {selectedPrint.length}{totalLabels && format.mode === 'a4'
            ? ' · Листов A4 — ' + Math.ceil(totalLabels / labelGrid(format).capacity) : ''}</span>
          {beforeFill && <button type="button" className="secondary compact" disabled={printing}
            onClick={()=>{setCounts(beforeFill);setQuantityDrafts({});setBeforeFill(null);setNotice('')}}>Отменить заполнение</button>}
          {totalLabels > 1 && format.width < 55 && <small className="barcode-print-notice">Узкая этикетка. Проверьте пробную копию сканером.</small>}
          {hiddenCount > 0 && <small className="barcode-print-notice">Вне текущего списка — {hiddenCount} шт.</small>}
          {selectedPrint.length ? <details className="barcode-selected-details">
            <summary>Что будет напечатано</summary>
            <ul>{selectedPrint.map(item => <li key={item.variant.id}>
              <span>{item.variant.productName} · {displayLabel(item.variant)}</span>
              <strong>{item.quantity} шт.</strong>
              <button type="button" className="secondary compact" disabled={printing}
                aria-label={'Убрать из печати ' + item.variant.productName + ' ' + displayLabel(item.variant)}
                onClick={() => updateCount(item.variant.id,'')}>Убрать</button>
            </li>)}</ul>
          </details> : null}
          {invalidStock ? <small className="barcode-print-notice">
            У некоторых вариантов повторяются строки остатков. Печать кода допустима, но количество стоит уточнить.
          </small> : null}
          {excess.length ? <small className="barcode-print-notice">
            Для {excess.length} вариантов копий больше, чем есть в обеих точках.
            Печать доступна. Остатки не изменятся.
          </small> : null}
          {totalLabels > MAX_LABELS && <div className="barcode-print-actions">
            <button type="button" className="secondary compact" disabled={printing||!batchNumber} onClick={()=>setBatchIndex(batchNumber-1)}>Назад</button>
            <strong>Этикетки {batchNumber*MAX_LABELS+1}–{Math.min(totalLabels,(batchNumber+1)*MAX_LABELS)} из {totalLabels}</strong>
            <button type="button" className="secondary compact" disabled={printing||(batchNumber+1)*MAX_LABELS>=totalLabels} onClick={()=>setBatchIndex(batchNumber+1)}>Далее</button>
          </div>}
        </div>
        <div className="barcode-print-actions">
          <PrintSettings disabled={printing}/>
          {totalLabels > 1 && <button type="button" className="secondary compact" disabled={!canTrial}
            title="Открыть одну этикетку первого варианта, сохранив весь тираж" onClick={() => void print(true)}>Проба · 1 шт.</button>}
          {totalLabels > 0 ? <button type="button" className="secondary compact"
            onClick={() => { setCounts({}); setQuantityDrafts({}); setBeforeFill(null); setNotice('Выбор очищен.') }} disabled={printing}>Очистить выбор</button> : null}
          <button type="button" className="primary barcode-print-main-action" disabled={!canPrint}
            onClick={() => void print()}>{printing ? 'Проверяю коды…' : 'Открыть печать'}</button>
        </div>
      </div>
      {notice ? <p className="barcode-workspace-status" role="status">{notice}</p> : null}
    </>}
  </section>
}
