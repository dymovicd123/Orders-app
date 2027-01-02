import type {Line} from './crm-amo-plan.ts'
import {groups,type Snapshot} from './crm-amo-snapshot.ts'
export const states={review:'Проверить',later:'Отложено',new:'Новые',updated:'Изменения',same:'Без изменений'}
export const state=(l:Line)=>l.problems.length?'review':l.deferred?'later':l.entry.change
export function summarize(s:Snapshot,rows:Line[]){
 const totals={new:0,updated:0,same:0,review:s.issues.length,later:0}
 for(const line of rows)totals[state(line)]++
 return totals
}
// Do not copy customer fields, names, message bodies, links or external chat identifiers to the issue file.
export function issueReport(s:Snapshot,rows:Line[]){
 const issues=s.issues.map(i=>({section:groups[i.kind],record:i.id,reason:i.reason}))
 for(const line of rows){
  const {kind,id}=line.entry
  const record=kind==='messages'||kind==='attachments'?'Строка '+line.entry.index:id
  for(const reason of line.problems)issues.push({section:groups[kind],record,reason})
  if(line.deferred)issues.push({section:groups[kind],record,reason:kind==='messages'?'Нужна проверка доступа к истории канала':'Нужна проверка доступности файла'})
 }
 return {preview:true,capturedAt:new Date(s.at*1000).toISOString(),totals:summarize(s,rows),repeated:s.repeated,stale:s.stale,issues}
}
