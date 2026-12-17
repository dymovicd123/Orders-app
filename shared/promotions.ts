export const promotionKeys=['category','gender','material','length','color','size'] as const
export type PromotionKey=typeof promotionKeys[number]
export type PromotionFilters=Record<PromotionKey,string>
export type Promotion={id:number;productId:number;productName:string;filters:PromotionFilters;price:number;endsOn:string;archived:boolean;revision:number}
export type PromotionVariant=PromotionFilters & {productId:number}
export const promotionLabels:Record<PromotionKey,string>={category:'Тип',gender:'Пол',material:'Материал',length:'Длина',color:'Цвет',size:'Размер / возраст'}
export const emptyPromotionFilters=():PromotionFilters=>({category:'',gender:'',material:'',length:'',color:'',size:''})
export function promotionValue(key:PromotionKey,value:unknown):string{
 let v=String(value??'').trim().replace(/\s+/g,' ').toUpperCase()
 if(key==='category'){
  if(['ADULT','ВЗРОСЛЫЙ','ВЗРОСЛАЯ'].includes(v))v='ADULT'
  if(['CHILD','ДЕТСКИЙ','ДЕТСКАЯ'].includes(v))v='CHILD'
 }
 if(key==='gender'){
  if(['ЖЕН','ЖЕНСКИЙ','ЖЕНСКАЯ','FEMALE'].includes(v))v='ЖЕН'
  if(['МУЖ','МУЖСКОЙ','MALE'].includes(v))v='МУЖ'
 }
 if(key==='size'&&['БЕЗРАЗМЕРА','Б/Р'].includes(v))v='БЕЗ РАЗМЕРА'
 return v
}
export const promotionSpecificity=(f:PromotionFilters)=>promotionKeys.filter(k=>Boolean(f[k])).length
export const promotionDate=()=>new Date(Date.now()+5*60*60*1000).toISOString().slice(0,10)
export function matchesPromotion(p:Pick<Promotion,'productId'|'filters'>,v:PromotionVariant){
 return p.productId===v.productId&&promotionKeys.every(k=>!p.filters[k]||p.filters[k]===promotionValue(k,v[k]))
}
export function activePromotion(p:Promotion,date=promotionDate()){return !p.archived&&(!p.endsOn||p.endsOn>=date)}
export function resolvePromotion(promotions:readonly Promotion[],v:PromotionVariant,date=promotionDate()):Promotion|null{
 const matches=promotions.filter(p=>activePromotion(p,date)&&matchesPromotion(p,v)).sort((a,b)=>promotionSpecificity(b.filters)-promotionSpecificity(a.filters))
 if(!matches.length||matches.length>1&&promotionSpecificity(matches[0].filters)===promotionSpecificity(matches[1].filters))return null
 return matches[0]
}
export function canManagePromotions(user:{role?:string;employeeRole?:string|null}|null|undefined){
 return user?.role==='admin'||user?.role==='manager'&&user.employeeRole==='Завсклад'
}
export function canReadPromotions(user:{role?:string;employeeRole?:string|null}|null|undefined){
 return user?.role==='admin'||user?.role==='manager'&&!['Таргетолог','Менеджер оптовых заказов'].includes(user.employeeRole||'')
}
export const promotionDescription=(f:PromotionFilters)=>promotionKeys.filter(k=>f[k]).map(k=>promotionLabels[k]+': '+(k==='category'?(f[k]==='CHILD'?'Детский':'Взрослый'):f[k])).join(' · ')||'Все исполнения'

// Keep actual manual input (including zero and an intentionally cleared field).
// An inherited catalogue hint is only a fallback, never a price override.
export function manualPromotionPriceText(entered:string,edited:boolean,suggested:number|null,hint=''):string{
 return edited?entered:suggested!==null?String(suggested):entered||hint
}
