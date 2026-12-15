import type {ReactNode} from 'react'
import type { AuthUser } from '../app/types'
import { workspaceModules } from '../app/constants'
import { canSeeWorkspaceMenuItem } from '../app/managerWorkspaceAccess'
import { canUseCrm } from '../../shared/crm'
import { isWholesaleManager } from '../../shared/wholesaleAccess'
const paths:Record<string,ReactNode>={wholesale:<path d="M3 9h18v12H3zM2 4h20v5H2zM9 13h6"/>,dashboard:<path d="m3 10 9-7 9 7v10h-6v-7H9v7H3z"/>,orders:<><rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V2h6v2M8 10h8m-8 5h8"/></>,inventory:<path d="m3 8 9-5 9 5v10l-9 5-9-5zM3 8l9 5 9-5m-9 5v10M7.5 5.5l9 5"/>,workshop:<path d="m4 20 9-9m-2-6 4-3 5 5-3 4-4-1-2-2zM3 17l4 4"/>,finance:<path d="M3 5h18v14H3zM3 9h18m-14 5h4"/>,reports:<path d="M4 4v16h16M8 16v-5m4 5V7m4 9v-7m4 7V5"/>,target:<><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/></>,clients:<><circle cx="12" cy="8" r="4"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/></>,crm:<path d="M3 4h18v13H9l-6 4z"/>,menu:<path d="M4 6h16M4 12h16M4 18h16"/>}
export function MobileNavIcon({name}:{name:string}){return <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{paths[name]||paths.menu}</svg>}
export type MobileNavItem={id:string;label:string;href:string}
export function mobilePrimaryItems(items:MobileNavItem[],crm:boolean):MobileNavItem[]{
 const priority=['dashboard','orders','inventory','workshop','finance','target','reports','clients','team','leads','plan','directory']
 const result=priority.flatMap(id=>items.filter(m=>m.id===id)).slice(0,crm?3:4)
 if(crm)result.push({id:'crm',label:'CRM',href:'#crm'})
 return result
}
export function mobileWorkspaceItems(user: AuthUser | null): MobileNavItem[] {
 if (!user || (user.role !== 'admin' && user.employeeRole === 'Таргетолог')) return []
 if (isWholesaleManager(user)) return [
   {id:'wholesale',label:'Оптовка',href:'#wholesale'},
   {id:'workshop',label:'Цех',href:'#workshop'}
 ]
 const visible = workspaceModules.filter(m => canSeeWorkspaceMenuItem(user.role, m.id))
 return mobilePrimaryItems(visible.map(m => ({
   id:m.id, label:m.id === 'dashboard' ? 'Главная' : m.label, href:m.href
 })), canUseCrm(user))
}
export function MobileWorkspaceNav({items,active,open,onNavigate,onMenu}:{items:MobileNavItem[];active:string;open:boolean;onNavigate:(id:string)=>void;onMenu:()=>void}){
 return <nav className="mobile-app-nav" aria-label="Быстрые разделы"><div className="mobile-app-nav-inner">{items.map(m=><a href={m.href} key={m.id} aria-current={active===m.id?'page':undefined} className={active===m.id?'is-current':''} onClick={()=>onNavigate(m.id)}><MobileNavIcon name={m.id}/><span>{m.label}</span></a>)}<button type="button" aria-label="Все разделы" aria-expanded={open} className={open||!items.some(m=>m.id===active)?'is-current':''} onClick={onMenu}><MobileNavIcon name="menu"/><span>Ещё</span></button></div></nav>
}
