import {useEffect,useState} from 'react'
export function Connection(){
  const [offline,setOffline]=useState(!navigator.onLine)
  const [update,setUpdate]=useState(false)
  const [back,setBack]=useState(false)
  useEffect(()=>{
    let stopped=false
    const lost=()=>{setOffline(true);setBack(false)}
    const restored=()=>{setOffline(false);setBack(true)}
    window.addEventListener('online',restored)
    window.addEventListener('offline',lost)
    const worker='serviceWorker' in navigator?navigator.serviceWorker:null
    const hadWorker=!!worker?.controller
    const changed=()=>{if(hadWorker&&!stopped)setUpdate(true)}
    worker?.addEventListener('controllerchange',changed)
    const check=()=>{if(!document.hidden&&navigator.onLine)void worker?.getRegistration().then(r=>r?.update()).catch(()=>{})}
    if(import.meta.env.PROD&&worker){
      void worker.register('/orders-sw.js',{updateViaCache:'none'}).catch(()=>{})
      document.addEventListener('visibilitychange',check)
    }
    return ()=>{
      stopped=true
      window.removeEventListener('online',restored)
      window.removeEventListener('offline',lost)
      worker?.removeEventListener('controllerchange',changed)
      document.removeEventListener('visibilitychange',check)
    }
  },[])
  if(!offline&&!update&&!back)return null
  return <aside className="connection-alert" role="status">
    {offline?'Нет связи. Остатки и деньги могут быть устаревшими. Дождитесь подключения.':update?'Обновление доступно. Сначала завершите ввод.':'Связь восстановлена. Проверьте журнал перед повтором операции.'}
    {!offline&&<><button type="button" onClick={()=>{if(confirm('Перезагрузить страницу? Несохранённые изменения могут быть потеряны.'))location.reload()}}>Обновить</button>
    <button type="button" onClick={()=>{setBack(false);setUpdate(false)}}>Позже</button></>}
  </aside>
}
