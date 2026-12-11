export type CreativeChannel='retail'|'wholesale'
export type CreativeOption={id:number;name:string;link:string;archived:number;revision:number}
export type CreativeStats={choice:string;buyers:number;orders:number;sales:number;anonymousOrders:number}
export function parseCreativeChoice(value:unknown):{kind:'creative'|'organic'|'unknown';id:number|null}{
 if(value==='organic'||value==='unknown')return {kind:value,id:null}
 if(typeof value==='string'&&/^creative:[1-9][0-9]*$/.test(value)){
  const id=Number(value.slice(9));if(Number.isSafeInteger(id))return {kind:'creative',id}
 }
 throw Error('Выберите рекламный источник.')
}
