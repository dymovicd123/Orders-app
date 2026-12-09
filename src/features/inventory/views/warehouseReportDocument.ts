import {profitGroups,profitGroupEvidence,profitExecutionName} from '../../../../shared/realized-profit.ts'
import {expenseGroupLabels} from '../../../../shared/automatic-profit.ts'
import {profitFields,profitPeriodNote} from '../../../../shared/business-profit.ts'
import type {ProfitClosing} from '../../../../shared/business-profit.ts'
import {performanceChannelLabel,marginBasisLabel,performanceNote,missingCostDescription,missingCostReasonLabel} from '../../../../shared/business-performance.ts'
import type {PerformanceSnapshot} from '../../../../shared/business-performance.ts'
import {modelTrends,trendChannelLabel,trendScopeLabel,trendNote,trendQualityText} from '../../../../shared/warehouse-model-trends.ts'
import type {TrendResponse,TrendChoice} from '../../../../shared/warehouse-model-trends.ts'
import {modelsWithoutSales,capitalAnalysis,capitalRiskLabels,capitalRiskDescriptions,capitalRiskOrder,capitalHistoryNote,capitalTurnover,turnoverNote} from '../../../../shared/warehouse-capital-analysis.ts'
import { coverageReportData, totalsFor, variantGroups, groupColors, sizeTitle, variantState, tone, fmt } from './stockCoverageReportData.ts'
import type { CoverageReportArgs, Row } from './stockCoverageReportData.ts'
import {
  AlignmentType,Document,Footer,HeadingLevel,Packer,Paragraph,Table,TableCell,TableRow,
  TextRun,WidthType,ShadingType,
} from 'docx'
import type {WarehouseCapitalRow,WarehouseCapitalSnapshot} from '../../../../shared/warehouse-capital-types.ts'
import type {
  WarehouseDemandResponse,WarehouseDemandRow,WarehouseReportChoice,WarehouseFinanceChoice,
} from './warehouseReportExcel.ts'
import {
  labelCategory,labelCharacteristic,labelScope,labelSource,labelSourceFilter,
  dateTimeRu,integerRu,moneyRu,percentRu,
} from './warehouseReportLocale.ts'

/** A print version of the *same hierarchy* as the two inventory pages:
 * period and filters -> key numbers -> rankings -> model -> execution -> exact variants.
 * The same filtered response powers the UI and the document; no arbitrary top-N limits.
 */
const palette={
  ink:'1B334A',blue:'27578A',green:'1C775E',muted:'64778A',white:'FFFFFF',
  paleBlue:'EDF4FB',paleGreen:'EAF5EF',pale:'F4F7FA',line:'DFE7EE',barEmpty:'CBD7E3',
}
const run=(value:string,opts?:{bold?:boolean;color?:string,size?:number})=>
  new TextRun({text:value,bold:opts?.bold,color:opts?.color||palette.ink,
    size:opts?.size||19,font:'Aptos'})
const paragraph=(value:string,opts?:{bold?:boolean;color?:string,size?:number,
  before?:number,after?:number})=>
  new Paragraph({children:[run(value,opts)],spacing:{
    before:opts?.before||0,after:opts?.after??75,
  }})
const heading=(value:string)=>new Paragraph({
  heading:HeadingLevel.HEADING_2,keepNext:true,
  children:[run(value,{bold:true,size:27})],
  spacing:{before:235,after:105},
})
const modelHeading=(value:string)=>new Paragraph({
  heading:HeadingLevel.HEADING_3,keepNext:true,
  children:[run(value,{bold:true,size:24,color:palette.blue})],
  spacing:{before:210,after:80},
})
const executionHeading=(value:string)=>new Paragraph({
  heading:HeadingLevel.HEADING_4,keepNext:true,
  children:[run(value,{bold:true,size:19})],
  spacing:{before:140,after:65},
})
type Line=Paragraph|Table
type Value=string|number
const inkCell=(lines:Paragraph[],fill:string,opts?:{width?:number}):TableCell=>
  new TableCell({
    shading:{type:ShadingType.CLEAR,fill,color:'auto'},
    margins:{top:118,bottom:118,left:130,right:130},
    width:opts?.width?{size:opts.width,type:WidthType.PERCENTAGE}:undefined,
    children:lines,
  })
function cell(value:Value,fill:string,bold=false,color=palette.ink,width?:number){
  return inkCell([paragraph(String(value),{bold,color,size:17,after:0})],fill,{width})
}
function table(headers:string[],records:Value[][],widths?:number[]):Table{
  if(headers.length<1||headers.length>6)throw Error('Слишком широкая таблица отчёта')
  const row=(values:Value[],i:number,head=false)=>new TableRow({
    cantSplit:true,
    tableHeader:head,
    children:values.map((v,j)=>cell(v,head?palette.ink:i%2?palette.white:palette.pale,
      head,head?palette.white:palette.ink,widths?.[j])),
  })
  return new Table({width:{size:100,type:WidthType.PERCENTAGE},
    rows:[row(headers,0,true),...records.map((v,i)=>row(v,i))]})
}
function metric(label:string,value:string,details:string,fill:string):TableCell{
  return inkCell([
    paragraph(label,{color:palette.muted,size:17,after:105}),
    paragraph(value,{bold:true,size:29,color:palette.ink,after:105}),
    paragraph(details,{color:palette.muted,size:16,after:0}),
  ],fill)
}
function metricGrid(items:{label:string;value:string;details:string;fill:string}[],columns=2):Table{
  const rows:TableRow[]=[]
  for(let i=0;i<items.length;i+=columns){
    const cells=items.slice(i,i+columns).map(x=>metric(x.label,x.value,x.details,x.fill))
    while(cells.length<columns)cells.push(metric('','','',palette.white))
    rows.push(new TableRow({cantSplit:true,children:cells}))
  }
  return new Table({width:{size:100,type:WidthType.PERCENTAGE},rows})
}
function sectionBanner(value:string,detail:string):Line[]{
  return [heading(value),paragraph(detail,{color:palette.muted,size:17,after:105})]
}
function banner(type:string,title:string,subtitle:string,when:string,filters:[string,string][]):Line[]{
  const mast=new Paragraph({spacing:{after:55},children:[
    run(type.toUpperCase(),{bold:true,color:palette.green,size:17}),
  ]})
  const main=new Paragraph({heading:HeadingLevel.HEADING_1,
    children:[run(title,{bold:true,color:palette.ink,size:39})],
    spacing:{before:50,after:90},keepNext:true})
  const sub=paragraph(subtitle,{color:palette.muted,size:19,after:135})
  const filterRows=filters.map(([key,value])=>[key,value])
  return [mast,main,sub,table(['Выборка','Значение'],
    [...filterRows,['Сформировано',dateTimeRu(when)]],[29,71])]
}
function document(children:Line[],subject:string){
  return new Document({
    creator:'Система заказов',title:subject,subject,
    styles:{default:{document:{run:{font:'Aptos',size:19,color:palette.ink},
      paragraph:{spacing:{after:70}}}}},
    sections:[{
      properties:{page:{margin:{top:760,right:760,bottom:790,left:760}}},
      footers:{default:new Footer({children:[new Paragraph({
        alignment:AlignmentType.RIGHT,
        children:[run('Система заказов  ·  '+subject,{size:14,color:palette.muted})],
      })]})},
      children,
    }],
  })
}
type DemandTotal={sold:number;net:number;returned:number;priced:number;revenue:number}
const emptyDemand=():DemandTotal=>({sold:0,net:0,returned:0,priced:0,revenue:0})
const addDemand=(v:DemandTotal,r:WarehouseDemandRow)=>{v.sold+=r.sold;v.net+=r.net;
  v.returned+=r.returned;v.priced+=r.pricedQuantity;v.revenue+=r.knownRevenue;return v}
