import {crmClosed,type CrmLead,type CrmOwner,type CrmStage} from '../../../shared/crm'
import {pipelineLabel,type Pipeline} from '../../../shared/crm-pipeline'
import {CrmSourceBadge} from './CrmSourceBadge'

type Fields=Pick<CrmLead,'stage'|'ownerId'|'lossReason'>
type Props={
  lead:CrmLead;draft:Fields;owners:CrmOwner[];pipeline:Pipeline
  admin:boolean;editable:boolean;busy:boolean;dirty:boolean
  change:(patch:Partial<Fields>)=>void;reset:()=>void
}
export function CrmDealActions({lead,draft,owners,pipeline,editable,admin,busy,dirty,change,reset}:Props){
  const handingOver=lead.ownerId!==draft.ownerId
  return <>
    <div className="crm-position"><span>Источник · <CrmSourceBadge source={lead.source}/></span><span>{pipeline.name}</span></div>
    <div className="crm-direct">
      <div><small>Этап</small>{editable&&!pipeline.archived?
        <select aria-label="Сменить этап" className="crm-stage-pill" disabled={busy} value={draft.stage}
          onChange={e=>change({stage:e.target.value as CrmStage})}>
          {pipeline.stages.filter(([id])=>id===lead.stage||!pipeline.hidden.includes(id)).map(([id,name])=>
            <option key={id} value={id}>{name}</option>)}
        </select>:<strong className="crm-stage-pill">{pipelineLabel(pipeline.stages,lead.stage)}</strong>}
      </div>
      <div><small>Ответственный</small>{admin&&editable?
        <select aria-label="Сменить ответственного" disabled={busy} value={draft.ownerId??''}
          onChange={e=>change({ownerId:e.target.value?Number(e.target.value):null})}>
          <option value="">Не назначен</option>
          {lead.ownerId&&!owners.some(o=>o.id===lead.ownerId)&&<option value={lead.ownerId}>{lead.ownerName}</option>}
          {owners.map(o=><option key={o.id} value={o.id}>{o.name}</option>)}
        </select>:<strong>{lead.ownerName||'Не назначен'}</strong>}
      </div>
    </div>
    {dirty&&<div className="crm-direct-save">
      {draft.stage==='lost'&&<label>Причина закрытия<input required value={draft.lossReason} maxLength={250} onChange={e=>change({lossReason:e.target.value})}/></label>}
      {crmClosed(draft.stage)&&draft.stage!==lead.stage&&<small>Сделка закроется. Следующий контакт будет снят.</small>}
      {handingOver&&<small>{draft.ownerId?'Вместе со сделкой менеджер получит доступ к задачам и переписке.':'Сделка останется без ответственного.'}</small>}
      <div className="crm-group-bar">
        <button type="submit" className="primary" disabled={busy||draft.stage==='lost'&&!draft.lossReason.trim()}>
          {handingOver&&draft.stage===lead.stage?(draft.ownerId?'Передать сделку':'Снять назначение'):'Сохранить изменения'}
        </button>
        <button type="button" className="secondary" disabled={busy} onClick={reset}>Отмена</button>
      </div>
    </div>}
  </>
}
