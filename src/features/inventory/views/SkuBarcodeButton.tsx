import { printableSku } from '../../../../shared/barcode-hid.ts'
import { useEffect, useState } from 'react'
import { encodeCode128B } from '../../../../shared/barcode-code128.ts'
import { PrintSettings, usePrintFormat } from './PrintSettings'
import { renderPrintSheet } from './barcodePrintSheet'
import './skuBarcodeLabel.css'

type SkuBarcodeRecord = {
  ok: boolean
  barcode?: string
  productName?: string
  gender?: string
  color?: string
  material?: string
  length?: string
  size?: string
  active?: boolean
  physicalUnit?: boolean
  message?: string
}

function Code128Svg({ code }: { code: string }) {
  const barcode = encodeCode128B(code)
  return <svg className="sku-barcode-graphic" viewBox={'0 0 ' + barcode.width + ' 64'}
    preserveAspectRatio="none" role="img" aria-label={'Code 128: ' + code}>
    <rect x={0} y={0} width={barcode.width} height={64} fill="white"/>
    {barcode.bars.map((bar, index) => (
      <rect key={index} x={bar.x} y={3} width={bar.width} height={58} fill="#111"/>
    ))}
  </svg>
}

export function SkuBarcodeButton({ variantId, compact = false }: { variantId: number; compact?: boolean }) {
  const format = usePrintFormat()
  const [record, setRecord] = useState<SkuBarcodeRecord | null>(null)
  const [loading, setLoading] = useState(false)
  const [printing, setPrinting] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!record) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !document.querySelector('dialog[open]')) setRecord(null)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [record])

  const open = async () => {
    if (loading) return
    setLoading(true)
    setError('')
    try {
      const response = await fetch('/api/barcodes/sku/' + encodeURIComponent(String(variantId)), {
        credentials: 'same-origin', cache: 'no-store',
      })
      const result = await response.json() as SkuBarcodeRecord
      if (!response.ok || !result.ok) throw new Error(result.message || 'Не удалось загрузить штрихкод.')
      if (!result.active || !result.barcode || result.physicalUnit !== false) {
        throw new Error('Эту позицию нельзя маркировать: она неактивна или изменена.')
      }
      setRecord(result)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Ошибка загрузки штрихкода.')
    } finally {
      setLoading(false)
    }
  }

  const printVerified = async (label: SkuBarcodeRecord) => {
    if (printing || !label.active || !label.barcode) return
    const printWindow = window.open('', '_blank', 'width=620,height=460')
    if (!printWindow) {
      setError('Браузер заблокировал окно печати. Разрешите всплывающие окна для Orders-app.')
      return
    }
    setPrinting(true)
    setError('')
    try {
      const response = await fetch('/api/barcodes/sku/' + encodeURIComponent(String(variantId)), {
        method: 'GET', credentials: 'same-origin', cache: 'no-store',
      })
      const fresh = await response.json() as SkuBarcodeRecord
      if (!response.ok || !fresh.ok || !fresh.active || fresh.physicalUnit !== false ||
          !fresh.barcode || fresh.barcode !== label.barcode) {
        throw new Error('Позиция изменилась или больше неактивна. Печать отменена: обновите каталог.')
      }
      if (printWindow.closed) return
      renderPrintSheet(printWindow, [{barcode:fresh.barcode, productName:fresh.productName || '',
        quantity:1,variant:{...fresh, sizeLabel:fresh.size}}], format)
    } catch (cause) {
      if (!printWindow.closed) printWindow.close()
      setError(cause instanceof Error ? cause.message : 'Не удалось проверить SKU перед печатью.')
    } finally {
      setPrinting(false)
    }
  }

  return <div className="sku-barcode-action">
    <button type="button" className="secondary compact sku-barcode-trigger" title="Печать этикетки товара"
      disabled={loading} onClick={() => void open()}>
      {loading ? 'Проверяю…' : compact ? 'Этикетка' : 'Напечатать этикетку'}
    </button>
    {error ? <span role="alert" className="sku-barcode-error">{error}</span> : null}
    {record?.barcode ? (
      <div className="sku-barcode-backdrop" role="presentation" onMouseDown={event => {
        if (event.target === event.currentTarget) setRecord(null)
      }}>
        <section className="sku-barcode-dialog" role="dialog" aria-modal="true" aria-label="Напечатать этикетку">
          <div className="sku-barcode-dialog-head">
            <h3>Штрихкод товара</h3>
            <button type="button" className="secondary compact" onClick={() => setRecord(null)}>Закрыть</button>
          </div>
          <div className="sku-barcode-label-preview">
            <strong>{record.productName}</strong>
            <small>{[record.color, record.size, record.gender].filter(Boolean).join(' · ')}</small>
            <Code128Svg code={printableSku(record.barcode)}/>
            <strong className="sku-barcode-code">{printableSku(record.barcode)}</strong>
          </div>
          <p className="sku-barcode-explanation">У всех вещей этого цвета, размера и исполнения один штрихкод.</p>
          {error ? <p role="alert" className="sku-barcode-error">{error}</p> : null}
          <PrintSettings disabled={printing}/>
          <div className="sku-barcode-dialog-actions">
            <button type="button" className="primary" disabled={printing} onClick={() => void printVerified(record)}>
              {printing ? 'Проверяю актуальность…' : 'Открыть печать'}
            </button>
          </div>
        </section>
      </div>
    ) : null}
  </div>
}