const totalDemand=(rows:WarehouseDemandRow[])=>rows.reduce(addDemand,emptyDemand())
type Rank={name:string}&DemandTotal
function demandRank(rows:WarehouseDemandRow[],field:keyof WarehouseDemandRow):Rank[]{
  const map=new Map<string,DemandTotal>()
  for(const r of rows){
    const raw=String(r[field]||'')
    const name=field==='source'?labelSource(raw):field==='category'?labelCategory(raw):
      field==='product'?raw:labelCharacteristic(raw)
    const current=map.get(name)||emptyDemand()
    addDemand(current,r);map.set(name,current)
  }
  return [...map].map(([name,v])=>({name,...v}))
    .sort((a,b)=>b.net-a.net||b.sold-a.sold||a.name.localeCompare(b.name,'ru'))
}
function progress(value:number,max:number,blocks=11){
  const n=value>0&&max>0?Math.max(1,Math.round(value/max*blocks)):0
  return [
    run('▰'.repeat(n),{color:palette.green,size:15}),
    run('▱'.repeat(blocks-n),{color:palette.barEmpty,size:15}),
  ]
}
/** Same ranked visual language as the Statistics screen, not an Excel-style grid. */
function ranked(name:string,groups:Rank[],all:DemandTotal):Line[]{
  const lines:Line[]=[heading(name)]
  if(!groups.length){lines.push(paragraph('Нет данных за выбранный период.'));return lines}
  const maximum=Math.max(1,...groups.map(g=>Math.max(0,g.net)))
  const records=groups.map((g,i)=>new TableRow({cantSplit:true,children:[
    cell(String(i+1),i%2?palette.white:palette.pale,true,palette.blue,10),
    inkCell([
      paragraph(g.name,{bold:true,size:18,after:65}),
      new Paragraph({children:progress(Math.max(0,g.net),maximum),
        spacing:{after:0}}),
    ],i%2?palette.white:palette.pale,{width:56}),
    inkCell([
      paragraph(integerRu(g.net)+' шт. · '+percentRu(g.net,all.net),
        {bold:true,size:18,after:50}),
      paragraph(g.priced?'Средняя '+moneyRu(g.revenue/g.priced):
        'Цена неизвестна',{size:16,color:palette.muted,after:0}),
    ],i%2?palette.white:palette.pale,{width:34}),
  ]}))
  lines.push(new Table({width:{size:100,type:WidthType.PERCENTAGE},rows:records}))
  return lines
}
function groupBy<T>(rows:T[],key:(item:T)=>string):Map<string,T[]>{
  const result=new Map<string,T[]>()
  for(const r of rows){const name=key(r);const existing=result.get(name)||[];
    existing.push(r);result.set(name,existing)}
  return result
}
const demandExecution=(r:WarehouseDemandRow)=>[
  labelCharacteristic(r.material),labelCharacteristic(r.length),
  labelCharacteristic(r.gender),labelCategory(r.category),
].join(' · ')
function variantPrice(r:WarehouseDemandRow){
  if(!r.pricedQuantity)return {main:'Нет цены',detail:'Цена неизвестна'}
  const range=r.minPrice===null||r.maxPrice===null?'Диапазон неизвестен':
    r.minPrice===r.maxPrice?'Цена '+moneyRu(r.minPrice):
      moneyRu(r.minPrice)+'–'+moneyRu(r.maxPrice)
  return {
    main:moneyRu(r.knownRevenue/r.pricedQuantity),
    detail:range+' · с ценой '+integerRu(r.pricedQuantity)+' шт.'+
      (r.priceDiscrepancyQuantity>0?' · расхождений '+
        integerRu(r.priceDiscrepancyQuantity):''),
  }
}
function twoLineCell(main:string,detail:string,fill:string,width:number){
  return inkCell([
    paragraph(main,{bold:true,size:18,after:50}),
    paragraph(detail,{size:15,color:palette.muted,after:0}),
  ],fill,{width})
}
function demandVariantTable(rows:WarehouseDemandRow[]):Table{
  const headers=['Цвет / размер','Источник','Количество','Средняя цена']
  const header=new TableRow({tableHeader:true,cantSplit:true,children:
    headers.map((h,i)=>cell(h,palette.ink,true,palette.white,[27,16,23,34][i]))})
  const items=rows.map((r,i)=>{
    const fill=i%2?palette.white:palette.pale
    const price=variantPrice(r)
    return new TableRow({cantSplit:true,children:[
      twoLineCell(labelCharacteristic(r.color)+' · '+labelCharacteristic(r.size),
        labelCharacteristic(r.gender),fill,27),
      cell(labelSource(r.source),fill,false,palette.ink,16),
      twoLineCell(integerRu(r.net)+' шт. без возвратов',
        'Заказано '+integerRu(r.sold)+' · возвратов '+integerRu(r.returned),fill,23),
      twoLineCell(price.main,price.detail,fill,34),
    ]})
  })
  return new Table({width:{size:100,type:WidthType.PERCENTAGE},rows:[header,...items]})
}
function capitalVariantTable(rows:WarehouseCapitalRow[]):Table{
  const heads=['Цвет / размер','Место','Остатки','Себестоимость','Цена продажи']
  const widths=[25,12,21,21,21]
  const header=new TableRow({tableHeader:true,cantSplit:true,children:
    heads.map((h,i)=>cell(h,palette.ink,true,palette.white,widths[i]))})
  const items=rows.map((r,i)=>{
    const fill=i%2?palette.white:palette.pale
    return new TableRow({cantSplit:true,children:[
      twoLineCell(labelCharacteristic(r.color)+' · '+labelCharacteristic(r.size),r.history?capitalRiskLabels[r.history.state]+' · свободный капитал '+(r.costPrice===null?'не оценён':moneyRu(r.free*r.costPrice))+' · средний остаток (обе точки) '+(r.history.averageQuantity==null?'—':fmt(r.history.averageQuantity,1))+' · дней в наличии '+(r.history.availableDays??'—'):'',fill,25),
      cell(labelSource(r.source),fill,false,palette.ink,12),
      twoLineCell(integerRu(r.quantity)+' шт.',
        'Свободно '+integerRu(r.free)+' · резерв '+integerRu(r.reserved),fill,21),
      twoLineCell(r.costPrice===null?'Неизвестна':moneyRu(r.costPrice)+'/шт.',
        r.costPrice===null?'Цена не заполнена':'Всего '+moneyRu(r.costValue||0),fill,21),
      twoLineCell(r.salePrice===null?'Неизвестна':moneyRu(r.salePrice)+'/шт.',
        (r.salePrice===null?'Цена не заполнена':'Всего '+moneyRu(r.retailValue||0))+(r.wholesalePrice!=null?' · опт '+moneyRu(r.wholesalePrice)+'/шт.':' · опт не указан'),fill,21),
    ]})
  })
  return new Table({width:{size:100,type:WidthType.PERCENTAGE},rows:[header,...items]})
}
const demandChannelLabel=(channel?:string)=>channel==='retail'?'Розница':channel==='wholesale'?'Опт':'Все продажи'
export async function buildDemandStatisticsDocx(args:{
  demand:WarehouseDemandResponse;choice:WarehouseReportChoice;generatedAt?:string
}):Promise<Blob>{
  const {demand,choice}=args
  if(!demand.ok||demand.truncated||!Array.isArray(demand.rows))
    throw Error('Неполные данные нельзя включать в отчёт')
  if((demand.channel||'all')!==(choice.channel||'all'))throw Error('Канал отчёта не совпадает с загруженными данными')
  const rows=demand.rows.filter(r=>(choice.source==='all'||r.source===choice.source)&&
    (choice.category==='all'||r.category===choice.category))
  const all=totalDemand(rows)
  const when=args.generatedAt||new Date().toISOString()
  const lines:Line[]=[
    ...banner('Статистика товаров','Какие товары пользуются спросом',
      'Модели, цвета и размеры, которые выбирают покупатели.',when,[
        ['Период',choice.start+' — '+choice.end],
        ['Учитываем',labelScope(choice.scope)],
        ['Канал продаж',demandChannelLabel(choice.channel)],
        ['Источник',labelSource(choice.source)],
        ['Категория',labelCategory(choice.category)],
      ]),
    ...sectionBanner('Главное за выбранный период',
      choice.scope==='shipped'?'Полностью отправленные заказы':'Все оформленные заказы'),
    metricGrid([
      {label:choice.scope==='shipped'?'Отправлено товаров':'Заказано товаров',
        value:integerRu(all.sold)+' шт.',details:'',fill:palette.paleBlue},
      {label:'Без возвратов',value:integerRu(all.net)+' шт.',
        details:'Возвратов: '+integerRu(all.returned)+' шт.',fill:palette.paleGreen},
      {label:'Стоимость по ценам позиций',value:all.priced?moneyRu(all.revenue):'Нет данных',
        details:'Цена известна для '+integerRu(all.priced)+' из '+integerRu(all.net)+' шт.',
        fill:palette.pale},
      {label:'Средняя цена товара',value:all.priced?moneyRu(all.revenue/all.priced):'Нет данных',
        details:'По товарам с известной ценой',fill:palette.pale},
    ]),
    ...sectionBanner('Что чаще всего заказывают',
      'Рейтинг каждой характеристики за выбранный период.'),
  ]
  // Preserve the exact hierarchy visible in the Statistics page.
  lines.push(...ranked('Модели',demandRank(rows,'product'),all))
  lines.push(...ranked('Цвета',demandRank(rows,'color'),all))
  lines.push(...ranked('Размеры',demandRank(rows,'size'),all))
  lines.push(...sectionBanner('Другие характеристики товаров',''))
  for(const [name,field] of [
    ['Материалы','material'],['Длина','length'],['Пол','gender'],
  ] as const)lines.push(...ranked(name,demandRank(rows,field),all))
 lines.push(...sectionBanner('Подробности по моделям',
    'Для каждой модели — исполнения и все точные варианты.'))
  const byModel=groupBy(rows,r=>r.product)
  for(const model of demandRank(rows,'product')){
    const variants=byModel.get(model.name)||[]
    lines.push(modelHeading(model.name))
    lines.push(paragraph(
      integerRu(model.net)+' шт. · '+percentRu(model.net,all.net)+' спроса'+
      ' · возвратов '+integerRu(model.returned)+
      ' · средняя цена '+(model.priced?moneyRu(model.revenue/model.priced):'неизвестна'),
      {size:18,color:palette.muted,after:105}))
    const executions=groupBy(variants,demandExecution)
    for(const [execution,items] of executions){
      const sum=totalDemand(items)
      lines.push(executionHeading(execution))
      lines.push(paragraph(integerRu(sum.net)+' шт. без возвратов · '+
        (sum.priced?'средняя цена '+moneyRu(sum.revenue/sum.priced):
          'цена неизвестна'),{color:palette.muted,size:17,after:85}))
      lines.push(demandVariantTable([...items].sort((a,b)=>b.net-a.net||
        a.color.localeCompare(b.color,'ru')||a.size.localeCompare(b.size,'ru'))))
    }
  }
  if(!byModel.size)lines.push(paragraph('Данных за выбранный период нет.'))
  return Packer.toBlob(document(lines,'Статистика спроса'))
}
type CapitalTotal={
  quantity:number;reserved:number;free:number;cost:number;sale:number;
  freeCost:number;reservedCost:number;freeSale:number;reservedSale:number;
  costQty:number;saleQty:number;
}
const emptyCapital=():CapitalTotal=>({quantity:0,reserved:0,free:0,cost:0,sale:0,
  freeCost:0,reservedCost:0,freeSale:0,reservedSale:0,costQty:0,saleQty:0})
