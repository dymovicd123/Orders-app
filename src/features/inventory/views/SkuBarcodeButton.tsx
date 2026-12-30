import { useState } from 'react'
import type { LabelFormat } from './barcodePrintPages'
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

export function SkuBarcodeButton({ variantId, compact = false }: { variantId: number; compact?: boolean }) {
  const initial = usePrintFormat()
  const [record, setRecord] = useState<SkuBarcodeRecord | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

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

  const printVerified = async (label: SkuBarcodeRecord,format:LabelFormat) => {
    if (!label.active || !label.barcode) throw Error('Проверьте этикетку.')
    const printWindow = window.open('', '_blank', 'width=620,height=460')
    if (!printWindow) throw Error('Разрешите открытие новой вкладки для печати в браузере.')
    try {
      const response = await fetch('/api/barcodes/sku/' + encodeURIComponent(String(variantId)), {
        method: 'GET', credentials: 'same-origin', cache: 'no-store',
      })
      const fresh = await response.json() as SkuBarcodeRecord
      if (!response.ok || !fresh.ok || !fresh.active || fresh.physicalUnit !== false ||
          !fresh.barcode || fresh.barcode !== label.barcode ||
          fresh.productName!==label.productName || fresh.size!==label.size || fresh.color!==label.color ||
          fresh.material!==label.material || fresh.gender!==label.gender || fresh.length!==label.length) {
        throw new Error('Позиция изменилась или больше неактивна. Печать отменена: обновите каталог.')
      }
      if (printWindow.closed) throw Error('Вкладка печати закрыта. Откройте её ещё раз.')
      renderPrintSheet(printWindow, [{barcode:fresh.barcode, productName:fresh.productName || '',
        quantity:1,variant:{...fresh, sizeLabel:fresh.size}}], format)
    } catch (cause) {
      if (!printWindow.closed) printWindow.close()
      throw cause
    }
  }

  return <div className="sku-barcode-action">
    <button type="button" className="secondary compact sku-barcode-trigger" title="Печать этикетки товара"
      disabled={loading} onClick={() => void open()}>
      {loading ? 'Проверяю…' : compact ? 'Этикетка' : 'Напечатать этикетку'}
    </button>
    {error ? <span role="alert" className="sku-barcode-error">{error}</span> : null}
    {record?.barcode&&<PrintSettings initial={initial} count={1} variants={1} offset={0} total={1}
      sample={{barcode:record.barcode,productName:record.productName||'',quantity:1,variant:{...record,sizeLabel:record.size}}}
      onPrint={format=>printVerified(record,format)} onDismiss={()=>setRecord(null)}/>}
  </div>
}
