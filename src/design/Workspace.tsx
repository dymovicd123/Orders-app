import { createContext, useContext, useLayoutEffect, useMemo, useState } from 'react'
import { MobileNavIcon, MobileWorkspaceNav, type MobileNavItem } from '../components/MobileWorkspaceNav'
import { ThemeToggle } from '../features/theme/ThemeToggle'

// Both appearances use the same screens, including the original table and forms.
const original = { shell: false, orders: false, inventory: false, finance: false }
export const Design = createContext(original)
export const useDesign = () => useContext(Design)

function readAppearance(key: string) {
  try { return localStorage.getItem(key) === 'fresh' }
  catch { return false }
}

export function useWorkspaceDesign(actor?: number) {
  const enabled = !!actor && typeof location !== 'undefined' &&
    ['orders-app-branch2.orders-clothes.workers.dev','localhost','127.0.0.1'].includes(location.hostname)
  // The retired per-section experiment must never opt a user into this view.
  const key = 'orders.appearance.1.' + actor
  const [session, setSession] = useState<{key: string, fresh: boolean}>()
  const fresh = useMemo(() => enabled && (session?.key === key ? session.fresh : readAppearance(key)), [enabled,key,session])

  useLayoutEffect(() => {
    if (!fresh) return
    // Include dialogs mounted outside the workspace. Restore on sign-out.
    const root = document.documentElement
    root.dataset.workspaceView = 'fresh'
    return () => { delete root.dataset.workspaceView }
  }, [fresh])

  function change(next: boolean) {
    if (!enabled) return
    setSession({key, fresh: next})
    try { localStorage.setItem(key, next ? 'fresh' : 'classic') } catch { /* tab only */ }
  }
  return { enabled, fresh, flags: original, change }
}

export function DesignSwitch({settings}: {settings: ReturnType<typeof useWorkspaceDesign>}) {
  if (!settings.enabled) return null
  return <div className="workspace-appearance" role="group" aria-label="Вид интерфейса">
    <span>Вид интерфейса</span>
    <div>
      <button type="button" aria-pressed={!settings.fresh} onClick={() => settings.change(false)}>Обычный</button>
      <button type="button" aria-pressed={settings.fresh} onClick={() => settings.change(true)}>Новый</button>
    </div>
  </div>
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
