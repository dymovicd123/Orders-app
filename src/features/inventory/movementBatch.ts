// The server commits a single movement atomically. Keep its size limits,
// idempotency and stock resolution intact for each independently resumable part.
export type BatchProgress={done:number;total:number;size:number}
export function movementParts<T>(items:T[],root:string,transfer:boolean){
  const size=transfer?60:100
  const parts=[]
  for(let offset=0;offset<items.length;offset+=size){
    parts.push({id:offset?root+'-part-'+(offset/size+1):root,offset,size,items:items.slice(offset,offset+size)})
  }
  return parts
}

export function validProgress(p:BatchProgress,transfer:boolean){
  return p&&p.size===(transfer?60:100)&&Number.isSafeInteger(p.total)&&p.total>0&&
    Number.isSafeInteger(p.done)&&p.done>=0&&p.done<=p.total&&(p.done===p.total||p.done%p.size===0)
}
