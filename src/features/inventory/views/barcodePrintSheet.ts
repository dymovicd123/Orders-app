import { printableSku } from '../../../../shared/barcode-hid.ts'
import { encodeCode128B } from '../../../../shared/barcode-code128.ts'
import { formatSize, labelGrid, paginateBarcodeLabels, MAX_BARCODE_PRINT_LABELS, type LabelFormat } from './barcodePrintPages.ts'

const escapeHtml = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;')
  .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')

function drawBars(code: string): string {
  const encoded = encodeCode128B(code)
  const paths = encoded.bars.map(bar =>
    'M' + bar.x + ',3h' + bar.width + 'v58h-' + bar.width + 'z').join('')
  return '<svg viewBox="0 0 ' + encoded.width + ' 64" preserveAspectRatio="none" ' +
    'xmlns="http://www.w3.org/2000/svg" class="bars" aria-label="Штрихкод">' +
    '<rect width="' + encoded.width + '" height="64" fill="#fff"/>' +
    '<path d="' + paths + '" fill="black"/></svg>'
}

export type LabelItem = {
  barcode: string; productName: string; quantity: number
  variant: { color?: string; sizeLabel?: string; gender?: string; material?: string; length?: string }
}

function labelHtml(item: LabelItem) {
  const code = printableSku(item.barcode)
  const v = item.variant
  const identity = [v.sizeLabel, v.color, v.gender].filter(Boolean).join(' · ')
  const extra = [v.material, v.length].filter(x => x && x.trim() !== 'СТАНДАРТ').join(' · ')
  return '<article class="label"><strong class="product">' + (code!==item.barcode?'ТЕСТ · ':'') + escapeHtml(item.productName) +
    '</strong><div class="identity">' + escapeHtml(identity) + '</div>' +
    (extra ? '<div class="identity">' + escapeHtml(extra) + '</div>' : '') +
    drawBars(code) + '<div class="code">' + escapeHtml(code) +
    '</div></article>'
}

function labelCss({width,height}:LabelFormat) {
  const compact = height < 29 || width < 48
  const dimensions = 'width:' + width + 'mm;height:' + height + 'mm;'
  return (
    '.label{' + dimensions + 'background:white;color:black;overflow:hidden;' +
    'display:flex;flex-direction:column;align-items:stretch;line-height:1.1;' +
    (compact ? 'padding:1mm;gap:.25mm;font-size:6pt;' : 'padding:1.5mm 2mm;gap:.55mm;font-size:7.5pt;') +
    'outline:1px dashed #e5e7eb;outline-offset:-1px;break-inside:avoid}' +
    '.product,.identity{flex:none;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
    '.product{font-size:1.1em}.bars{display:block;min-height:0;flex:1 1 0;width:100%}' +
    '.code{flex:none;font-weight:bold;text-align:center;white-space:nowrap;font-size:1em}'
  )
}

// The preview shares the printed label's Code 128, dimensions, text and clipping.
// Only the screen scale differs. No print actions or scripts in the frame.
export function labelPreview(item:LabelItem,format:LabelFormat) {
  const {width,height}=format
  const pxPerMm=Math.min(214/width,134/height)
  const scale=pxPerMm*25.4/96
  const html='<!doctype html><html lang="ru"><meta charset="utf-8"><style>'+
    '*{box-sizing:border-box}body{margin:0;overflow:hidden;font-family:Arial,sans-serif}'+
    labelCss(format)+'.label{transform-origin:top left;transform:scale('+scale+')}'+
    '</style><body>'+labelHtml(item)+'</body></html>'
  return {width:Math.ceil(width*pxPerMm),height:Math.ceil(height*pxPerMm),html}
}

