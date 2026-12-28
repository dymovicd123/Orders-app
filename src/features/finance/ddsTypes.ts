export type DdsEntry = {
  id:number;kind:'funding'|'expense'|'reversal_funding'|'reversal_expense'|'balance_adjustment_up'|'balance_adjustment_down'
  businessDate:string;amount:number;category:string;article:string
  comment:string;createdAt:string;reversesEntryId:number|null;reversed:number
  editVersion?:number;editedAt?:string|null;balanceBefore?:number|null;balanceAfter?:number|null;createdByUserId?:number|null
}
export type DdsDirectoryArticle={id:number;name:string;active:boolean}
export type DdsDirectoryCategory={id:number;name:string;active:boolean;articles:DdsDirectoryArticle[]}
export type DdsReport = {
  ok:boolean;month:string;permissions?:{canEdit:boolean};currentBalance:number;openingBalance:number;monthAdded:number
  monthSpent:number;monthAdjusted?:number;closingBalance:number
  categories:Array<{name:string;total:number;articles:Array<{name:string;amount:number}>}>
  entries:DdsEntry[]
  directory:DdsDirectoryCategory[]
}
export const ddsKindLabel:Record<DdsEntry['kind'],string> = {
  funding:'Пополнение', expense:'Расход', reversal_funding:'Отмена пополнения', reversal_expense:'Отмена расхода', balance_adjustment_up:'Корректировка остатка', balance_adjustment_down:'Корректировка остатка'
}
export const ddsSignedAmount=(entry:DdsEntry)=>entry.amount*(entry.kind==='funding'||entry.kind==='reversal_expense'||entry.kind==='balance_adjustment_up'?1:-1)
export const ddsMoney=(value:number)=>new Intl.NumberFormat('ru-RU',{maximumFractionDigits:0}).format(value)+' ₸'
export const ddsMonthLabel=(month:string)=>new Intl.DateTimeFormat('ru-RU',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(month+'-01T12:00:00Z'))
export const ddsDateLabel=(date:string)=>date.split('-').reverse().join('.')

export type DdsExpenseDetailCursor={beforeDate:string;beforeId:number}
export type DdsExpenseDetailEntry={id:number;kind:'expense'|'reversal_expense';businessDate:string;amount:number;article:string;comment:string;originalComment:string;reversesEntryId:number|null;reversedOn:string|null}
export type DdsExpenseDetailPage={ok:boolean;month:string;category:string;article:string|null;total:number;count:number;entries:DdsExpenseDetailEntry[];hasMore:boolean;nextCursor:DdsExpenseDetailCursor|null}
