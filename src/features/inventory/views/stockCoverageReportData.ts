export type Row = {
  variantId:number; productId:number|null; product:string; category:string|null; gender:string|null; color:string|null; material:string|null; length:string|null; size:string|null;
  active:number; stockRows:number; physical:number|null; reserved:number|null; activeReserved:number; issued:number; issueDays:number; forecastState:'unavailable'|'no-evidence'|'empty'|'estimated'|'insufficient'|'history-gap';
  retailIssued?:number; wholesaleIssued?:number; unknownChannelIssued?:number; replacementIssued?:number;
  regularRetailIssued?:number; regularRetailDays?:number; regularRetailOrders?:number; lastIssueDate?:string|null; historyIncomplete?:boolean;
  agingState?:'idle'|'recent'|'unknown'|'not-applicable';lastMovement?:string|null;lastAddition?:string|null;currentUnitCost?:number|null;idleQuantity?:number;idleCost?:number|null;
  free:number|null; rate:number|null; daysLeft:number|null; risk:string
}
export type Coverage = {
  ok:boolean; message?:string; source:string; days:number; start:string; end:string; reserveModel:boolean;
  gaps:{unjournaledLines:number;partiallyJournaledLines?:number;unidentifiedDispatches:number;unknownChannelDispatches?:number;unidentifiedStock:number}|null; historyIncomplete?:boolean; agingCostsVisible?:boolean; agingQuality?:{unlinkedMovements:number;unlinkedDispatch:number;unlinkedOrders:number}|null; rows:Row[]
}
export type Filter='all'|'attention'|'zero'|'check'|'ok'|'unknown'|'archived'|'idle'|'aging-unknown'
export const labels:Record<string,string>={empty:'Нет свободных',low:'Риск дефицита',ok:'Есть запас',check:'Нужно сверить',archived:'Архивный вариант',insufficient:'Мало данных для прогноза','no-evidence':'Нет выдач в журнале','no-stock':'Нет свободных, спрос неизвестен','not-stocked':'Не числится на точке'}
export const priority:Record<string,number>={empty:0,low:1,check:2,ok:3,insufficient:4,'no-evidence':4,'no-stock':5,'not-stocked':6,archived:7}
export const fmt=(n:number|null,digits=0)=>n===null?'—':n.toLocaleString('ru-RU',{maximumFractionDigits:digits})
export const isRisk=(r:Row)=>r.risk==='empty'||r.risk==='low'
export const isZero=(r:Row)=>r.free!==null&&r.free<=0
export const isUnknown=(r:Row)=>['insufficient','no-evidence','no-stock','not-stocked'].includes(r.risk)
export const modelKey=(r:Row)=>r.productId===null?'unknown:'+r.variantId:'product:'+r.productId
export const matchesFilter=(r:Row,f:Filter)=>f==='all'||(f==='idle'?r.agingState==='idle':f==='aging-unknown'?r.agingState==='unknown':f==='attention'?isRisk(r):f==='zero'?isZero(r):f==='unknown'?isUnknown(r):r.risk===f)
export const compareRows=(a:Row,b:Row)=>(priority[a.risk]??9)-(priority[b.risk]??9)||(a.daysLeft??Infinity)-(b.daysLeft??Infinity)||b.issued-a.issued||a.variantId-b.variantId
export function groupModels(rows:Row[]) {
  const groups=new Map<string,{key:string;name:string;rows:Row[]}>()
  for(const row of rows){
    const key=modelKey(row)
    let group=groups.get(key)
    if(!group){group={key,name:row.product,rows:[]};groups.set(key,group)}
    group.rows.push(row)
  }
  return [...groups.values()].map(g=>({...g,rows:g.rows.sort(compareRows)}))
    .sort((a,b)=>(priority[a.rows[0].risk]??9)-(priority[b.rows[0].risk]??9)||b.rows.filter(isRisk).length-a.rows.filter(isRisk).length||a.name.localeCompare(b.name,'ru'))
}
export function totalsFor(rows:Row[]){
  const recorded=rows.filter(r=>r.free!==null)
  const free=recorded.length?recorded.reduce((n,r)=>n+Math.max(0,r.free!),0):null
  const issued=rows.reduce((n,r)=>n+r.issued,0)
  const retail=rows.reduce((n,r)=>n+(r.retailIssued??0),0)
  const wholesale=rows.reduce((n,r)=>n+(r.wholesaleIssued??0),0)
  const unknownChannel=rows.reduce((n,r)=>n+(r.unknownChannelIssued??r.issued),0)
  const replacements=rows.reduce((n,r)=>n+(r.replacementIssued??0),0)
  const knownDays=rows.flatMap(r=>r.daysLeft===null||!r.active?[]:[r.daysLeft])
  const coverage=knownDays.length?Math.min(...knownDays):null
  const shortage=recorded.reduce((n,r)=>n+Math.max(0,-r.free!),0)
  const idle=rows.filter(r=>r.agingState==='idle'),idleQuantity=idle.reduce((n,r)=>n+(r.idleQuantity??0),0),idleCost=idle.reduce((n,r)=>n+(r.idleCost??0),0),idleUnknownCost=idle.filter(r=>r.idleCost==null).reduce((n,r)=>n+(r.idleQuantity??0),0)
  return {free,issued,retail,wholesale,unknownChannel,replacements,coverage,shortage,idleCount:idle.length,idleQuantity,idleCost,idleUnknownCost,agingUnknown:rows.filter(r=>r.agingState==='unknown').length,partial:recorded.length!==rows.length,risk:rows.filter(isRisk).length,zero:rows.filter(isZero).length,checks:rows.filter(r=>r.risk==='check').length}
}
export const sizeOrder=(a:string,b:string)=>a.localeCompare(b,'ru',{numeric:true,sensitivity:'base'})
export const categoryLabel=(v:string|null)=>v==='adult'?'Взрослые':v==='child'?'Детские':v||'Категория не указана'
export function variantGroups(rows:Row[]){
  const groups=new Map<string,{key:string;title:string;rows:Row[]}>()
  for(const r of rows){
    const key=JSON.stringify([r.category,r.gender,r.material,r.length])
    let g=groups.get(key)
    if(!g){g={key,title:[categoryLabel(r.category),r.gender||'Пол не указан',r.material||'Материал не указан',r.length||'Длина не указана'].join(' · '),rows:[]};groups.set(key,g)}
    g.rows.push(r)
  }
  return [...groups.values()].sort((a,b)=>compareRows(a.rows[0],b.rows[0])||a.title.localeCompare(b.title,'ru'))
}
export type FocusMetric='free'|'issued'|'daysLeft'|'retailIssued'|'wholesaleIssued'
export const metricLabels:Record<FocusMetric,string>={free:'Свободно',issued:'Выдано',daysLeft:'Дней запаса',retailIssued:'Розница',wholesaleIssued:'Опт'}
export const metricShort:Record<FocusMetric,string>={free:'Св.',issued:'Выд.',daysLeft:'Дн.',retailIssued:'Розн.',wholesaleIssued:'Опт'}
export const metricOrder:FocusMetric[]=['free','issued','daysLeft']
export const metricText=(r:Row,m:FocusMetric)=>fmt(r[m]??null,m==='daysLeft'?1:0)
export const colorTitle=(r:Row)=>r.color||'Без цвета'
export const sizeTitle=(r:Row)=>r.size||'Без размера'
export const variantState=(r:Row)=>r.free!==null&&r.free<0?'Резерв больше остатка':(labels[r.risk]||r.risk)+(r.forecastState==='insufficient'&&r.risk!=='insufficient'?' · мало данных для прогноза':r.forecastState==='history-gap'?' · история неполная':'')
export const forecastHint=(r:Row)=>r.forecastState==='history-gap'?'В выбранном периоде есть пробелы журнала. Прогноз не рассчитывается.':r.forecastState==='insufficient'?'Для оценки нужны 5 обычных розничных выдач в 3 дня и по 3 заказам. Сейчас: '+(r.regularRetailIssued??r.issued)+' шт., '+(r.regularRetailDays??r.issueDays)+' дн., '+(r.regularRetailOrders??0)+' зак.':r.forecastState==='estimated'?'Ориентир по обычным розничным выдачам; дни наличия товара не учтены.':r.forecastState==='empty'?'Свободного остатка нет.':'Нет данных для расчёта.'
export const tone=(r:Row)=>r.free!==null&&r.free<0?'negative':r.risk
export function groupColors(rows:Row[]){
  const groups=new Map<string|null,Row[]>()
  for(const row of rows){const items=groups.get(row.color)||[];items.push(row);groups.set(row.color,items)}
  return [...groups.values()].map(items=>({key:JSON.stringify(items[0].color),name:colorTitle(items[0]),rows:items.sort((a,b)=>sizeOrder(sizeTitle(a),sizeTitle(b))||compareRows(a,b))}))
    .sort((a,b)=>compareRows([...a.rows].sort(compareRows)[0],[...b.rows].sort(compareRows)[0])||a.name.localeCompare(b.name,'ru'))
}

