import {createContext,useContext,useSyncExternalStore} from 'react'
import {memoryKey,recall,forget,remember,smallScreen} from '../../components/mobile/workspaceMemory'
// Share text only within the current workspace. Attachments stay with their composer.
export function createReplies(){
  const values=new Map<string,string>()
  const listeners=new Set<()=>void>()
  return {
    get:(key:string)=>values.get(key),
    set(key:string,value:string){
      if(!key)return
      values.set(key,value)
      listeners.forEach(update=>update())
    },
    subscribe(update:()=>void){
      listeners.add(update)
      return ()=>{listeners.delete(update)}
    }
  }
}
export const CrmActor=createContext({userId:0,demo:false,replies:createReplies()})
export function useCrmStore(){
  const {userId,demo}=useContext(CrmActor)
  const key=(id:string)=>memoryKey(userId,(demo?'demo.':'inbox.')+id)
  return {
    get:<T,>(id:string)=>userId&&id?recall<T>(key(id))?.value:undefined,
    put:(id:string,value:unknown)=>{if(userId&&id&&smallScreen()){if(value)remember(key(id),value);else forget(key(id))}}
  }
}
export function useReply(id:string){
  const store=useCrmStore()
  const {replies}=useContext(CrmActor)
  const text=useSyncExternalStore(replies.subscribe,()=>replies.get(id)??store.get<string>(id)??'')
  return [text,(next:string)=>{store.put(id,next);replies.set(id,next)}] as const
}
export function ReplyPreview({id,preview}:{id:string;preview?:string|null}){
  const [reply]=useReply(id)
  return reply?<span className="crm-saved"><b>Черновик</b> · {reply}</span>:<span>{preview}</span>
}
export function fitReply(field:HTMLTextAreaElement|null){
  if(!field||!smallScreen())return
  field.style.height='auto'
  field.style.height=Math.min(field.scrollHeight+4,(window.visualViewport?.height||innerHeight)*.36)+'px'
}
