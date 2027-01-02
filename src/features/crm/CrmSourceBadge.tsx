import {crmSources} from '../../../shared/crm'

const icons={
  whatsapp:<><path d="M4 20l1.2-4A9 9 0 1 1 8 19z"/><path fill="currentColor" stroke="none" d="M8 7.2c.6-.5 1.4-.5 1.7.2l1.1 2.3c.2.6-.2 1-1 1.6.7 1.5 1.7 2.4 3.1 3l1.1-1.2c.4-.4.7-.3 1.3 0l1.8.9c.6.3.4 1.4-.2 2-1 1.1-2.3 1.2-4.2.4-3.4-1.4-6-4.9-5.8-7 .1-.9.4-1.6 1.1-2.2Z"/></>,
  instagram:<><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4.2"/><circle cx="17.3" cy="6.8" r=".6"/></>,
  telegram:<path fill="currentColor" stroke="none" d="M2 11 20 4Q22 3 21.5 5L18.7 20Q18.4 21.2 17 20.5L10.4 15.5Q9.6 15 10.6 14L17.6 7.7 8 13.5 2 12Q1 11.5 2 11"/>,
  phone:<path d="M5 3h4l2 5-3 2c1 3 3 5 6 6l2-3 5 2v4c-1 4-8 1-13-3S1 4 5 3Z"/>,
  manual:<path d="m4 16 12-12 4 4L8 20l-5 1zM13 7l4 4"/>,
  other:<path d="M3 4h18v13H9l-6 4z"/>
}
export function CrmSourceBadge({source}:{source?:string}){
  const channel=crmSources.find(([id])=>id===source)
  const id=channel?.[0]??'other'
  return <span className="crm-origin" data-source={id}>
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">{icons[id]}</svg>
    {channel?.[1]??'Другой канал'}
  </span>
}
export function ThreadTime({at}:{at?:string}){
  if(!at||!Number.isFinite(Date.parse(at)))return null
  const date=new Date(at),zone={timeZone:'Asia/Almaty'}
  const sameDay=date.toLocaleDateString('ru-RU',zone)===new Date().toLocaleDateString('ru-RU',zone)
  return <time className="crm-thread-time" dateTime={at} title={date.toLocaleString('ru-RU',zone)}>
    {sameDay?date.toLocaleTimeString('ru-RU',{...zone,hour:'2-digit',minute:'2-digit'}):date.toLocaleDateString('ru-RU',{...zone,day:'2-digit',month:'2-digit'})}
  </time>
}
