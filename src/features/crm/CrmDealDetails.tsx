import {emptyDetails,type DealDetails,type DealField} from '../../../shared/crm-details'

export function DealTags({details}:{details?:DealDetails}){
 if(!details?.tags.length)return null
 return <span className="crm-tags">{details.tags.map(tag=><span key={tag}>{tag}</span>)}</span>
}

export function DealSummary({details}:{details?:DealDetails}){
 if(!details)return null
 return <>
  <DealTags details={details}/>
  {details.fields.length>0&&<dl className="crm-extra-values">{details.fields.map(([name,value])=>
   <div key={name}><dt>{name}</dt><dd>{value||'—'}</dd></div>
  )}</dl>}
 </>
}

export function DealDetailsEditor({details=emptyDetails(),change}:{details?:DealDetails;change:(d:DealDetails)=>void}){
 const {tags,fields}=details
 function edit(index:number,part:0|1,value:string){
  const next=fields.slice()
  const row:DealField=[...next[index]]
  row[part]=value;next[index]=row
  change({...details,fields:next})
 }
 return <div className="crm-span crm-extra-editor">
  <label>Теги<input value={tags.join(',')} placeholder="Например, VIP, примерка" maxLength={560}
   onChange={e=>change({...details,tags:e.target.value.split(',')})}/></label>
  {fields.map(([name,value],i)=><div className="crm-extra-row" key={i}>
   <input aria-label={'Название поля '+(i+1)} value={name} placeholder="Название поля" maxLength={48} onChange={e=>edit(i,0,e.target.value)}/>
   <input aria-label={'Значение поля '+(i+1)} value={value} placeholder="Значение" maxLength={250} onChange={e=>edit(i,1,e.target.value)}/>
   <button type="button" className="secondary compact" aria-label={'Убрать поле '+(name||i+1)} onClick={()=>change({...details,fields:fields.filter((_,j)=>i!==j)})}>×</button>
  </div>)}
  <button type="button" className="secondary compact" disabled={fields.length>=16} onClick={()=>change({...details,fields:[...fields,['','']]})}>+ Добавить поле</button>
 </div>
}
