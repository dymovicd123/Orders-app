import { useRef, useState, type FormEvent } from 'react'
import { formatLocalDateInput } from '../../app/utils'

type Props = {
  apiFetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>
  onCreated: () => Promise<unknown>
}

const fresh = () => ({name:'',role:'Менеджер',phone:'',hiredAt:formatLocalDateInput(),birthDate:'',comment:''})

export function SupervisorEmployeeCreate({apiFetch,onCreated}:Props){
  const [open,setOpen]=useState(false)
  const [draft,setDraft]=useState(fresh)
  const [saving,setSaving]=useState(false)
  const [error,setError]=useState('')
  const [notice,setNotice]=useState('')
  const lock=useRef(false)
  async function save(event:FormEvent){
    event.preventDefault()
    if(lock.current||!draft.name.trim())return
    lock.current=true
    setSaving(true)
    setError('')
    try{
      const response=await apiFetch('/api/team/employees',{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({...draft,id:0,isActive:true}),
      })
      const data=await response.json()
      if(!response.ok||!data.ok||!data.employeeId)throw new Error(data.message||'Не удалось создать сотрудника.')
      setOpen(false)
      setDraft(fresh())
      setNotice('Сотрудник создан.')
      await Promise.allSettled([Promise.resolve().then(onCreated)])
    }catch(err){
      setError(err instanceof Error?err.message:'Не удалось создать сотрудника.')
    }finally{
      lock.current=false
      setSaving(false)
    }
  }
  return <section className="mini-panel team-editor-panel">
    <div className="mini-panel-head">
      <h3>Сотрудники</h3>
      {!open&&<button type="button" className="primary compact" disabled={saving} onClick={()=>{setDraft(fresh());setNotice('');setError('');setOpen(true)}}>+ Добавить сотрудника</button>}
    </div>
    {notice&&<p role="status">{notice}</p>}
    {open&&<form onSubmit={save}>
      <div className="form-grid compact-form team-editor-grid">
        <label>Имя сотрудника<input required autoFocus value={draft.name} disabled={saving} onChange={e=>setDraft(d=>({...d,name:e.target.value}))}/></label>
        <label>Роль<select value={draft.role} disabled={saving} onChange={e=>setDraft(d=>({...d,role:e.target.value}))}>
          <option value="Менеджер">Менеджер</option><option value="Менеджер оптовых заказов">Менеджер оптовых заказов</option><option value="Упаковщик">Упаковщик</option><option value="Таргетолог">Таргетолог</option>
        </select></label>
        <label>Дата начала<input type="date" value={draft.hiredAt} disabled={saving} onChange={e=>setDraft(d=>({...d,hiredAt:e.target.value}))}/></label>
        <label>Дата рождения (необязательно)<input type="date" max={formatLocalDateInput()} value={draft.birthDate} disabled={saving} onChange={e=>setDraft(d=>({...d,birthDate:e.target.value}))}/></label>
        <label>Контакт (необязательно)<input value={draft.phone} disabled={saving} onChange={e=>setDraft(d=>({...d,phone:e.target.value}))}/></label>
        <label>Комментарий (необязательно)<input value={draft.comment} disabled={saving} onChange={e=>setDraft(d=>({...d,comment:e.target.value}))}/></label>
      </div>
      {error&&<p role="alert" className="error">{error}</p>}
      <div className="button-row">
        <button type="submit" className="primary" disabled={saving||!draft.name.trim()}>{saving?'Сохраняю...':'Создать сотрудника'}</button>
        <button type="button" className="secondary" disabled={saving} onClick={()=>setOpen(false)}>Отмена</button>
      </div>
    </form>}
  </section>
}
