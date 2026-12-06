import {useEffect,useRef,useState} from 'react'
type Info={ok:boolean;url:string;expiresAt:string|null;active:boolean;key?:string;message?:string}
export function AnalystIntegrationModal({onClose}:{onClose:()=>void}){
 const [info,setInfo]=useState<Info|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[secret,setSecret]=useState(''),[copied,setCopied]=useState(''),[confirm,setConfirm]=useState<'issue'|'revoke'|null>(null),[closeWarning,setCloseWarning]=useState(false)
 const alive=useRef(true),closeRef=useRef<HTMLButtonElement>(null)
 useEffect(()=>{alive.current=true;closeRef.current?.focus();const ctrl=new AbortController();setBusy(true)
  void fetch('/api/analyst-mcp',{credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json'},signal:ctrl.signal}).then(async r=>{const j=await r.json() as Info;if(!r.ok||!j.ok)throw Error('Не удалось получить настройки MCP.');if(alive.current)setInfo(j)}).catch(e=>{if(!ctrl.signal.aborted&&alive.current)setError(String(e.message||e))}).finally(()=>{if(!ctrl.signal.aborted&&alive.current)setBusy(false)})
  return ()=>{alive.current=false;ctrl.abort()}
 },[])
 async function change(action:'issue'|'revoke'){
  setBusy(true);setError('');setConfirm(null);setSecret('');setCopied('')
  try{const r=await fetch('/api/analyst-mcp',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json'},body:new URLSearchParams({action})});const j=await r.json() as Info;if(!r.ok||!j.ok)throw Error(j.message||'Не удалось изменить ключ.');if(alive.current){setInfo(j);setSecret(j.key||'')}}catch(e){if(alive.current)setError(e instanceof Error?e.message:'Ошибка соединения.')}finally{if(alive.current)setBusy(false)}
 }
 async function copy(value:string,label:string){try{await navigator.clipboard.writeText(value);setCopied(label+' скопирован.')}catch{setError('Не удалось скопировать. Выделите значение вручную.')}}
 function close(){if(busy)return;if(secret){setCloseWarning(true);return;}setSecret('');onClose()}
 return <div className="modal-backdrop" role="presentation"><section className="modal-card auth-users-modal" role="dialog" aria-modal="true" aria-label="Интеграции MCP" onKeyDown={e=>{if(e.key==='Escape')close()}}>
 <div className="modal-head"><div><div className="card-label">Интеграции</div><h3>Аналитика MCP</h3><p>Подключение Claude к отчётам Orders-app. Доступ только на чтение.</p></div><button ref={closeRef} className="secondary compact" disabled={busy} onClick={close}>Закрыть</button></div>
 {error&&<p role="alert" className="error">{error}</p>}{busy&&<p role="status">Загрузка…</p>}
 {info&&<><section className="mini-panel"><div className="mini-panel-head"><h4>Подключение</h4><strong>{info.active?'Ключ активен':info.expiresAt?'Срок действия истёк':'Ключ не создан'}</strong></div><div className="form-grid compact-form-grid"><label><span>Адрес MCP-сервера</span><input readOnly value={info.url} onFocus={e=>e.target.select()}/></label><button type="button" className="secondary compact" onClick={()=>void copy(info.url,'Адрес')}>Копировать адрес</button><label><span>Авторизация</span><input readOnly value="API key · Authorization: Bearer"/></label><label><span>Действует до</span><input readOnly value={info.expiresAt?info.expiresAt.slice(0,10).split('-').reverse().join('.'):'—'}/></label></div></section>
 {secret&&<section className="mini-panel"><h4>Новый ключ доступа</h4><p>Скопируйте ключ сейчас. Повторно он не отображается.</p><label><span>Ключ</span><input readOnly value={secret} onFocus={e=>e.target.select()} autoComplete="off" spellCheck={false}/></label><button className="secondary" onClick={()=>void copy(secret,'Ключ')}>Копировать ключ</button></section>}
 {copied&&<p role="status">{copied}</p>}{closeWarning&&<section className="mini-panel"><p>Ключ больше не будет показан. Закрыть настройки?</p><div className="modal-actions"><button className="secondary" onClick={()=>setCloseWarning(false)}>Отмена</button><button className="primary" onClick={()=>{setSecret('');onClose()}}>Закрыть</button></div></section>}
 {confirm&&<section className="mini-panel"><p>{confirm==='revoke'?'Отозвать ключ? Подключённый аналитик потеряет доступ.':'Заменить ключ? Старый ключ немедленно перестанет работать.'}</p><div className="modal-actions"><button className="secondary" onClick={()=>setConfirm(null)}>Отмена</button><button className="primary" disabled={busy} onClick={()=>void change(confirm)}>Подтвердить</button></div></section>}
 <div className="modal-actions"><button className="primary" disabled={busy||!!confirm} onClick={()=>info.expiresAt?setConfirm('issue'):void change('issue')}>{info.expiresAt?'Заменить ключ':'Создать ключ'}</button>{info.expiresAt&&<button className="secondary" disabled={busy||!!confirm} onClick={()=>setConfirm('revoke')}>Отозвать ключ</button>}</div><small>Ключ действует 90 дней. Отчёты и заказы изменить через MCP нельзя.</small></>}
 </section></div>
}