export const coverageFilters:{key:Filter;title:string}[]=[
 {key:'all',title:'Все товары'},{key:'attention',title:'Риск дефицита'},{key:'zero',title:'Без свободного остатка'},
 {key:'idle',title:'Без движения за период'},{key:'aging-unknown',title:'История остатка не подтверждена'},
 {key:'check',title:'Нужно сверить'},{key:'ok',title:'Есть запас'},{key:'unknown',title:'Нет данных о спросе'},{key:'archived',title:'Архив'},
]
export function selectCoverageRows(rows:Row[],filter:Filter,query:string){
 const tokens=query.trim().toLocaleLowerCase('ru').split(/\s+/).filter(Boolean)
 return rows.filter(r=>matchesFilter(r,filter)&&tokens.every(t=>[r.product,r.color,r.size,r.gender,r.material,r.length].join(' ').toLocaleLowerCase('ru').includes(t)))
}
export type CoverageReportArgs={coverage:Coverage;filter:Filter;query:string;generatedAt?:string}
export function coverageReportData(args:CoverageReportArgs){
 const {coverage,filter,query}=args
 if(!coverage.ok||!Array.isArray(coverage.rows))throw Error('Нет полного снимка запасов')
 const rows=selectCoverageRows(coverage.rows,filter,query)
 const models=groupModels(rows)
 if(filter==='idle')models.sort((a,b)=>totalsFor(b.rows).idleCost-totalsFor(a.rows).idleCost||totalsFor(b.rows).idleQuantity-totalsFor(a.rows).idleQuantity||a.name.localeCompare(b.name,'ru'))
 const totals=totalsFor(rows)
 const subtitle=(coverage.source==='warehouse'?'Склад':'Бутик')+' · последние '+coverage.days+' дней: '+coverage.start+' — '+coverage.end
 const selection=(coverageFilters.find(f=>f.key===filter)?.title||filter)+(query.trim()?' · поиск: '+query.trim():'')
 const gaps=coverage.gaps
 const notes=[
 ...(coverage.days>=60?['Без движения: активный свободный остаток, последнее зарегистрированное движение до начала периода, его итог совпадает с текущим остатком, нет более поздних выдач или отправленных позиций, включая сегодня. Это консервативный сигнал, не возраст конкретной единицы и не доказательство отсутствия спроса. Стоимость (для администратора) по текущей себестоимости каталога; неизвестные цены не подменяются нулём. При непривязанных операциях и неполной истории статус не подтверждён.']:[]),
 'Общий отток включает розницу, опт и неизвестный канал; замены — часть этого оттока, не прибавляются повторно. Прогноз ориентируется только на обычные розничные выдачи, без опта и связанных замен.',
 'Остатки — на момент загрузки снимка. Выдачи — зарегистрированные отправки за вычетом отмен, не чистые продажи.',
 'Свободно по группе — сумма неотрицательных доступных остатков; нехватка резерва учитывается отдельно. Темп — обычные розничные выдачи / дни периода. Дни запаса рассчитываются при отсутствии выявленных пробелов и не менее 5 единиц, 3 дат и 3 заказов. При нулевом свободном остатке и зарегистрированном оттоке — 0 дней.',
 'История старых выдач, возвратов и обменов может быть неполной. '+(gaps?'Без журнала: '+gaps.unjournaledLines+'; частично отражены: '+(gaps.partiallyJournaledLines??0)+'; без канала: '+(gaps.unknownChannelDispatches??0)+'; выдачи без идентификатора: '+gaps.unidentifiedDispatches+'; остатки без идентификатора: '+gaps.unidentifiedStock+'.':''),
 ...(coverage.historyIncomplete?['Обнаружены пробелы в истории точки за период. Положительный прогноз не рассчитывается; нулевой остаток остаётся фактом.']:[]),
 ...(!coverage.reserveModel?['Учёт резервов не подтверждён; прогноз не рассчитывается.']:[]),
 ]
 return {rows,models,totals,subtitle,selection,notes,when:args.generatedAt||new Date().toISOString(),allCount:coverage.rows.length}
}
