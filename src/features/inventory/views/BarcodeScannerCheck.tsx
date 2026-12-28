import { useRef, useState } from 'react'
import { encodeCode128B } from '../../../../shared/barcode-code128.ts'
import { isScannerTestCode, SCANNER_TEST_CODE } from '../../../../shared/barcode-hid.ts'

const testBars = encodeCode128B(SCANNER_TEST_CODE)
const barsPath = testBars.bars.map(bar =>
  'M' + bar.x + ',0h' + bar.width + 'v56h-' + bar.width + 'z').join('')

/** Local hardware check. The test payload is NOT a warehouse barcode. */
export function BarcodeScannerCheck() {
  const inputRef = useRef<HTMLInputElement>(null)
  const [value, setValue] = useState('')
  const [result, setResult] = useState<'ok' | 'wrong' | null>(null)
  const [printError, setPrintError] = useState(false)

  function check(raw: string) {
    if (!raw.trim()) return
    setResult(isScannerTestCode(raw) ? 'ok' : 'wrong')
    inputRef.current?.select()
  }

  function printTest() {
    const page = window.open('', '_blank')
    if (!page) { setPrintError(true); return }
    setPrintError(false)
    page.document.open()
    page.document.write('<!doctype html><html lang="ru"><meta charset="UTF-8"><title>Проверка сканера</title>' +
      '<style>body{font:16px sans-serif;color:#111;padding:24px}' +
      'svg{display:block;width:80mm;height:18mm;background:white}button{margin-top:10px}@media print{button{display:none}}</style>' +
      '<h2>Проверка сканера</h2><p>Тестовая метка — не для товара</p>' +
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+testBars.width+' 56" preserveAspectRatio="none">' +
      '<rect width="'+testBars.width+'" height="56" fill="white"/><path d="'+barsPath+'" fill="black"/></svg>' +
      '<p>'+ SCANNER_TEST_CODE +'</p><button onclick="window.print()">Печать</button></html>')
    page.document.close()
  }

  return <details className="barcode-scanner-check">
    <summary>Проверить USB-сканер</summary>
    <div className="barcode-scanner-check-body">
      <div className="barcode-scanner-check-label">
        <svg viewBox={'0 0 '+testBars.width+' 56'} preserveAspectRatio="none" role="img" aria-label="Тестовый штрихкод Code 128">
          <rect width={testBars.width} height="56" fill="white"/>
          <path d={barsPath} fill="black"/>
        </svg>
        <small>{SCANNER_TEST_CODE}</small>
      </div>
      <p>Нажмите на поле и отсканируйте тестовую метку. Если сканер не считывает с экрана, распечатайте её.</p>
      <form onSubmit={event => { event.preventDefault(); check(inputRef.current?.value ?? value) }}>
        <input ref={inputRef} value={value} onChange={event => { setValue(event.target.value);setResult(null) }}
          onKeyDown={event => {
            if (event.key === 'Tab' && event.currentTarget.value.trim() && !event.nativeEvent.isComposing) {
              event.preventDefault();check(event.currentTarget.value)
            }
          }}
          aria-label="Ввод тестового штрихкода" autoComplete="off" spellCheck={false} placeholder="Сканируйте сюда"/>
        <button type="submit" className="secondary compact" disabled={!value.trim()}>Проверить</button>
        <button type="button" className="secondary compact" onClick={printTest}>Распечатать тест</button>
      </form>
      {result === 'ok' ? <p className="barcode-scanner-check-ok" role="status">Код принят. Ввод совместим с системой. Остатки не изменились.</p> : null}
      {result === 'wrong' ? <p className="barcode-workspace-error" role="alert">Получен другой код. Проверьте режим USB-клавиатуры и считайте тестовую метку ещё раз.</p> : null}
      {printError ? <p className="barcode-workspace-error" role="alert">Разрешите открытие окна печати в браузере.</p> : null}
    </div>
  </details>
}
