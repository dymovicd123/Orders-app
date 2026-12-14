import { useEffect, useState, useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'

const narrow = typeof window !== 'undefined' ? window.matchMedia('(max-width:820px)') : null
const subscribe = (onChange: () => void) => {
  narrow?.addEventListener('change', onChange)
  return () => narrow?.removeEventListener('change', onChange)
}
export function usePhone() {
  return useSyncExternalStore(subscribe, () => !!narrow?.matches, () => false)
}

// Keep the original form mounted while its controls are folded.
export function MobileFold({ title, children, initial = false }: {
  title: ReactNode, children: ReactNode, initial?: boolean
}) {
  const phone = usePhone()
  const [open, setOpen] = useState(initial)
  return <>
    {phone && <button type="button" className="mobile-fold" aria-expanded={open} onClick={() => setOpen(!open)}>
      <span>{title}</span><span aria-hidden="true">{open ? '−' : '+'}</span>
    </button>}
    <div className="mobile-fold-body" hidden={phone && !open}>{children}</div>
  </>
}

export function SectionJump({ sections }: {sections: [string,string][]}) {
  const phone = usePhone()
  if (!phone) return null
  return <nav className="mobile-jump" aria-label="Перейти к разделу">
    {sections.map(([id,label]) => <button key={id} type="button" onClick={() =>
      document.getElementById(id)?.scrollIntoView({block:'start',behavior:'instant'})
    }>{label}</button>)}
  </nav>
}

export function MobileViewport() {
  const phone = usePhone()
  useEffect(() => {
    if (!phone) return
    const view = window.visualViewport
    const html = document.documentElement
    let frame = 0
    const update = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const field = document.activeElement
        const typing = field instanceof HTMLElement && field.matches('input:not([type=checkbox],[type=radio]),textarea,[contenteditable=true]')
        html.classList.toggle('phone-typing', typing && (!!view && window.innerHeight-view.height>90 || window.innerHeight<530))
        const height = view?.height ?? window.innerHeight
        html.style.setProperty('--phone-height', height + 'px')
        html.style.setProperty('--phone-top', (view?.offsetTop || 0) + 'px')
        if (typing && !field.closest('.crm-composer')) {
          const box = field.getBoundingClientRect()
          const top = view?.offsetTop || 0
          if (box.bottom > height + top - 16 || box.top < top + 12)
            field.scrollIntoView({block:'center',behavior:'instant'})
        }
      })
    }
    update()
    view?.addEventListener('resize', update)
    document.addEventListener('focusin',update)
    document.addEventListener('focusout',update)
    return () => {
      cancelAnimationFrame(frame)
      html.classList.remove('phone-typing')
      html.style.removeProperty('--phone-height')
      html.style.removeProperty('--phone-top')
      view?.removeEventListener('resize',update)
      document.removeEventListener('focusin',update)
      document.removeEventListener('focusout',update)
    }
  },[phone])
  return null
}