function capitalTotal(rows:WarehouseCapitalRow[]):CapitalTotal{
  return rows.reduce((s,r)=>{
    s.quantity+=r.quantity;s.reserved+=r.reserved;s.free+=r.free
    if(r.costPrice!==null){s.costQty+=r.quantity;s.cost+=r.costValue||0;
      s.freeCost+=r.free*r.costPrice;s.reservedCost+=r.reserved*r.costPrice}
    if(r.salePrice!==null){s.saleQty+=r.quantity;s.sale+=r.retailValue||0;
      s.freeSale+=r.free*r.salePrice;s.reservedSale+=r.reserved*r.salePrice}
    return s
  },emptyCapital())
}
function capitalRank(rows:WarehouseCapitalRow[]){
  return [...groupBy(rows,r=>r.product)].map(([name,items])=>({
    name,items,totals:capitalTotal(items),
  })).sort((a,b)=>b.totals.cost-a.totals.cost||
    b.totals.quantity-a.totals.quantity||a.name.localeCompare(b.name,'ru'))
}
const capitalExecution=(r:WarehouseCapitalRow)=>[
  labelCharacteristic(r.material),labelCharacteristic(r.length),
  labelCharacteristic(r.gender),labelCategory(r.category),
].join(' · ')
/** Same order and concepts as the simplified capital page; all rows are retained. */
export async function buildWarehouseCapitalDocx(args:{
  capital:WarehouseCapitalSnapshot;choice:WarehouseFinanceChoice;generatedAt?:string
}):Promise<Blob>{
  const {capital,choice}=args
  if(!capital.ok||!Array.isArray(capital.rows))throw Error('Нет полного снимка остатков')
  const rows=capital.rows.filter(r=>(choice.source==='all'||r.source===choice.source)&&
    (choice.category==='all'||r.category===choice.category))
  const totals=capitalTotal(rows)
  const analysis=capitalAnalysis(rows)
  const models=capitalRank(rows)
  const when=args.generatedAt||new Date().toISOString()
  const lines:Line[]=[
    ...banner('Склад · Финансы','Стоимость товарных запасов',
      'Сколько товаров находится в наличии и какова их стоимость.',when,[
        ['Данные на',dateTimeRu(capital.capturedAt)],
        ['Источник',labelSourceFilter(choice.source)],
        ['Категория',labelCategory(choice.category)],
      ]),
    ...sectionBanner('Главное о запасах','Всего, свободно и в резерве.'),
    metricGrid([
      {label:'Товаров в наличии',value:integerRu(totals.quantity)+' шт.',
        details:'Свободно '+integerRu(totals.free)+' · в резерве '+
          integerRu(totals.reserved),fill:palette.pale},
      {label:'Себестоимость · известная часть',
        value:totals.costQty?moneyRu(totals.cost):'Не оценена',
        details:'Свободно '+moneyRu(totals.freeCost)+' · резерв '+
          moneyRu(totals.reservedCost),fill:palette.paleGreen},
      {label:'Продажная стоимость · известная часть',
        value:totals.saleQty?moneyRu(totals.sale):'Не оценена',
        details:'Свободно '+moneyRu(totals.freeSale)+' · резерв '+
          moneyRu(totals.reservedSale),fill:palette.paleBlue},
    ],3),
    heading('Насколько известны цены'),
    table(['Показатель','Есть цена','Всего','Доля'],[
      ['Себестоимость',integerRu(totals.costQty),integerRu(totals.quantity),
        percentRu(totals.costQty,totals.quantity)],
      ['Цена продажи',integerRu(totals.saleQty),integerRu(totals.quantity),
        percentRu(totals.saleQty,totals.quantity)],
    ],[35,22,21,22]),
  ]
  if(choice.source==='all'){
    const places=[['Склад','warehouse'],['Бутик','boutique']] as const
    lines.push(heading('Где находится товар'))
    lines.push(table(['Место','Количество','Доля'],places.map(([name,source])=>{
      const n=rows.filter(r=>r.source===source).reduce((x,r)=>x+r.quantity,0)
      return [name,integerRu(n)+' шт.',percentRu(n,totals.quantity)]
    }),[48,26,26]))
  }
  if(capital.historyPeriod){
    lines.push(...sectionBanner('Замороженные средства и капитал',capital.historyPeriod.days+' дней · склад и бутик'),paragraph('Потенциальная оптовая выручка: '+(analysis.wholesaleQty?moneyRu(analysis.wholesaleValue):'не оценена')+' — альтернативный сценарий, не прибавляется к розничной.'),table(['Состояние','Свободно, шт.','С себестоимостью, шт.','Стоимость, ₸'],capitalRiskOrder.map(state=>{const g=analysis.groups[state];return [capitalRiskLabels[state]+' — '+capitalRiskDescriptions[state],integerRu(g.quantity),integerRu(g.priced),g.priced?moneyRu(g.cost):'Не оценена']}),[43,17,17,23]),paragraph(capitalHistoryNote,{size:16,color:palette.muted,after:100}))
    lines.push(heading('Модели с запасами, которые давно не выдавались'))
    const idleModels=models.map(m=>({name:m.name,analysis:capitalAnalysis(m.items)})).filter(m=>m.analysis.idle.quantity>0).sort((a,b)=>b.analysis.idle.cost-a.analysis.idle.cost)
    if(idleModels.length)lines.push(table(['Модель','Свободно, шт.','Стоимость'],idleModels.map(m=>[m.name,integerRu(m.analysis.idle.quantity),m.analysis.idle.priced?moneyRu(m.analysis.idle.cost):'Не оценена']),[52,20,28]))
    else lines.push(paragraph('Подтверждённых запасов без выдач нет.'))
    if(capital.modelSalesQuality){lines.push(heading('Модели без заказов по доступной истории'),table(['Модель','Свободно, шт.','Стоимость','Длительное наличие, шт.'],modelsWithoutSales(rows).map(m=>[m.name,integerRu(m.quantity),m.priced?moneyRu(m.cost):'—',integerRu(m.agedQuantity)]),[40,20,24,16]),paragraph('Часть истории может отражать текущий состав заказов. Длительное наличие требует подтверждённой складской истории.'))}
  }
  if(capital.turnover&&choice.source==='all'){
    const t=capitalTurnover(capital.turnover,choice.category),d=(v:number|null)=>v===null?'—':fmt(v,2)
    lines.push(...sectionBanner('Оборачиваемость в штуках','Склад и бутик · подтверждённая часть'),paragraph('Подтверждено '+t.verified+' из '+t.variants+' вариантов. Распродано: '+t.depleted+'. Коэффициент подтверждённой части: '+d(t.ratio)+'.'),table(['Модель','Подтв. / всего','Средний остаток','Выдано','Оборотов'],t.models.map(r=>[r.name,r.verified+' / '+r.variants,d(r.verified?r.average:null),d(r.verified?r.issued:null),d(r.ratio)]),[40,16,16,14,14]),paragraph(turnoverNote,{size:16,color:palette.muted,after:100}))
  }
  lines.push(heading('Стоимость по моделям'))
  if(models.length){
    const max=Math.max(1,...models.map(m=>m.totals.cost))
    const rankedRows=models.map((m,i)=>new TableRow({cantSplit:true,children:[
      cell(String(i+1),i%2?palette.white:palette.pale,true,palette.blue,10),
      inkCell([
        paragraph(m.name,{bold:true,size:18,after:60}),
        new Paragraph({children:progress(m.totals.cost,max),
          spacing:{after:0}}),
      ],i%2?palette.white:palette.pale,{width:53}),
      inkCell([
        paragraph(m.totals.costQty?moneyRu(m.totals.cost):'Не оценено',
          {bold:true,size:18,after:45}),
        paragraph(integerRu(m.totals.quantity)+' шт. · по цене продажи '+
          (m.totals.saleQty?moneyRu(m.totals.sale):'не оценено'),
          {color:palette.muted,size:15,after:0}),
      ],i%2?palette.white:palette.pale,{width:37}),
    ]}))
    lines.push(new Table({width:{size:100,type:WidthType.PERCENTAGE},rows:rankedRows}))
  }
  lines.push(...sectionBanner('Подробности по моделям',
    'Все исполнения, цвета и размеры с фактическими остатками и ценами.'))
  for(const model of models){
    lines.push(modelHeading(model.name))
    lines.push(paragraph(integerRu(model.totals.quantity)+' шт. · свободно '+
      integerRu(model.totals.free)+' · резерв '+integerRu(model.totals.reserved)+
      ' · себестоимость '+(model.totals.costQty?moneyRu(model.totals.cost):'неизвестна')+
      ' · цена продажи '+(model.totals.saleQty?moneyRu(model.totals.sale):'неизвестна'),
    {size:18,color:palette.muted,after:110}))
    const executions=groupBy(model.items,capitalExecution)
    for(const [name,items] of executions){
      const sum=capitalTotal(items)
      lines.push(executionHeading(name))
      lines.push(paragraph(integerRu(sum.quantity)+' шт. · себестоимость '+
        (sum.costQty?moneyRu(sum.cost):'неизвестна')+
        ' · продажная стоимость '+(sum.saleQty?moneyRu(sum.sale):'неизвестна'),
        {color:palette.muted,size:17,after:85}))
      lines.push(capitalVariantTable([...items].sort((a,b)=>
        a.color.localeCompare(b.color,'ru')||a.size.localeCompare(b.size,'ru'))))
    }
  }
  if(!models.length)lines.push(paragraph('Положительных остатков по выбранной категории нет.'))
  return Packer.toBlob(document(lines,'Стоимость запасов'))
}

