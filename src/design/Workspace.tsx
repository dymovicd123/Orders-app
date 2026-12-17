import { createContext, useContext, useLayoutEffect, useMemo, useState } from 'react'
import { MobileNavIcon, MobileWorkspaceNav, type MobileNavItem } from '../components/MobileWorkspaceNav'
import { ThemeToggle } from '../features/theme/ThemeToggle'

const sections = { shell: 'Навигация', orders: 'Заказы', inventory: 'Склад', finance: 'Финансы' }
type Section = keyof typeof sections
const original = { shell: false, orders: false, inventory: false, finance: false }
const pilot = { shell: true, orders: true, inventory: true, finance: true }
type Flags = typeof original
const keys = Object.keys(sections) as Section[]
export const Design = createContext<Flags>(original)
export const useDesign = () => useContext(Design)

function preferences(key: string) {
  try {
    const saved = JSON.parse(localStorage.getItem(key) || '{}')
    return Object.fromEntries(keys.map(k => [k, saved?.[k] === true])) as Flags
  } catch {
    return original
  }
}

// A device-local presentation preference. Nothing about routes, roles or records is persisted here.
export function useWorkspaceDesign(actor?: number) {
  const enabled = !!actor && typeof location !== 'undefined' &&
    ['orders-app-branch2.orders-clothes.workers.dev','localhost','127.0.0.1'].includes(location.hostname)
  const key = 'orders.design.B.1.' + actor
  const [session, setSession] = useState<{key: string, flags: Flags}>()
  const flags = useMemo(() => !enabled ? original : session?.key === key ? session.flags : preferences(key), [enabled,key,session])
  function change(next: Flags) {
    if (!enabled) return
    setSession({key, flags: next})
    try { localStorage.setItem(key, JSON.stringify(next)) } catch { /* tab only */ }
  }
  return { enabled, flags, change }
}

export function DesignSwitch({settings, available}: {
  settings: ReturnType<typeof useWorkspaceDesign>
  available: (id: Section) => boolean
}) {
  if (!settings.enabled) return null
  const {flags, change} = settings
  return <details className="b-options">
    <summary>Вид интерфейса</summary>
    <div className="b-options-grid">
      {keys.filter(available).map(id => <button key={id} type="button"
        aria-label={sections[id] + ' · дизайн B'} aria-pressed={flags[id]}
        onClick={() => change({...flags, [id]: !flags[id]})}>
        {sections[id]} <b>{flags[id] ? 'B' : 'r16'}</b>
      </button>)}
    </div>
    <div className="b-options-grid">
      <button type="button" onClick={() => change(original)}>Старый интерфейс</button>
      <button type="button" onClick={() => change(pilot)}>Всё B</button>
    </div>
  </details>
}

type NavProps = Parameters<typeof MobileWorkspaceNav>[0] & {
  crm: boolean
  profile: string
  onProfile: () => void
}
export function WorkspaceBar({crm, profile, onProfile, ...nav}: NavProps) {
  const {shell} = useDesign()
  const {items, active, open, onNavigate, onMenu} = nav
  useLayoutEffect(() => {
    if (!shell || !open) return
    const previous = document.activeElement
    const drawer = document.querySelector<HTMLElement>('.b-drawer')
    if (!drawer) return
    const focusable = () => [...drawer.querySelectorAll<HTMLElement>('a,button,summary,input')].filter(x => x.getClientRects().length && !x.matches(':disabled'))
    focusable()[0]?.focus({preventScroll:true})
    const trap = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return
      const all = focusable()
      const atEdge = document.activeElement === (e.shiftKey ? all[0] : all.at(-1))
      if (atEdge) {
        e.preventDefault()
        ;(e.shiftKey ? all.at(-1) : all[0])?.focus()
      }
    }
    drawer.addEventListener('keydown',trap)
    return () => {
      drawer.removeEventListener('keydown',trap)
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({preventScroll:true})
    }
  }, [shell,open])
  if (!shell) return <MobileWorkspaceNav {...nav}/>
  const link = (item: MobileNavItem, extra = false) =>
    <a key={item.id} className={extra?'b-extra':''} href={item.href} onClick={() => onNavigate(item.id)}
      aria-current={active===item.id?'page':undefined}>
      <MobileNavIcon name={item.id}/><span>{item.label}</span>
    </a>
  return <div className="b-bar">
    <div className="b-brand"><svg aria-hidden="true" width="25" height="25" viewBox="0 0 24 24"><path fill="currentColor" fillRule="evenodd" d="M1 2h22v20H1zM6 7v10h12V7zM9 10h6v4H9z"/></svg>Orders</div>
    <nav aria-label="Быстрые разделы">
      {items.map(item=>link(item))}
      {crm && !items.some(item=>item.id==='crm') && link({id:'crm', label:'CRM', href:'#crm'},true)}
      <button type="button" aria-label="Все разделы" aria-expanded={open} aria-controls="primary-workspace-navigation" onClick={onMenu}
        aria-current={!items.some(x=>x.id===active)?'page':undefined}>
        <MobileNavIcon name="menu"/><span>Ещё</span>
      </button>
    </nav>
    <div className="b-account"><ThemeToggle/><button type="button" aria-label="Мой профиль" onClick={onProfile}><UserIcon/><span>{profile}</span></button></div>
  </div>
}

export function UserIcon() {
  return <svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="12" cy="7" r="4"/><path d="M4 21a8 8 0 1 1 16 0"/></svg>
}
