import type {CrmChannel} from '../../shared/crm-inbox.ts'
import {deliveryReasons,type Reason} from '../../shared/crm-channels.ts'
import {ingestCrmMessage,ingestCrmDelivery,type NormalizedMessageEvent} from './crm-inbox-storage.ts'
import {claimCrmOutbox,settleCrmOutbox,type Outcome,type OutboxJob} from './crm-outbox.ts'

type Event={type:'message';message:Omit<NormalizedMessageEvent,'accountId'>}
 |{type:'receipt';receipt:Omit<Parameters<typeof ingestCrmDelivery>[1],'accountId'>}
type Envelope={externalAccountId:string;events:Event[]}
type TransportResult={kind:'accepted';externalMessageId:string}|{kind:'failed'|'retry'|'uncertain';reason:Reason}
type Outgoing=Omit<OutboxJob,'leaseToken'|'accountId'> & {externalAccountId:string}
// Adapters are injected by trusted server code. No public webhook, secret or scheduled sender.
export type ChannelAdapter={
 channel:CrmChannel
 verifyAndDecode:(request:Request)=>Promise<Envelope|null>
 send:(job:Outgoing)=>Promise<TransportResult>
}
async function resolve(db:D1Database,id:string,adapter:ChannelAdapter){
 const account=await db.prepare(`SELECT external_account_id AS remote FROM crm_channel_status
  WHERE id=? AND channel=? AND state='connected'`).bind(id,adapter.channel).first<{remote:string}>()
 if(!account)throw Error('Channel unavailable')
 return account.remote
}
export async function receiveChannelEvents(db:D1Database,accountId:string,adapter:ChannelAdapter,request:Request){
 const envelope=await adapter.verifyAndDecode(request)
 if(!envelope||!Array.isArray(envelope.events)||envelope.events.length>50||
    envelope.externalAccountId!==await resolve(db,accountId,adapter))throw Error('Invalid channel event')
 for(const event of envelope.events){
  if(event.type==='message')await ingestCrmMessage(db,{...event.message,accountId})
  else if(event.type==='receipt')await ingestCrmDelivery(db,{...event.receipt,accountId})
  else throw Error('Unsupported channel event')
 }
}
export async function dispatchNext(db:D1Database,accountId:string,adapter:ChannelAdapter){
 const externalAccountId=await resolve(db,accountId,adapter)
 const job=await claimCrmOutbox(db,accountId)
 if(!job)return false
 const {leaseToken:_,accountId:__,...outgoing}=job
 let outcome:Outcome={kind:'uncertain',reason:'timeout'}
 try{
  if(externalAccountId!==await resolve(db,accountId,adapter))throw Error('Channel changed')
  if(job.hasAttachment&&!job.attachmentKey)outcome={kind:'failed',reason:'media'}
  else{
   // The stable local message id is also the adapter's idempotency key on retry.
   const res=await adapter.send({...outgoing,externalAccountId})
   if(res.kind==='accepted'){
    if(typeof res.externalMessageId==='string'&&res.externalMessageId.trim()&&res.externalMessageId.length<=250)
     outcome={kind:'accepted',externalMessageId:res.externalMessageId}
   }else if(['failed','retry','uncertain'].includes(res.kind)&&Object.hasOwn(deliveryReasons,res.reason))
    outcome={kind:res.kind,reason:res.reason}
  }
 }catch{
  // A timeout cannot prove rejection. Never persist raw provider errors.
 }
 return settleCrmOutbox(db,job,outcome)
}