const stockQty=(n:number|null)=>n===null?'—':fmt(n)+' шт.'
const stockDays=(n:number|null)=>n===null?'—':fmt(n,1)+' дн.'
const stockTotalsText=(rows:Row[])=>{
 const t=totalsFor(rows)
 return (t.partial?'Свободно учтено: ':'Свободно: ')+stockQty(t.free)+' · Выдано: '+stockQty(t.issued)+' · Розница: '+t.retail+' · Опт: '+t.wholesale+' · Из них замены: '+t.replacements+' · Канал неизвестен: '+t.unknownChannel+' · Нехватка резерва: '+t.shortage+' шт.'+' · С риском: '+t.risk+' · Без свободных: '+t.zero+(t.checks?' · На сверку: '+t.checks:'')
}
function coverageTile(r:Row):TableCell{
 const state=tone(r)
 const fill=['empty','negative'].includes(state)?'FFF0EC':state==='low'?'FFF5E2':state==='check'?'F5EFFB':state==='ok'?palette.paleGreen:palette.pale
 const color=['empty','negative'].includes(state)?'A83A2C':state==='low'?'865B17':state==='check'?'705092':palette.ink
 return inkCell([
  paragraph('Размер: '+sizeTitle(r),{bold:true,size:19,after:50}),
  paragraph('Свободно: '+stockQty(r.free),{bold:true,size:22,color,after:55}),
  paragraph('Выдано: '+stockQty(r.issued)+' · Дни: '+(r.daysLeft===null&&r.indicativeDays!=null?'≈ '+stockDays(r.indicativeDays):stockDays(r.daysLeft)),{size:16,after:45}),
  paragraph('Остаток: '+fmt(r.physical)+' · Резерв: '+fmt(r.reserved),{size:16,after:40}),
  paragraph('Розница: '+fmt(r.retailIssued??null)+' · Опт: '+fmt(r.wholesaleIssued??null)+' · Замены: '+fmt(r.replacementIssued??null),{size:16,after:40}),
  paragraph('Скорость: '+fmt(r.rate,2)+' шт./день (обычная розница)',{size:16,after:40}),
  ...(r.forecastAvailableDays!=null?[paragraph('Окно: '+r.forecastDays+' дн. · в наличии: '+r.forecastAvailableDays+' дн. · выдачи: '+(r.forecastIssued??'—'),{size:15,after:40})]:[]),
  paragraph(variantState(r)+(r.active?'':' · Архивный'),{size:15,color,after:0}),
 ],fill,{width:25})
}
function coverageTileTable(rows:Row[]){
 const lines:TableRow[]=[]
 for(let i=0;i<rows.length;i+=4){
   const children=rows.slice(i,i+4).map(coverageTile)
   while(children.length<4)children.push(inkCell([paragraph('',{after:0})],palette.white,{width:25}))
   lines.push(new TableRow({cantSplit:true,children}))
 }
 return new Table({width:{size:100,type:WidthType.PERCENTAGE},rows:lines})
}
export async function buildStockCoverageDocx(args:CoverageReportArgs):Promise<Blob>{
 const d=coverageReportData(args),{rows,models,totals}=d
 const lines:Line[]=[
  ...banner('Склад · Статистика','Запасы и дефицит','Текущие остатки и ориентировочный прогноз по зарегистрированным выдачам.',d.when,[
    ['Точка',args.coverage.source==='warehouse'?'Склад':'Бутик'],
    ['Период выдач',args.coverage.days+' дней · '+args.coverage.start+' — '+args.coverage.end],
    ['Выборка',d.selection],['Охват',rows.length+' из '+d.allCount+' вариантов'],
  ]),
  ...sectionBanner('Главное о запасах','Показатели относятся к выбранным моделям и вариантам.'),
  metricGrid([
    {label:'Модели и варианты',value:models.length+' / '+rows.length,details:'В выбранной группе',fill:palette.paleBlue},
    {label:'Варианты с риском',value:String(totals.risk),details:'Без свободных: '+totals.zero,fill:'FFF0EC'},
    {label:'Свободно учтено',value:stockQty(totals.free),details:'Нехватка резерва: '+totals.shortage+' шт.',fill:palette.paleGreen},
    {label:'Выдано за период',value:stockQty(totals.issued),details:'Розница '+totals.retail+' · Опт '+totals.wholesale+' · Замены '+totals.replacements+' · Неизвестно '+totals.unknownChannel,fill:palette.paleBlue},
  ]),
  heading('Как читать прогноз'),
  ...d.notes.map(note=>paragraph(note,{color:palette.muted,size:17,after:90})),
  ...sectionBanner('Все модели','Сначала модели с риском дефицита. Нехватка резерва не уменьшает свободный запас других размеров.'),
 ]
 if(models.length){
  lines.push(table(['Модель','Свободно учтено','Выдано','Нехватка резерва','С риском / без свободных','Запас, оценка дн.'],
   models.map(m=>{const t=totalsFor(m.rows);return [m.name,stockQty(t.free),stockQty(t.issued),t.shortage,t.risk+' / '+t.zero,t.observedCoverage===null?'—':fmt(t.observedCoverage,1)]}),[29,13,12,14,17,15]))
 }
  if(args.coverage.modelDemand)lines.push(...sectionBanner('Спрос моделей','По розничным заказам всей модели за период, независимо от отправки'),table(['Модель','Заказано','В день','Свободно','Дней запаса','Сигнал / данные'],d.modelForecasts.map(m=>[m.name,stockQty(m.forecast?.ordered??null),fmt(m.forecast?.rate??null,1),stockQty(m.forecast?.free??null),fmt(m.forecast?.daysLeft??null,1),(m.forecast?.hot?'Хит заканчивается · ':'')+(m.forecast?.complete?'История заказов':'Неполные данные')]),[29,13,12,13,14,19]))
 lines.push(...sectionBanner('Подробности по моделям','Все исполнения, цвета и размеры выборки. Каждый размер содержит остаток, резерв, выдачи, скорость и дни запаса.'))
 for(const m of models){
   lines.push(modelHeading(m.name),paragraph(stockTotalsText(m.rows),{size:18,color:palette.muted,after:100}))
   for(const g of variantGroups(m.rows)){
     lines.push(executionHeading(g.title),paragraph(stockTotalsText(g.rows),{size:16,color:palette.muted,after:75}))
     for(const c of groupColors(g.rows)){
       lines.push(new Paragraph({keepNext:true,children:[run(c.name,{bold:true,size:19})],spacing:{before:95,after:45}}))
       lines.push(paragraph(stockTotalsText(c.rows),{size:15,color:palette.muted,after:55}))
       lines.push(coverageTileTable(c.rows))
     }
   }
 }
 if(!models.length)lines.push(paragraph('Нет вариантов по выбранным фильтрам.'))
 return Packer.toBlob(document(lines,'Запасы и дефицит'))
}