export function printHtml(items: LabelItem[], format: LabelFormat): string {
  const {columns, rows, capacity} = labelGrid(format)
  const {mode, width, height} = format
  const count = items.reduce((sum, item) => sum + item.quantity, 0)
  if (!count || count > MAX_BARCODE_PRINT_LABELS) throw new Error('Проверьте количество этикеток.')
  const labelMarkup = items.flatMap(item => Array<string>(item.quantity).fill(labelHtml(item)))
  const pages = paginateBarcodeLabels(labelMarkup, mode, format)
  const sheets = pages.map((page, index) =>
    '<section class="sheet" aria-label="Лист ' + (index + 1) + '">' + page.join('') + '</section>').join('')
  const isA4 = mode === 'a4'
  const pageCss = isA4 ? '@page{size:A4;margin:0}' : '@page{size:' + width + 'mm ' + height + 'mm;margin:0}'
  const dimensions = 'width:' + width + 'mm;height:' + height + 'mm;'
  const sheetCss = isA4
    ? '.sheet{width:210mm;height:297mm;padding:14mm 15mm;display:grid;' +
      'grid-template-columns:repeat(' + columns + ',' + width + 'mm);grid-template-rows:repeat(' + rows + ',' + height + 'mm);' +
      'gap:3mm;align-content:start;justify-content:start}'
    : '.sheet{' + dimensions + 'padding:0;display:block}'
  const hint = (isA4 ? 'Лист A4' : 'Рулон') + ' · ' + formatSize(format) + ' · Этикеток — ' + count + (isA4
    ? ' · Листов A4 — ' + pages.length + ' (до ' + capacity + ' шт. на листе). Выберите A4 без полей.'
    : '. Укажите этот размер в настройках принтера.') + ' Масштаб 100%.'
  return '<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>Этикетки · ' + count + ' шт.</title><style>' +
    pageCss + '*{box-sizing:border-box}' +
    'body{margin:0;background:#e9edf2;color:#101418;font-family:Arial,sans-serif}' +
    '.controls{position:sticky;top:0;background:white;padding:14px 18px;' +
    'display:flex;align-items:center;gap:12px;flex-wrap:wrap;border-bottom:1px solid #ddd;z-index:1}' +
    '.controls button{padding:10px 18px;border:0;border-radius:7px;background:#183c60;color:white;cursor:pointer}' +
    '.controls p{margin:0;font-size:13px;line-height:1.4}' +
    '.pages{display:flex;flex-direction:column;align-items:flex-start;gap:14px;padding:18px}' +
    '.sheet{background:white;box-shadow:0 2px 8px rgba(10,20,30,.12)}' + sheetCss +
    labelCss(format) +
    '@media screen{body.large .sheet{display:contents}body.large .pages{align-items:center}' +
    'body.large .label{width:min(100%,750px);height:auto;gap:6px;padding:18px}' +
    'body.large .bars{flex:none;height:clamp(72px,18vw,150px)}body.large .product{font-size:18px;max-height:none}' +
    'body.large .identity,body.large .code{font-size:16px}.controls button+button{background:#edf2f7;color:#183c60}}' +
    '@media print{body{background:white}.controls{display:none}' +
    '.pages{display:block;padding:0}.sheet{box-shadow:none;break-after:page;page-break-after:always}' +
    '.sheet:last-child{break-after:auto;page-break-after:auto}' +
    '.label{outline:none}}' +
    '</style></head><body><div class="controls">' +
    '<button type="button" onclick="window.print()">Печатать / Сохранить в PDF</button>' +
    '<button type="button" onclick="this.textContent=document.body.classList.toggle(&quot;large&quot;)?&quot;Вернуть вид печати&quot;:&quot;Увеличить для сканирования&quot;">Увеличить для сканирования</button>' +
    '<p>' + hint + '</p></div><main class="pages">' + sheets + '</main></body></html>'
}

export function renderPrintSheet(target: Window, items: LabelItem[], format: LabelFormat) {
  const html = printHtml(items, format)
  target.document.open()
  target.document.write(html)
  target.document.close()
  target.focus()
}
