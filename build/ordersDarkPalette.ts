import type { Plugin } from 'postcss'

type Kind = 'surface' | 'text' | 'line' | 'accent' | 'shadow'
const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(high, n))
function rgbToHsl(r: number, g: number, b: number) {
  const hi = Math.max(r, g, b), lo = Math.min(r, g, b), d = hi - lo, l = (hi + lo) / 2
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1))
  let h = d === 0 ? 0 : hi === r ? ((g - b) / d) % 6 : hi === g ? (b - r) / d + 2 : (r - g) / d + 4
  h = (h * 60 + 360) % 360
  return { h, s, l }
}
function darkTone(value: string, kind: Kind): string | null {
  let r: number, g: number, b: number, alpha = 1
  const v = value.toLowerCase()
  if (v === 'white') { r = g = b = 1 }
  else if (v === 'black') { r = g = b = 0 }
  else if (v.startsWith('#')) {
    let hex = v.slice(1)
    if (hex.length === 3 || hex.length === 4) hex = [...hex].map(x => x + x).join('')
    if (hex.length !== 6 && hex.length !== 8) return null
    r = parseInt(hex.slice(0, 2), 16) / 255; g = parseInt(hex.slice(2, 4), 16) / 255; b = parseInt(hex.slice(4, 6), 16) / 255
    if (hex.length === 8) alpha = parseInt(hex.slice(6), 16) / 255
  } else {
    const match = /^rgba?\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)(?:\s*,\s*(\d*\.?\d+))?\s*\)$/.exec(v)
    if (!match) return null
    r = Number(match[1]) / 255; g = Number(match[2]) / 255; b = Number(match[3]) / 255
    alpha = match[4] === undefined ? 1 : Number(match[4])
  }
  if (alpha === 0 || kind === 'shadow') return null
  let { h, s, l } = rgbToHsl(r, g, b)
  const cool = h >= 190 && h <= 255
  const neutral = s < .18 || (cool && s < .5)
  if (kind === 'text') {
    if (l >= .79) return null
    if (neutral || (cool && l < .36)) {
      h = 220; s = .07
      l = clamp(.91 - l * .25, .74, .9)
    } else {
      l = clamp(.88 - l * .17, .75, .88)
      s = Math.min(s, .65)
    }
  } else if (kind === 'line') {
    if (neutral || cool || l > .85) {
      h = 220; s = .065
      l = l > .65 ? .23 + (1 - l) * .18 : .29
      if (alpha < .65) alpha = Math.max(alpha, .28)
    } else {
      l = clamp(.27 + (1 - l) * .15, .27, .40)
      s = Math.min(s, .35)
    }
  } else if (kind === 'accent') {
    if (l > .75) l = .67
    else if (l < .42) l = .57
    else return null
  } else {
    if (alpha <= .20 && l > .83) return null
    if (l >= .78) {
      if (neutral || (cool && l >= .94)) {
        h = 220; s = .055
        l = clamp(.14 - (1 - l) * .35, .105, .14)
      } else {
        l = .13 + (1 - l) * .26
        s = Math.min(s, .28)
      }
    } else if (l >= .55) {
      if (neutral) { h = 220; s = .055; l = .19 }
      else { l = .29; s = Math.min(s, .58) }
    } else if (l >= .42 && s < .3) {
      h = 220; s = .055; l = .22
    } else return null
  }
  return 'hsl(' + Math.round(h) + ' ' + Math.round(s * 100) + '% ' + Math.round(l * 100) + '% / ' + Number(alpha.toFixed(3)) + ')'
}
function kindFor(prop: string): Kind | null {
  const p = prop.toLowerCase()
  if (p.startsWith('--')) {
    if (/shadow/.test(p)) return 'shadow'
    if (/(?:border|line|divider|stroke|outline)/.test(p)) return 'line'
    if (/(?:text|muted|ink|foreground|fg|heading)/.test(p)) return 'text'
    if (/(?:accent|blue|green|red|danger|success|warning|primary)/.test(p) && !/(?:bg|surface|soft|light)/.test(p)) return 'accent'
    if (/(?:surface|bg|background|card|panel|soft|light|paper|canvas)/.test(p)) return 'surface'
    return null
  }
  if (p === 'color' || p === 'text-decoration-color' || p === 'caret-color' || p === '-webkit-text-fill-color') return 'text'
  if (p.startsWith('background')) return 'surface'
  if (p.startsWith('border') || p.startsWith('outline') || p === 'scrollbar-color') return 'line'
  if (p === 'accent-color') return 'accent'
  if (p === 'fill' || p === 'stroke') return 'accent'
  return null
}
const colorPattern = /url\([^)]*\)|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|#[\da-f]{8}\b|#[\da-f]{6}\b|#[\da-f]{4}\b|#[\da-f]{3}\b|rgba?\([^)]*\)|(?<![\w-])(?:white|black)(?![\w-])/gi

export function ordersDarkPalette(): Plugin {
  return {
    postcssPlugin: 'orders-dark-palette',
    Once(root) {
      const file = root.source?.input.file?.replaceAll('\\', '/') || ''
      if (file && !file.includes('/src/')) return
      const palette = new Map<string, string>()
      root.walkDecls(decl => {
        // Design B defines explicit values for both themes. Re-toning the dark
        // foreground would put pale text on the light primary button.
        if (decl.prop.startsWith('--b-')) return
        const kind = kindFor(decl.prop)
        if (!kind) return
        let parent: typeof decl.parent | import('postcss').Document = decl.parent
        while (parent) {
          if (parent.type === 'atrule' && parent.name === 'media' && /\bprint\b/.test(parent.params)) return
          if (parent.type === 'rule' && /sku-barcode-label-preview|sku-barcode-graphic|barcode-print-paper|theme-paper-preview/.test(parent.selector)) return
          parent = parent.type === 'document' ? undefined : parent.parent
        }
        decl.value = decl.value.replace(colorPattern, value => {
          if (/^url\(|^["']/.test(value) || /[\w-](?:white|black)$/i.test(value)) return value
          const dark = darkTone(value, kind)
          if (!dark) return value
          const key = '--orders-tone-' + kind + '-' + value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
          palette.set(key, dark)
          return 'var(' + key + ', ' + value + ')'
        })
      })
      if (palette.size) root.append({name:'media', params:'screen', nodes:[{selector:':root[data-orders-theme="dark"]',nodes:[...palette].map(([prop,value])=>({prop,value}))}]})
    },
  }
}
