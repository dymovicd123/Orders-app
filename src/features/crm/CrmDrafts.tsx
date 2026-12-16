import {createContext,useContext,useLayoutEffect,useState} from 'react'
import {memoryKey,recall,forget,remember,smallScreen} from '../../components/mobile/workspaceMemory'
export const CrmActor=createContext({userId:0,demo:false})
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
  const [text,update]=useState(()=>store.get<string>(id)||'')
  useLayoutEffect(()=>{update(store.get<string>(id)||'')},[id])
  return [text,(next:string)=>{update(next);store.put(id,next)}] as const
}
export function ReplyPreview({id,preview}:{id:string;preview?:string|null}){
  const store=useCrmStore()
  const reply=store.get<string>(id)
  return reply?<span className="crm-saved"><b>Черновик</b> · {reply}</span>:<span>{preview}</span>
}
export function fitReply(field:HTMLTextAreaElement|null){
  if(!field||!smallScreen())return
  field.style.height='auto'
  field.style.height=Math.min(field.scrollHeight+4,(window.visualViewport?.height||innerHeight)*.36)+'px'
}