export async function buildModelTrendsDocx(args:{data:TrendResponse;choice:TrendChoice}):Promise<Blob>{
 const {data,choice}=args,a=modelTrends(data,choice)
 const lines:Line[]=[...banner('Склад · Статистика','Динамика моделей',data.comparison==='calendar'?'Сравнение календарных месяцев':'Два равных завершённых периода',new Date().toISOString(),[['Предыдущий',data.previous.start+' — '+data.previous.end],['Текущий',data.current.start+' — '+data.current.end],['Канал',trendChannelLabel(data.channel)],['Показатель',trendScopeLabel(data.scope)],['Источник',labelSourceFilter(choice.source)],['Категория',labelCategory(choice.category)]]),
 ...sectionBanner('Общие показатели','Первоначально заказанные товары и текущая сумма продаж.'),
 table(['Показатель','Предыдущий','Текущий'],[['Заказано товаров',integerRu(a.previous.sold),integerRu(a.current.sold)],['Из них по текущему составу',integerRu(a.previous.fallback),integerRu(a.current.fallback)],['Возвраты',integerRu(a.previous.returned),integerRu(a.current.returned)],['Товаров с распределённой суммой',integerRu(a.previous.priced),integerRu(a.current.priced)],[choice.source==='all'&&choice.category==='all'?'Сумма продаж':'Стоимость выбранных товаров',a.previous.moneyKnown?moneyRu(a.previous.revenue):'—',a.current.moneyKnown?moneyRu(a.current.revenue):'—'],['Не распределено по моделям',moneyRu(a.previous.unallocated),moneyRu(a.current.unallocated)],['Изменение, шт.','—',integerRu(a.delta)],['Изменение, %','—',a.percent===null?'—':fmt(a.percent,1)+'%']],[45,27,28]),
 heading('Все модели'),
 table(['Модель','Было, шт.','Стало, шт.','Изменение, шт.','Изменение, %','Продажи были / стали'],a.models.map(m=>[m.name,integerRu(m.previous.sold),integerRu(m.current.sold),integerRu(m.delta),m.percent===null?'—':fmt(m.percent,1)+'%',(m.previous.moneyKnown?moneyRu(m.previous.revenue):'—')+' / '+(m.current.moneyKnown?moneyRu(m.current.revenue):'—')]),[30,12,12,13,13,20]),
 paragraph('Предыдущий: '+trendQualityText(data.previousQuality)),paragraph('Текущий: '+trendQualityText(data.currentQuality)),paragraph(trendNote,{size:16,color:palette.muted,after:90})]
 return Packer.toBlob(document(lines,'Динамика моделей'))
}

