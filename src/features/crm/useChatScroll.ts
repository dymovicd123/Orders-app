import {useLayoutEffect,useRef} from 'react'

// Follow new messages only while the reader is at the end of this conversation.
export function useChatScroll(thread:string,last?:{id:string;direction:string}){
  const ref=useRef<HTMLDivElement>(null)
  const previous=useRef('')
  const atEnd=useRef(true)
  useLayoutEffect(()=>{
    const node=ref.current
    if(!node||!thread||!last?.id){
      previous.current=''
      return
    }
    if(thread!==previous.current||atEnd.current||last.direction==='out'){
      node.scrollTop=node.scrollHeight
      atEnd.current=true
    }
    previous.current=thread
  },[thread,last?.id,last?.direction])
  function onScroll(){
    const node=ref.current
    if(node?.clientHeight)atEnd.current=node.scrollHeight-node.scrollTop-node.clientHeight<32
  }
  return {ref,onScroll}
}
