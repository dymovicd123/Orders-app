import {useEffect,useState} from 'react'
import './theme.css'

type Theme='light'|'dark'
const storageKey='orders-app:theme'
function currentTheme():Theme{
 try{return localStorage.getItem(storageKey)==='dark'?'dark':'light'}catch{return 'light'}
}
export function applyTheme(theme:Theme){
 document.documentElement.dataset.ordersTheme=theme
}
export function initializeTheme(){applyTheme(currentTheme())}
export function ThemeToggle(){
 const [theme,setTheme]=useState<Theme>(currentTheme)
 useEffect(()=>{
  const sync=()=>setTheme(document.documentElement.dataset.ordersTheme==='dark'?'dark':'light')
  const onStorage=(event:StorageEvent)=>{if(event.key===storageKey){applyTheme(currentTheme());sync()}}
  window.addEventListener('orders-theme-change',sync)
  window.addEventListener('storage',onStorage)
  sync()
  return ()=>{window.removeEventListener('orders-theme-change',sync);window.removeEventListener('storage',onStorage)}
 },[])
 function toggle(){
  const next:Theme=theme==='dark'?'light':'dark'
  applyTheme(next)
  try{localStorage.setItem(storageKey,next)}catch{}
  setTheme(next)
  window.dispatchEvent(new Event('orders-theme-change'))
 }
 return <button type="button" className="secondary compact orders-theme-toggle" aria-pressed={theme==='dark'} onClick={toggle}>
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{theme==='dark'?<><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></>:<path d="M20.8 14.1A8.9 8.9 0 0 1 9.9 3.2 9 9 0 1 0 20.8 14.1Z"/>}</svg>
  {theme==='dark'?'Светлая тема':'Тёмная тема'}
 </button>
}