export async function buildBusinessPerformanceDocx(data:PerformanceSnapshot,mode:'summary'|'models'|'all'='all'):Promise<Blob>{
 const v=(n:number|null)=>n===null?'—':moneyRu(n),p=(n:number|null)=>n===null?'—':fmt(n,1)+'%'
 const detail=data.variants||[],channels=profitGroups(detail,r=>r.channel,r=>performanceChannelLabel(r.channel)),models=profitGroups(detail,r=>r.modelKey,r=>r.name)
 const missingLines:Line[]=data.missingCostItems?.length?[heading('Позиции без себестоимости'),table(['Заказ / позиция','Товар / исполнение','Канал','Шт.','Продажи','Причина'],data.missingCostItems.map(r=>[String(r.orderId)+' / '+String(r.itemId),missingCostDescription(r),performanceChannelLabel(r.channel),integerRu(r.quantity),v(r.revenue),missingCostReasonLabel(r.reason)]),[15,34,11,8,13,19])]:[]
 if(mode==='models'){
  const lines:Line[]=[...banner('Склад','Прибыльность моделей',data.basis==='order'?'Товары по заказам':'Реализованные товары',new Date().toISOString(),[['Период',data.startDate+' — '+data.endDate],['Канал',performanceChannelLabel(data.channel)]]),
   table(['Модель','Шт.','Выручка','Известная себестоимость','Известная прибыль','Маржа'],models.map(g=>{const e=profitGroupEvidence(g);return [g.name+(e.partial?' *':''),integerRu(g.quantity),v(g.revenue),v(e.cost),v(e.profit),p(e.covered>0&&e.profit!==null?e.profit/e.covered*100:null)]}),[26,10,17,17,18,12]),paragraph('* Неполный расчёт. Известная прибыль относится только к позициям с себестоимостью.'),
   heading('Варианты'),
   table(['Модель / вариант','Канал / метод','Шт.','Выручка','Себестоимость','Прибыль / маржа'],detail.map(r=>[r.name+' · '+profitExecutionName(r)+' · '+(r.color||'Не указано')+' · '+(r.size||'Не указано'),performanceChannelLabel(r.channel)+' · '+marginBasisLabel(r.basis),integerRu(r.quantity),v(r.revenue),v(r.cost),v(r.profit)+' / '+p(r.margin)]),[32,18,8,14,14,14]),
   ...missingLines,
   paragraph('Заказов без полной истории: '+data.unallocatedOrders+'; без себестоимости: '+data.unknownQuantity+'; архивных: '+data.retainedOrders+'.')]
  return Packer.toBlob(document(lines,'Прибыльность моделей'))
 }
 const lines:Line[]=[...banner('Финансы','Прибыльность и расходы',data.realization?'Реализация и возвраты':data.basis==='shipment'?'Продажи по дате полной отправки':'Продажи по дате оформления',new Date().toISOString(),[['Период',data.startDate+' — '+data.endDate],['Канал',performanceChannelLabel(data.channel)]]),
 ...(data.automaticProfit?[
 ...sectionBanner('Расчёт прибыли','По данным системы'),
 table(['Показатель','Сумма, ₸'],[['Продажи',v(data.orderRevenue)],['Известная себестоимость',v(data.automaticProfit.knownCost)],['Валовая прибыль по учтённым продажам',v(data.automaticProfit.gross)],...data.automaticProfit.expenseGroups.map(r=>[expenseGroupLabels[r.group],v(r.amount)]),['Учтённые расходы',v(data.automaticProfit.expenseTotal)],['Расчётная чистая прибыль',v(data.automaticProfit.net)],['Прибыль по учтённым данным (не окончательная)',v(data.automaticProfit.result)],['Продажи без себестоимости',v(data.automaticProfit.missingRevenue)],...(data.orderCohort?[[ 'Денежные возвраты (справочно)',v(data.orderCohort.cashRefunds)],['Закупка запасов (отдельно)',v(data.automaticProfit.stockPurchases??0)],['Фактические комиссии ДДС (не повторно)',v(data.automaticProfit.commissionDeferred??0)]]:[]),...(data.automaticProfit.fees?[['Налог 3% · расчёт',v(data.automaticProfit.fees.tax)],['Комиссия по известным ставкам',v(data.automaticProfit.fees.commission)],['Оплаты без ставки',v(data.automaticProfit.fees.unknownPaymentAmount)]]:[]),...(data.automaticProfit.advertising?[
 ['Таргет · в расчёте',v(data.automaticProfit.advertising.includedKzt)],['Таргет · источник',data.automaticProfit.advertising.source==='target'?'Таргет':data.automaticProfit.advertising.source==='dds'?'ДДС':'Нет данных'],['По Таргету',v(data.automaticProfit.advertising.targetKzt)],['По ДДС · таргет',v(data.automaticProfit.advertising.ddsKzt)],['Разница (Таргет − ДДС)',v(data.automaticProfit.advertising.differenceKzt)]
 ]:[])],[64,36]),
 ...data.automaticProfit.issues.map(msg=>paragraph(msg,{size:16,color:palette.muted,after:70})),
 heading('Статьи расходов'),
 table(['Категория','Статья','Сумма','В расчёте'],data.automaticProfit.expenseLines.map(r=>[r.category,r.article,v(r.amount),r.included?'Да':'Нет']),[28,36,22,14])
 ]:[]),
 ...(data.revenueBridge?[...sectionBanner('Сверка продаж','Первоначальные суммы и подтверждённые изменения'),table(['Показатель','Значение'],[['Первоначальная сумма (известная часть)',v(data.revenueBridge.originalKnown)],['Текущая сумма заказов',v(data.orderRevenue)],['Уменьшение заказов при возвратах (известно)',v(data.revenueBridge.cohortReturnReduction)],['Изменение при обменах (известно)',v(data.revenueBridge.cohortExchangeDelta)],['Прочие изменения / расхождения',v(data.revenueBridge.unexplainedDelta)],['Сошлось по истории заказов',data.revenueBridge.matchedOrders+' / '+data.revenueBridge.orderCount],['Текущая стоимость без полной сверки',v(data.revenueBridge.unreconciledCurrentRevenue+data.retainedRevenue)],['Уменьшение стоимости по датам возвратов',v(data.revenueBridge.periodReturnReduction)+' · '+data.revenueBridge.periodReturnKnownCount+'/'+data.revenueBridge.periodReturnCount],['Изменение стоимости по датам обменов',v(data.revenueBridge.periodExchangeDelta)+' · '+data.revenueBridge.periodExchangeKnownCount+'/'+data.revenueBridge.periodExchangeCount]],[63,37]),paragraph('Возвраты заказов периода после его окончания (известно): '+v(data.revenueBridge.cohortLaterReturnReduction??0)+'; обмены: '+v(data.revenueBridge.cohortLaterExchangeDelta??0)+'.'),paragraph('Справочная сверка: текущая стоимость заказов не уменьшается повторно.')]:[]),
 ...(data.revenueBridge?.reviewOrders?.length?[heading('Заказы для сверки'),table(['Заказ №','Первоначально','По истории','Сейчас','Причина'],data.revenueBridge.reviewOrders.map(r=>[String(r.orderId),v(r.original),v(r.expected),v(r.current),r.reason==='amount_mismatch'?'Изменение суммы не объяснено операциями':r.reason==='original_unknown'?'Нет первоначальной суммы':'Не подтверждена операция']),[12,20,20,20,28])]:[]),
 ...(data.revenueBridge?.periodUnknownReturns?.length?[heading('Возвраты без подтверждённого изменения суммы заказа'),table(['Возврат №','Заказ №','Дата','Возвращено денег'],data.revenueBridge.periodUnknownReturns.map(r=>[String(r.id),String(r.orderId),r.date,v(r.refund)]),[20,20,25,35])]:[]),
 ...sectionBanner('Валовая прибыль','Сохранённая и оценочная себестоимость.'),
 table(['Показатель','Количество','Продажи','Себестоимость','Прибыль','Маржа'],data.realization?[
 ['Чистая выручка',integerRu(data.orderCount),v(data.orderRevenue),'—','—','—'],...channels.map(g=>[g.name,integerRu(g.quantity),v(g.revenue),v(g.cost),v(g.profit),p(g.margin)]),['Уменьшение выручки при возвратах и обменах','—',v(data.realization.returnsAmount),'—','—','—'],['Возвращено себестоимости в запас','—','—',v(data.realization.restoredCost),'—','—']
 ]:[
 [data.basis==='order'?'Продажи по заказам':'Отправленные заказы',integerRu(data.orderCount),v(data.orderRevenue),'—','—','—'],
 ...(data.channelSales||[]).map(c=>{const e=profitGroupEvidence(channels.find(g=>g.key===c.channel),c.revenue);return [performanceChannelLabel(c.channel)+(e.partial?' · известная прибыль':''),integerRu(c.orders),v(c.revenue),v(e.cost),v(e.profit),p(e.margin)]}),
 ['Не распределено, включая архив',integerRu(data.unallocatedOrders),v(data.unallocatedRevenue),'—','—','—'],
 ['Архив, все статусы',integerRu(data.retainedOrders),v(data.retainedRevenue),'—','—','—'],
 ['Без себестоимости',integerRu(data.unknownQuantity),v(data.unknownRevenue),'—','—','—'],
 ...([['Опт · подтверждённая часть',data.historical],...(data.retailHistorical?[['Розница · себестоимость при выдаче',data.retailHistorical] as const]:[]),['Розница · оценка',data.estimated]] as const).map(([label,r])=>[label,integerRu(r.quantity),r.quantity?v(r.revenue):'—',r.quantity?v(r.cost):'—',r.quantity?v(r.profit):'—',p(r.margin)])],[28,12,17,17,16,10]),
 ...(mode==='all'?[heading('Прибыльность моделей'),
 table(['Модель','Канал / метод','Шт.','Продажи','Себестоимость','Прибыль / маржа'],data.models.map(r=>[r.name,performanceChannelLabel(r.channel)+' · '+marginBasisLabel(r.basis),integerRu(r.quantity),v(r.revenue),v(r.cost),v(r.profit)+' / '+p(r.margin)]),[20,24,8,15,15,18])]:[]),
 ...missingLines,
 ...sectionBanner('Расходы всей компании','ДДС, цех и рекламный бюджет.'),
 table(['Категория ДДС','Статья','Расход'],data.expenses.dds.map(r=>[r.category,r.article,v(r.amount)]),[36,39,25]),
 paragraph('Цех: начислено за работу '+v(data.expenses.workshop.charged)+'; выплачено за вычетом отмен '+v(data.expenses.workshop.paid)+'; записей готовности без цены: '+data.expenses.workshop.unpriced+'.'),
 ...data.expenses.target.map(r=>paragraph('Бюджет рекламы · '+(r.type==='messages'?'Розница · обычный таргет':r.type==='traffic'?'Розница · переход':r.type==='wholesale'?'Оптовка':r.type)+': '+(r.kztMinor===null?'—':v(r.kztMinor/100))+(r.usdMinor===null?'':' · '+fmt(r.usdMinor/100,2)+' USD')+'; дней с заполненным бюджетом в тенге: '+r.days+'.')),
 paragraph(performanceNote,{size:16,color:palette.muted,after:100})]
 return Packer.toBlob(document(lines,'Прибыльность и расходы'))
}

export async function buildProfitClosingDocx(args:{startDate:string;endDate:string;closing:ProfitClosing}):Promise<Blob>{
 const {startDate,endDate,closing:c}=args,m=(n:number)=>moneyRu(n/100)
 const lines:Line[]=[...banner('Финансы','Чистая прибыль компании','Подтверждённая версия '+c.revision,c.createdAt,[['Период',startDate+' — '+endDate],['Версия',String(c.revision)]]),
 table(['Показатель','Сумма, ₸'],[...profitFields.map(f=>[f.name,m(c.amounts[f.key])]),['Валовая прибыль',m(c.result.gross)],['Операционная прибыль',m(c.result.operating)],['До налогов',m(c.result.beforeTax)],['Чистая прибыль',m(c.result.net)],['Рентабельность',c.result.margin===null?'—':fmt(c.result.margin,2)+'%']],[65,35]),
 heading('Основание расчёта'),paragraph(c.note),paragraph('Администратор ID '+c.actorId+' · '+c.createdAt),paragraph(profitPeriodNote,{size:16,color:palette.muted,after:100})]
 return Packer.toBlob(document(lines,'Чистая прибыль компании'))
}
