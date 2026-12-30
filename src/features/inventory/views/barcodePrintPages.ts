export type BarcodePrintMode = 'a4' | 'thermal'
export type LabelFormat = { mode: BarcodePrintMode; width: number; height: number }
export const DEFAULT_FORMAT: LabelFormat = { mode:'thermal', width:58, height:35 }
export const MAX_BARCODE_PRINT_LABELS = 1000

export function validFormat(value: unknown): value is LabelFormat {
  if (!value || typeof value !== 'object') return false
  const { width, height, mode } = value as LabelFormat
  return (mode === 'a4' || mode === 'thermal') &&
    Number.isFinite(width) && Number.isInteger(width * 10) && width >= 30 && width <= 150 &&
    Number.isFinite(height) && Number.isInteger(height * 10) && height >= 20 && height <= 200
}

export function labelGrid(format: LabelFormat) {
  if (!validFormat(format)) throw new Error('Проверьте размер этикетки.')
  const { mode, width, height } = format
  // A4: 15 mm side margins, 14 mm top/bottom and 3 mm between labels.
  const columns = mode === 'a4' ? Math.floor(1830 / (width * 10 + 30)) : 1
  const rows = mode === 'a4' ? Math.floor(2720 / (height * 10 + 30)) : 1
  return {columns, rows, capacity:columns * rows}
}
export const A4_LABELS_PER_PAGE = labelGrid({...DEFAULT_FORMAT,mode:'a4'}).capacity

export function formatSize({width,height}: LabelFormat) {
  return (width + ' × ' + height).replaceAll('.', ',') + ' мм'
}

export function paginateBarcodeLabels<T>(labels: T[], mode: BarcodePrintMode, format = DEFAULT_FORMAT): T[][] {
  const {capacity} = labelGrid({...format, mode})
  const pages: T[][] = []
  for (let offset = 0; offset < labels.length; offset += capacity) {
    pages.push(labels.slice(offset, offset + capacity))
  }
  return pages
}

export function labelBatch<T extends {quantity:number}>(items:T[],offset:number){
  const rows:T[]=[]
  let remaining=MAX_BARCODE_PRINT_LABELS
  for(const item of items){
    if(offset>=item.quantity){offset-=item.quantity;continue}
    const quantity=Math.min(remaining,item.quantity-offset)
    rows.push({...item,quantity})
    remaining-=quantity
    offset=0
    if(!remaining)break
  }
  return rows
}
