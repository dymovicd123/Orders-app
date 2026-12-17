import type {ReactNode} from 'react'
import type { AuthUser } from '../app/types'
import { workspaceModules } from '../app/constants'
import { canSeeWorkspaceMenuItem } from '../app/managerWorkspaceAccess'
import { isWholesaleManager } from '../../shared/wholesaleAccess'
const paths:Record<string,ReactNode>={
 team:<path d="M8 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM1 21a7 7 0 0 1 14 0M15 4a4 4 0 0 1 0 8m2 2a7 7 0 0 1 6 7"/>,
 plan:<path d="M4 19V4m0 15h17M7 15l5-6 3 3 6-8m-6 0h6v6"/>,
 directory:<path d="M4 4h16v17H4zM8 4v17m4-12h5m-5 4h5"/>,
 leads:<path d="M3 4h18l-7 8v7l-4 2v-9z"/>,receiving:<path d="M4 6H1v15h22V6h-3M12 2v12m-5-5 5 5 5-5"/>,wholesale:<path d="M3 9h18v12H3zM2 4h20v5H2zM9 13h6"/>,dashboard:<path d="m3 10 9-7 9 7v10h-6v-7H9v7H3z"/>,orders:<><rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V2h6v2M8 10h8m-8 5h8"/></>,inventory:<path d="m3 8 9-5 9 5v10l-9 5-9-5zM3 8l9 5 9-5m-9 5v10M7.5 5.5l9 5"/>,workshop:<path d="m4 20 9-9m-2-6 4-3 5 5-3 4-4-1-2-2zM3 17l4 4"/>,finance:<path d="M3 5h18v14H3zM3 9h18m-14 5h4"/>,reports:<path d="M4 4v16h16M8 16v-5m4 5V7m4 9v-7m4 7V5"/>,target:<><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/></>,clients:<><circle cx="12" cy="8" r="4"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/></>,crm:<path d="M3 4h18v13H9l-6 4z"/>,menu:<path d="M4 6h16M4 12h16M4 18h16"/>}
export function MobileNavIcon({name}:{name:string}){return <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{paths[name]||paths.menu}</svg>}
export type MobileNavItem={id:string;label:string;href:string}
export function mobileWorkspaceItems(user:AuthUser|null,extension?:MobileNavItem):MobileNavItem[] {
 if(!user||user.role!=='admin'&&user.employeeRole==='Таргетолог')return []
 const visible:MobileNavItem[]=workspaceModules.filter(m=>canSeeWorkspaceMenuItem(user.role,m.id)).map(m=>({
   id:m.id,label:m.id==='dashboard'?'Главная':m.label,href:m.href
 }))
 if(isWholesaleManager(user))return [{id:'wholesale',label:'Оптовка',href:'#wholesale'},...visible.filter(m=>m.id==='workshop')]
 const priority=user.role==='admin'?['dashboard','orders','inventory','finance']:
   user.employeeRole==='Завсклад'?['inventory','orders','workshop','receiving']:
   user.employeeRole==='Аналитик'?['reports','finance','inventory']:
   ['Упаковщик','Логист'].includes(user.employeeRole||'')?['orders','workshop','inventory']:
   ['orders','workshop','inventory',extension?.id||'leads']
 if(user.employeeRole==='Завсклад')visible.push({id:'receiving',href:'#inventory',label:'Приёмка'})
 if(extension)visible.push(extension)
 return priority.flatMap(id=>visible.filter(item=>item.id===id))
}
export function MobileWorkspaceNav({items,active,open,onNavigate,onMenu}:{items:MobileNavItem[];active:string;open:boolean;onNavigate:(id:string)=>void;onMenu:()=>void}){
 return <nav className="mobile-app-nav" aria-label="Быстрые разделы"><div className="mobile-app-nav-inner" style={{gridTemplateColumns:"repeat("+(items.length+1)+", minmax(0,1fr))"}}>{items.map(m=><a href={m.href} key={m.id} aria-current={active===m.id?'page':undefined} className={active===m.id?'is-current':''} onClick={()=>onNavigate(m.id)}><MobileNavIcon name={m.id}/><span>{m.label}</span></a>)}<button type="button" aria-label="Все разделы" aria-expanded={open} className={open||!items.some(m=>m.id===active)?'is-current':''} onClick={onMenu}><MobileNavIcon name="menu"/><span>Ещё</span></button></div></nav>
}
