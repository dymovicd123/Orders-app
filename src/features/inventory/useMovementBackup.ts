import { useLayoutEffect, useRef, useState } from 'react'
import type { MovementSnapshot, Parked } from './movementBackup'
import { readMovement, serializeMovement } from './movementBackup'

// One tab, account and origin. Restoration never sends a request or advances to review.
export function useMovementBackup(owner:string, allowArrival:boolean, state:Omit<MovementSnapshot,'parked'>,
  install:(value:MovementSnapshot|null)=>void) {
  const parked=useRef<Parked>({})
  const [loaded,setLoaded]=useState('')
  const [warning,setWarning]=useState('')
  const [restored,setRestored]=useState('')
  const key=owner?'orders:movement:v1:'+owner:''
  useLayoutEffect(()=>{
    if(key===loaded)return
    let saved:MovementSnapshot|null=null
    setWarning('')
    try {
      const raw=key?sessionStorage.getItem(key):null
      saved=readMovement(raw,allowArrival)
      if(raw&&!saved)setWarning('Не удалось восстановить количества. Сверьте их с историей операций.')
    } catch {setWarning('Не закрывайте вкладку до сохранения операции.')}
    parked.current=saved?.parked||{}
    install(saved)
    setRestored(saved ? (saved.sending?'Ответ при сохранении не получен. Проверьте историю перед повтором.':'Восстановлены введённые количества. Проверьте список.') : '')
    setLoaded(key)
  },[key,loaded])
  const {draft,arrivals,manual,transfer,sending}=state
  useLayoutEffect(()=>{
    if(!key||loaded!==key)return
    const raw=serializeMovement({...state,parked:parked.current})
    try {
      if(raw)sessionStorage.setItem(key,raw)
      else {sessionStorage.removeItem(key);setRestored('')}
    } catch {
      try {sessionStorage.removeItem(key)} catch { /* storage disabled */ }
      setWarning('Не закрывайте вкладку до сохранения операции.')
    }
  },[key,loaded,draft,arrivals,manual,transfer,sending])
  return {parked,notice:warning||restored}
}
