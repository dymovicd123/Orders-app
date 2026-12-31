import type { BatchProgress } from './movementBatch'
import { useLayoutEffect, useRef, useState } from 'react'
import type { MovementSnapshot, Parked } from './movementBackup'
import { readMovement, serializeMovement } from './movementBackup'

// One tab, account and origin. Restoration never sends a request or advances to review.
export function useMovementBackup(owner:string, allowArrival:boolean, state:Omit<MovementSnapshot,'parked'>,
  install:(value:MovementSnapshot|null)=>void) {
  const [pending,setPending]=useState<BatchProgress|undefined>()
  const durable=useRef(true)
  const activeKey=useRef('')
  const parked=useRef<Parked>({})
  const [loaded,setLoaded]=useState('')
  const [warning,setWarning]=useState('')
  const [restored,setRestored]=useState('')
  const key=owner?'orders:movement:v1:'+owner:''
  useLayoutEffect(()=>{
    if(key===loaded)return
    let saved:MovementSnapshot|null=null
    durable.current=true
    setWarning('')
    try {
      const raw=key?sessionStorage.getItem(key):null
      saved=readMovement(raw,allowArrival)
      if(raw&&!saved)setWarning('Не удалось восстановить количества. Сверьте их с историей операций.')
    } catch {durable.current=false;setWarning('Не закрывайте вкладку до сохранения операции.')}
    activeKey.current=key
    setPending(saved?.pending)
    parked.current=saved?.parked||{}
    install(saved)
    setRestored(saved ? (saved.sending?'Ответ при сохранении не получен. Проверьте историю перед повтором.':'Восстановлены введённые количества. Проверьте список.') : '')
    setLoaded(key)
  },[key,loaded])
  const {draft,arrivals,manual,transfer,sending}=state
  useLayoutEffect(()=>{
    if(!key||loaded!==key)return
    if(pending)return // Never overwrite a frozen request during transport or recovery.
    const raw=serializeMovement({...state,parked:parked.current})
    try {
      if(raw){sessionStorage.setItem(key,raw);setWarning('')}
      else {sessionStorage.removeItem(key);setRestored('')}
      durable.current=true
    } catch {
      durable.current=false
      // Retain the previous good copy if quota is exhausted.
      setWarning('Не закрывайте вкладку до сохранения операции.')
    }
  },[key,loaded,draft,arrivals,manual,transfer,sending,pending])
  // Publish the intent synchronously BEFORE dispatch, including the original IDs.
  // If writing a progress update fails the previous cursor is still safe to replay.
  function checkpoint(progress?:BatchProgress){
    if(!key||activeKey.current!==key)throw Error('Пользователь изменился. Проверьте историю операций.')
    if(progress){
      if(pending){
        const stored=readMovement(sessionStorage.getItem(key),allowArrival)
        if(!stored?.pending||stored.manual!==state.manual||stored.transfer!==state.transfer||
          JSON.stringify(stored.draft)!==JSON.stringify(state.draft)||
          JSON.stringify(stored.arrivals)!==JSON.stringify(state.arrivals))
          throw Error('Откройте страницу заново для восстановления исходной партии.')
      }
      const raw=serializeMovement({...state,sending:true,pending:progress,parked:parked.current})
      if(!raw)throw Error('Проверьте список товаров.')
      try{sessionStorage.setItem(key,raw)}
      catch{throw Error('Не удалось сохранить черновик. Освободите место в браузере и повторите.')}
    }
    setPending(progress)
    setRestored('')
  }
  return {parked,pending,checkpoint,durable,notice:warning||restored}
}
