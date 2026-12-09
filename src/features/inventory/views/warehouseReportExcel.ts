import {profitGroups,profitGroupEvidence,profitExecutionName} from '../../../../shared/realized-profit.ts'
import {expenseGroupLabels} from '../../../../shared/automatic-profit.ts'
import {profitFields,profitPeriodNote} from '../../../../shared/business-profit.ts'
import type {ProfitClosing} from '../../../../shared/business-profit.ts'
import {performanceChannelLabel,marginBasisLabel,performanceNote,missingCostDescription,missingCostReasonLabel} from '../../../../shared/business-performance.ts'
import type {PerformanceSnapshot} from '../../../../shared/business-performance.ts'
import {modelTrends,trendChannelLabel,trendScopeLabel,trendNote,trendQualityText} from '../../../../shared/warehouse-model-trends.ts'
import type {TrendResponse,TrendChoice} from '../../../../shared/warehouse-model-trends.ts'
import {modelsWithoutSales,capitalAnalysis,capitalRiskLabels,capitalRiskDescriptions,capitalRiskOrder,capitalHistoryNote,capitalTurnover,turnoverNote} from '../../../../shared/warehouse-capital-analysis.ts'
import { coverageReportData, totalsFor, variantGroups, groupColors, categoryLabel, sizeTitle, colorTitle, variantState, tone } from './stockCoverageReportData.ts'
import type { CoverageReportArgs, Row } from './stockCoverageReportData.ts'
import {integerRu,moneyRu,labelCategory,labelCharacteristic,labelScope,labelSource,labelSourceFilter} from './warehouseReportLocale.ts'
import { strToU8, zipSync } from 'fflate'
import type { WarehouseCapitalSnapshot, WarehouseCapitalRow } from '../../../../shared/warehouse-capital-types.ts'

// Generates a real multi-sheet XLSX with numeric values, freezing and filters.
// Uses the same warehouse-demand response as the unchanged Statistics page.
// Untrusted catalog strings always remain inline strings, never Excel formulas.
export type WarehouseDemandRow = {
  product:string; color:string; size:string; material:string; length:string; gender:string;
  category:string; source:string; sold:number; returned:number; net:number; pricedQuantity:number;
  knownRevenue:number; priceDiscrepancyQuantity:number; minPrice:number|null; maxPrice:number|null;
}
export type WarehouseDemandResponse = {
  ok:boolean; truncated?:boolean; rows?:WarehouseDemandRow[];
  periodOrderCount?:number; periodShippedOrderCount?:number; channel?:'all'|'retail'|'wholesale'
}
export type WarehouseReportChoice={
  start:string; end:string; scope:'orders'|'shipped'; source:string; category:string; channel?:'all'|'retail'|'wholesale'
}
type Cell={value:string|number;style?:number}
type Sheet={name:string;rows:Cell[][];widths:number[];freeze:number;filter?:string;merges?:string[];bars?:string[];tabColor?:string;overview?:boolean}
const T=(x:string,style=0):Cell=>({value:x,style})
const N=(x:number,style=4):Cell=>({value:x,style})
const MONEY=(x:number):Cell=>N(x,5)
const COUNT=(x:number):Cell=>N(x,12)
const xml=(v:string)=>v.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&apos;')
const head='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const relNs='http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const pkgNs='http://schemas.openxmlformats.org/package/2006/relationships'
const col=(i:number)=>{let r='';for(let k=i+1;k;k=Math.floor((k-1)/26))r=String.fromCharCode(65+(k-1)%26)+r;return r}
function reportSheet(name:string,title:string,subtitle:string,headers:string[],records:Cell[][],widths:number[]):Sheet{
  const striped=records.map((row,i)=>i%2===0?row:row.map(c=>{
    if(c.style===0)return {...c,style:14}
    if(c.style===4)return {...c,style:15}
    if(c.style===5)return {...c,style:16}
    if(c.style===18)return {...c,style:23}
    return c
  }))
  const metricColumn=headers.findIndex(h=>h.includes('Без возвратов')||
    h==='Физически, шт.'||h.includes('Стоимость по себ., ₸'))
  const dataEnd=records.length+4
  const bars=metricColumn>=0&&records.length>1?[
    col(metricColumn)+'5:'+col(metricColumn)+dataEnd,
  ]:[]
  return {
    name,widths,freeze:4,filter:'A4:'+col(headers.length-1)+dataEnd,
    merges:['A1:'+col(headers.length-1)+'1','A2:'+col(headers.length-1)+'2'],
    rows:[[T(title,1)],[T(subtitle,2)],[],headers.map(h=>T(h,3)),...striped],
    bars,tabColor:name.includes('остатки')?'1C775E':'27578A',
  }
}
type DashboardCard={label:string;value:Cell;detail:string}
type DashboardGroup={title:string;rows:{name:string;value:number}[];money?:boolean}
function dashboardSheet(
  name:string,title:string,subtitle:string,
  cards:DashboardCard[],top:DashboardGroup[],secondary:DashboardGroup[],caption:string,
):Sheet{
  if(cards.length!==3&&cards.length!==4)throw Error('Для обзора нужно 3 или 4 показателя')
  if(top.length!==3||secondary.length!==3)throw Error('Для обзора нужны 6 групп рейтингов')
  const rows:Cell[][]=Array.from({length:38},()=>Array.from({length:12},()=>T('')))
  const merges:string[]=[]
  const put=(row:number,column:number,value:Cell)=>{rows[row-1][column]=value}
  const merge=(startRow:number,startCol:number,endRow:number,endCol:number)=>{
    merges.push(col(startCol)+(startRow)+':'+col(endCol)+(endRow))
  }
  put(1,0,T(title,1));merge(1,0,1,11)
  put(2,0,T(subtitle,2));merge(2,0,2,11)
  const cardSpan=12/cards.length
  cards.forEach((card,i)=>{
    const c=i*cardSpan
    put(4,c,T(card.label,8));merge(4,c,4,c+cardSpan-1)
    put(5,c,{...card.value,style:card.value.style===5?10:9})
    merge(5,c,6,c+cardSpan-1)
    put(7,c,T(card.detail,11));merge(7,c,7,c+cardSpan-1)
  })
  const groupSection=(row:number,titleText:string)=>{
    put(row,0,T(titleText,7));merge(row,0,row,11)
  }
  function insertGroups(titleRow:number,list:DashboardGroup[]){
    list.forEach((group,index)=>{
      const start=index*4
      put(titleRow,start,T(group.title,8))
      merge(titleRow,start,titleRow,start+3)
      for(let i=0;i<10;i++){
        const item=group.rows[i]
        if(!item)continue
        const r=titleRow+i+1
        put(r,start,T(String(i+1),12))
        put(r,start+1,T(item.name,13))
        merge(r,start+1,r,start+2)
        put(r,start+3,N(item.value,group.money?5:12))
      }
    })
  }
  groupSection(9,'ЧТО ПОКАЗЫВАЮТ ДАННЫЕ')
  insertGroups(10,top)
  groupSection(22,'ДРУГИЕ ПОКАЗАТЕЛИ')
  insertGroups(23,secondary)
  groupSection(35,'ПЕРИОД И ДАННЫЕ')
  put(36,0,T(caption,11));merge(36,0,37,11)
  put(38,0,T('Полные рейтинги и все варианты — на следующих вкладках файла.',2))
  merge(38,0,38,11)
  return {
    name,widths:[8,14,20,18,8,14,20,18,8,14,20,18],
    rows,merges,freeze:3,overview:true,tabColor:'1C775E',
    bars:['D11:D20','H11:H20','L11:L20','D24:D33','H24:H33','L24:L33'],
  }
}
function workbookXml(sheets:Sheet[]){
  const cols=sheets.map((s,i)=>'<sheet name="'+xml(s.name)+'" sheetId="'+(i+1)+'" r:id="rId'+(i+1)+'"/>').join('')
  return head+'<workbook xmlns="'+ns+'" xmlns:r="'+relNs+'"><sheets>'+cols+'</sheets></workbook>'
}
function stylesXml(coverage=false){
  const fonts=[
    '<font><sz val="11"/><name val="Aptos"/></font>',
    '<font><b/><sz val="17"/><color rgb="FF183B54"/><name val="Aptos"/></font>',
    '<font><sz val="10"/><color rgb="FF607387"/><name val="Aptos"/></font>',
    '<font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Aptos"/></font>',
    '<font><b/><sz val="11"/><color rgb="FF206B4B"/><name val="Aptos"/></font>',
    '<font><b/><sz val="10"/><color rgb="FF456177"/><name val="Aptos"/></font>',
    '<font><b/><sz val="21"/><color rgb="FF183B54"/><name val="Aptos"/></font>',
    '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Aptos"/></font>',
    '<font><b/><sz val="11"/><color rgb="FF1C775E"/><name val="Aptos"/></font>',
    '<font><b/><sz val="11"/><color rgb="FF1B334A"/><name val="Aptos"/></font>',
    '<font><b/><sz val="11"/><color rgb="FFAC382B"/><name val="Aptos"/></font>',
    '<font><b/><sz val="11"/><color rgb="FF90601A"/><name val="Aptos"/></font>',
    '<font><b/><sz val="11"/><color rgb="FF705092"/><name val="Aptos"/></font>',
  ].slice(0,coverage?13:10).join('')
  const fills=[
    '<fill><patternFill patternType="none"/></fill>',
    '<fill><patternFill patternType="gray125"/></fill>',
    '<fill><patternFill patternType="solid"><fgColor rgb="FF194A65"/></patternFill></fill>',
    '<fill><patternFill patternType="solid"><fgColor rgb="FFEAF4EF"/></patternFill></fill>',
    '<fill><patternFill patternType="solid"><fgColor rgb="FFEDF4FB"/></patternFill></fill>',
    '<fill><patternFill patternType="solid"><fgColor rgb="FFF4F7FA"/></patternFill></fill>',
    '<fill><patternFill patternType="solid"><fgColor rgb="FF27578A"/></patternFill></fill>',
    '<fill><patternFill patternType="solid"><fgColor rgb="FFF8FAFC"/></patternFill></fill>',
    '<fill><patternFill patternType="solid"><fgColor rgb="FFFFF0EC"/></patternFill></fill>',
    '<fill><patternFill patternType="solid"><fgColor rgb="FFFFF5E2"/></patternFill></fill>',
    '<fill><patternFill patternType="solid"><fgColor rgb="FFF5EFFB"/></patternFill></fill>',
  ].slice(0,coverage?11:8).join('')
  // Keep old style indices stable for existing full-detail sheets.
  // Cells use actual numbers (never strings) with a custom currency/count display format.
  const xfs=[
    [0,0,0], [1,0,0], [2,0,0], [3,2,0], [0,0,3],
    [0,0,164], [4,3,164], [7,6,0], [5,3,0],
    [6,3,166], [6,4,164], [2,0,0], [8,0,166],
    [9,0,0], [0,5,0], [0,5,3], [0,5,164], [8,0,165],
    [0,0,167], [10,8,0], [11,9,0], [12,10,0], [4,3,0], [0,5,167], [6,4,0],
  ].slice(0,coverage?25:18)
  const formats=[
    '<numFmt numFmtId="164" formatCode="'+xml('#,##0 "₸";[Red](#,##0 "₸");0 "₸"')+'"/>',
    '<numFmt numFmtId="165" formatCode="'+xml('0.0" %"')+'"/>',
    '<numFmt numFmtId="166" formatCode="'+xml('#,##0" шт."')+'"/>',
    '<numFmt numFmtId="167" formatCode="'+xml('0.00')+'"/>',
  ].slice(0,coverage?4:3).join('')
  return head+'<styleSheet xmlns="'+ns+'"><numFmts count="'+(coverage?4:3)+'">'+formats+'</numFmts>'+
    '<fonts count="'+(coverage?13:10)+'">'+fonts+'</fonts><fills count="'+(coverage?11:8)+'">'+fills+'</fills>'+
    '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'+
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'+
    '<cellXfs count="'+xfs.length+'">'+xfs.map(([font,fill,format])=>
      '<xf numFmtId="'+format+'" fontId="'+font+'" fillId="'+fill+
      '" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1">'+
      '<alignment vertical="center" wrapText="1"/></xf>').join('')+
    '</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/>'+
    '</cellStyles></styleSheet>'
}
function sheetXml(sheet:Sheet){
  const rowXml=sheet.rows.map((cells,i)=>{
    const height=sheet.overview?(i===0?34:i===1?29:i===4?40:
      i===3||i===6?30:26):(i===0?32:i===1?25:i===3?39:24)
    return '<row r="'+(i+1)+'" ht="'+height+'" customHeight="1">'+
      cells.map((cell,j)=>{
        const attr=' r="'+col(j)+(i+1)+'" s="'+(cell.style||0)+'"'
        if(typeof cell.value==='number'){
          if(!Number.isFinite(cell.value))throw Error('Отчёт содержит некорректное число')
          return '<c'+attr+'><v>'+cell.value+'</v></c>'
        }
        return '<c'+attr+' t="inlineStr"><is><t xml:space="preserve">'+
          xml(cell.value)+'</t></is></c>'
      }).join('')+'</row>'
  }).join('')
  const widths=sheet.widths.map((w,i)=>'<col min="'+(i+1)+'" max="'+(i+1)+
    '" width="'+w+'" customWidth="1"/>').join('')
  const freeze=sheet.freeze>0?'<pane ySplit="'+sheet.freeze+'" topLeftCell="A'+
    (sheet.freeze+1)+'" activePane="bottomLeft" state="frozen"/>':''
  const views='<sheetViews><sheetView workbookViewId="0" showGridLines="0">'+freeze+
    '</sheetView></sheetViews>'
  const merges=sheet.merges?.length?'<mergeCells count="'+sheet.merges.length+'">'+
    sheet.merges.map(m=>'<mergeCell ref="'+m+'"/>').join('')+'</mergeCells>':''
  const filter=sheet.filter?'<autoFilter ref="'+sheet.filter+'"/>':''
  const bars=(sheet.bars||[]).map((ref,i)=>
    '<conditionalFormatting sqref="'+ref+'"><cfRule type="dataBar" priority="'+(i+1)+'">'+
    '<dataBar showValue="1"><cfvo type="min"/><cfvo type="max"/>'+
    '<color rgb="FF70BAA0"/></dataBar></cfRule></conditionalFormatting>').join('')
  const sheetPr=sheet.tabColor?'<sheetPr><tabColor rgb="FF'+sheet.tabColor+'"/></sheetPr>':''
  return head+'<worksheet xmlns="'+ns+'">'+sheetPr+
    '<dimension ref="A1:'+col(sheet.widths.length-1)+sheet.rows.length+'"/>'+
    views+'<sheetFormatPr defaultRowHeight="24"/><cols>'+widths+'</cols>'+
    '<sheetData>'+rowXml+'</sheetData>'+filter+merges+bars+
    '<pageMargins left="0.3" right="0.3" top="0.5" bottom="0.5" header="0.2" footer="0.2"/>'+
    '<pageSetup orientation="landscape" fitToWidth="1" fitToHeight="0"/></worksheet>'
}
function packageSheets(sheets:Sheet[],coverage=false):Uint8Array{
  if(sheets.length<1||sheets.length>25)throw Error('Неверное количество листов')
  const names=new Set<string>()
  for(const s of sheets){
    if(s.name.length>31||names.has(s.name))throw Error('Некорректное или повторное имя листа: '+s.name)
    names.add(s.name)
    if(s.rows.length>65001)throw Error('Слишком много строк в Excel. Период необходимо сократить.')
  }
  const files:Record<string,Uint8Array>={}
  files['[Content_Types].xml']=strToU8(head+'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'+
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'+
    '<Default Extension="xml" ContentType="application/xml"/>'+
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'+
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'+
    sheets.map((_,i)=>'<Override PartName="/xl/worksheets/sheet'+(i+1)+'.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join('')+'</Types>')
  files['_rels/.rels']=strToU8(head+'<Relationships xmlns="'+pkgNs+'"><Relationship Id="rId1" Type="'+relNs+'/officeDocument" Target="xl/workbook.xml"/></Relationships>')
  files['xl/workbook.xml']=strToU8(workbookXml(sheets))
  files['xl/_rels/workbook.xml.rels']=strToU8(head+'<Relationships xmlns="'+pkgNs+'">'+
    sheets.map((_,i)=>'<Relationship Id="rId'+(i+1)+'" Type="'+relNs+'/worksheet" Target="worksheets/sheet'+(i+1)+'.xml"/>').join('')+
    '<Relationship Id="rId'+(sheets.length+1)+'" Type="'+relNs+'/styles" Target="styles.xml"/></Relationships>')
  files['xl/styles.xml']=strToU8(stylesXml(coverage))
  sheets.forEach((sheet,i)=>{files['xl/worksheets/sheet'+(i+1)+'.xml']=strToU8(sheetXml(sheet))})
  return zipSync(files,{level:6})
}
const DIMENSIONS=[
  ['Цвета','color'],['Размеры','size'],['Материалы','material'],
  ['Длина','length'],['Пол','gender'],
] as const
const safeText=(value:string|undefined|null)=>labelCharacteristic(String(value||''))
const ratio=(numerator:number,denominator:number)=>denominator?N(Math.round(numerator/denominator*10000)/100):T('—')
function groupedDemand(rows:WarehouseDemandRow[],field:keyof WarehouseDemandRow){
  const entries=new Map<string,{sold:number;net:number;returned:number;priced:number;revenue:number}>()
  for(const row of rows){
    const name=field==='source'?labelSource(String(row[field]??'')):
      field==='category'?labelCategory(String(row[field]??'')):safeText(String(row[field]??''))
    const entry=entries.get(name)||{sold:0,net:0,returned:0,priced:0,revenue:0}
    entry.sold+=row.sold;entry.net+=row.net;entry.returned+=row.returned
    entry.priced+=row.pricedQuantity;entry.revenue+=row.knownRevenue
    entries.set(name,entry)
  }
  return [...entries].map(([name,v])=>({name,...v})).sort((a,b)=>b.net-a.net||b.sold-a.sold||a.name.localeCompare(b.name,'ru'))
}
function demandRankSheet(name:string,field:keyof WarehouseDemandRow,rows:WarehouseDemandRow[],subtitle:string,totalNet:number){
  const groups=groupedDemand(rows,field)
  return reportSheet(name,'РЕЙТИНГ · '+name.toUpperCase(),subtitle,
    ['№','Наименование','Заказано, шт.','Без возвратов, шт.','Возвращено, шт.','Доля спроса, %',
      'Цена известна, шт.','Стоимость по ценам заказов, ₸','Средняя цена, ₸','Охват цен, %'],
    groups.map((g,i)=>[N(i+1),T(g.name),N(g.sold),N(g.net),N(g.returned),ratio(g.net,totalNet),
      N(g.priced),MONEY(g.revenue),g.priced?MONEY(g.revenue/g.priced):T('Неизвестна'),ratio(g.priced,g.net)]),
    [9,37,17,21,20,20,22,30,24,19])
}
/** Same summary rows, scope and filters as the existing Statistics screen.
 * Detail is exported as filterable model→property and exact variant rows; no private order list.
 */
export const demandChannelLabel=(channel?:string)=>channel==='retail'?'Розница':channel==='wholesale'?'Опт':'Все продажи'
export function buildDemandStatisticsXlsx(args:{
  demand:WarehouseDemandResponse;choice:WarehouseReportChoice;generatedAt?:string
}):Uint8Array{
  const {demand,choice}=args
  if(!demand.ok||demand.truncated||!Array.isArray(demand.rows))
    throw Error('Неполные данные статистики нельзя выгружать')
  if((demand.channel||'all')!==(choice.channel||'all'))throw Error('Канал отчёта не совпадает с загруженными данными')
  const rows=demand.rows.filter(r=>(choice.source==='all'||r.source===choice.source)&&
    (choice.category==='all'||r.category===choice.category))
  const totals=rows.reduce((a,r)=>({
    sold:a.sold+r.sold,net:a.net+r.net,returned:a.returned+r.returned,
    priced:a.priced+r.pricedQuantity,knownRevenue:a.knownRevenue+r.knownRevenue,
    inconsistent:a.inconsistent+r.priceDiscrepancyQuantity,
  }),{sold:0,net:0,returned:0,priced:0,knownRevenue:0,inconsistent:0})
  const subtitle=choice.start+' — '+choice.end+' · '+(choice.scope==='shipped'?'Отправленные':'Оформленные')+
    ' · '+labelSource(choice.source)+' · '+labelCategory(choice.category)+' · '+demandChannelLabel(choice.channel)
  const rankBy=(field:keyof WarehouseDemandRow)=>groupedDemand(rows,field)
    .map(r=>({name:r.name,value:r.net}))
  const cards:DashboardCard[]=[
    {label:choice.scope==='shipped'?'Отправлено товаров':'Заказано товаров',
      value:COUNT(totals.sold),detail:'Количество с учётом выбранных фильтров'},
    {label:'Без возвратов',value:COUNT(totals.net),
      detail:'Возвращено '+integerRu(totals.returned)+' шт.'},
    {label:'Стоимость по ценам позиций',
      value:totals.priced?MONEY(totals.knownRevenue):T('Нет цены'),
      detail:'Известная цена для '+integerRu(totals.priced)+' из '+integerRu(totals.net)+' шт.'},
    {label:'Средняя цена товара',
      value:totals.priced?MONEY(totals.knownRevenue/totals.priced):T('Нет цены'),
      detail:'По товарам с известной ценой'},
  ]
  const overview=dashboardSheet('Сводка спроса','КАКИЕ ТОВАРЫ ПОЛЬЗУЮТСЯ СПРОСОМ',subtitle,
    cards,
    [
      {title:'МОДЕЛИ',rows:rankBy('product')},
      {title:'ЦВЕТА',rows:rankBy('color')},
      {title:'РАЗМЕРЫ',rows:rankBy('size')},
    ],[
      {title:'МАТЕРИАЛЫ',rows:rankBy('material')},
      {title:'ДЛИНА',rows:rankBy('length')},
      {title:'ПОЛ',rows:rankBy('gender')},
    ],
    'Выборка: '+labelScope(choice.scope)+' · '+labelSource(choice.source)+
    ' · '+labelCategory(choice.category)+' · '+demandChannelLabel(choice.channel)+'\nЗаказов по каналу за весь период: оформлено '+
    integerRu(demand.periodOrderCount||0)+', полностью отправлено за период '+
    integerRu(demand.periodShippedOrderCount||0)+'. Сформировано: '+
    (args.generatedAt||new Date().toISOString()),
  )
  const sheets:Sheet[]=[
    overview,
    demandRankSheet('Модели','product',rows,subtitle,totals.net),
  ]
  for(const [name,field] of DIMENSIONS)sheets.push(demandRankSheet(name,field,rows,subtitle,totals.net))
  sheets.push(demandRankSheet('Источники','source',rows,subtitle,totals.net))
  const breakdown=new Map<string,{model:string;dimension:string;value:string;sold:number;net:number;returned:number;priced:number;revenue:number}>()
  for(const r of rows)for(const [label,field] of [['Цвет','color'],['Размер','size'],['Материал','material'],
    ['Длина','length'],['Пол','gender'],['Источник','source']] as const){
    const key=[r.product,label,r[field]].join('\u001f')
    const prev=breakdown.get(key)||{model:r.product,dimension:label,value:field==='source'?labelSource(r[field]):labelCharacteristic(r[field]),sold:0,net:0,returned:0,priced:0,revenue:0}
    prev.sold+=r.sold;prev.net+=r.net;prev.returned+=r.returned
    prev.priced+=r.pricedQuantity;prev.revenue+=r.knownRevenue
    breakdown.set(key,prev)
  }
  const modelNet=new Map(groupedDemand(rows,'product').map(x=>[x.name,x.net]))
  const breakdownRows=[...breakdown.values()].sort((a,b)=>a.model.localeCompare(b.model,'ru')||
    a.dimension.localeCompare(b.dimension,'ru')||b.net-a.net)
  sheets.push(reportSheet('Разбор моделей','МОДЕЛИ И ХАРАКТЕРИСТИКИ',subtitle,
    ['Модель','Характеристика','Значение','Заказано, шт.','Без возвратов, шт.','Возвращено, шт.',
      'Доля внутри модели, %','С известной себестоимостью, шт.','Стоимость позиций, ₸','Средняя цена, ₸'],
    breakdownRows.map(r=>[T(r.model),T(r.dimension),T(r.value),N(r.sold),N(r.net),N(r.returned),
      ratio(r.net,modelNet.get(r.model)||0),N(r.priced),MONEY(r.revenue),
      r.priced?MONEY(r.revenue/r.priced):T('Неизвестна')]),
    [37,25,26,18,23,18,23,22,28,23]))
  sheets.push(reportSheet('Все варианты','ТОЧНЫЕ ВАРИАНТЫ ТОВАРОВ',subtitle,
    ['Модель','Цвет','Размер','Материал','Длина','Пол','Категория','Источник',
      'Заказано, шт.','Возвращено, шт.','Без возвратов, шт.','Доля всего спроса, %',
      'С известной ценой, шт.','Стоимость позиций, ₸','Средняя цена, ₸','Цена мин., ₸','Цена макс., ₸',
      'Расхождение цены, шт.'],
    [...rows].sort((a,b)=>a.product.localeCompare(b.product,'ru')||b.net-a.net).map(r=>[
      T(r.product),T(labelCharacteristic(r.color)),T(labelCharacteristic(r.size)),T(labelCharacteristic(r.material)),T(labelCharacteristic(r.length)),T(labelCharacteristic(r.gender)),T(labelCategory(r.category)),T(labelSource(r.source)),
      N(r.sold),N(r.returned),N(r.net),ratio(r.net,totals.net),N(r.pricedQuantity),MONEY(r.knownRevenue),
      r.pricedQuantity?MONEY(r.knownRevenue/r.pricedQuantity):T('Неизвестна'),
      r.minPrice===null?T('Неизвестна'):MONEY(r.minPrice),
      r.maxPrice===null?T('Неизвестна'):MONEY(r.maxPrice),N(r.priceDiscrepancyQuantity)]),
    [34,20,16,22,19,17,17,17,17,20,23,23,23,29,24,22,22,24]))
  return packageSheets(sheets)
}
type FinancialSource='all'|'warehouse'|'boutique'
export type WarehouseFinanceChoice={source:FinancialSource;category:string}
function capitalFiltered(snapshot:WarehouseCapitalSnapshot,choice:WarehouseFinanceChoice){
  return snapshot.rows.filter(r=>(choice.source==='all'||r.source===choice.source)&&
    (choice.category==='all'||r.category===choice.category))
}
function capitalTotals(rows:WarehouseCapitalRow[]){
  return rows.reduce((t,r)=>{
    t.quantity+=r.quantity;t.reserved+=r.reserved;t.free+=r.free
    if(r.costPrice!==null){t.costQty+=r.quantity;t.cost+=r.costValue||0;
      t.freeCost+=r.free*r.costPrice;t.reservedCost+=r.reserved*r.costPrice}
    else t.unknownCostQty+=r.quantity
    if(r.salePrice!==null){t.saleQty+=r.quantity;t.sale+=r.retailValue||0;
      t.freeSale+=r.free*r.salePrice;t.reservedSale+=r.reserved*r.salePrice}
    else t.unknownSaleQty+=r.quantity
    if(r.grossPotential!==null&&r.salePrice!==null){t.bothQty+=r.quantity;t.gross+=r.grossPotential;t.comparableSale+=r.quantity*r.salePrice}
    return t
  },{quantity:0,reserved:0,free:0,costQty:0,saleQty:0,bothQty:0,cost:0,sale:0,gross:0,
    freeCost:0,reservedCost:0,freeSale:0,reservedSale:0,comparableSale:0,unknownCostQty:0,unknownSaleQty:0})
}
const financeGroups=(rows:WarehouseCapitalRow[],fields:(keyof WarehouseCapitalRow)[])=>
  [...rows.reduce((map,r)=>{
    const key=fields.map(f=>String(r[f]??'—')).join('\u001f')
    const prev=map.get(key)||{labels:fields.map(f=>f==='source'?labelSource(String(r[f]??'')):
      f==='category'?labelCategory(String(r[f]??'')):f==='product'?String(r[f]??''):
      labelCharacteristic(String(r[f]??''))),items:[] as WarehouseCapitalRow[]}
    prev.items.push(r);map.set(key,prev);return map
  },new Map<string,{labels:string[];items:WarehouseCapitalRow[]}>()).values()]
  .map(r=>({...r,summary:capitalTotals(r.items)}))
  .sort((a,b)=>b.summary.cost-a.summary.cost||b.summary.quantity-a.summary.quantity)
/** Financial inventory is a snapshot, not period sales; no orders or demand sheets. */
export function buildWarehouseCapitalXlsx(args:{
  capital:WarehouseCapitalSnapshot;choice:WarehouseFinanceChoice;generatedAt?:string
}):Uint8Array{
  const {capital,choice}=args
  if(!capital.ok||!Array.isArray(capital.rows))throw Error('Нет полной оценки склада')
  const rows=capitalFiltered(capital,choice)
  const v=capitalTotals(rows)
  const analysis=capitalAnalysis(rows)
  const captured=capital.capturedAt
  const subtitle='Снимок '+captured+' · источник '+labelSourceFilter(choice.source)+' · категория '+labelCategory(choice.category)+
    ' · только положительные остатки'
  const grouped=financeGroups(rows,['product']).map(g=>({
    name:g.labels[0],quantity:g.summary.quantity,cost:g.summary.cost,sale:g.summary.sale,
  }))
  const bySource=financeGroups(rows,['source']).map(g=>({
    name:g.labels[0],value:g.summary.quantity,
  }))
  const overview=dashboardSheet('Сводка запасов','СТОИМОСТЬ ТОВАРНЫХ ЗАПАСОВ',subtitle,
    [
      {label:'Товаров в наличии',value:COUNT(v.quantity),
        detail:'Свободно '+integerRu(v.free)+' шт. · резерв '+integerRu(v.reserved)+' шт.'},
      {label:'Себестоимость · известная часть',
        value:v.costQty?MONEY(v.cost):T('Не оценена'),
        detail:'Свободно '+moneyRu(v.freeCost)+' · резерв '+moneyRu(v.reservedCost)},
      {label:'Продажная стоимость · известная часть',
        value:v.saleQty?MONEY(v.sale):T('Не оценена'),
        detail:'Свободно '+moneyRu(v.freeSale)+' · резерв '+moneyRu(v.reservedSale)},
    ],
    [
      {title:'МОДЕЛИ ПО СЕБЕСТОИМОСТИ',money:true,
        rows:[...grouped].sort((a,b)=>b.cost-a.cost).map(x=>({name:x.name,value:x.cost}))},
      {title:'МОДЕЛИ ПО КОЛИЧЕСТВУ',
        rows:[...grouped].sort((a,b)=>b.quantity-a.quantity).map(x=>({name:x.name,value:x.quantity}))},
      {title:'МОДЕЛИ ПО ЦЕНАМ ПРОДАЖИ',money:true,
        rows:[...grouped].sort((a,b)=>b.sale-a.sale).map(x=>({name:x.name,value:x.sale}))},
    ],[
      {title:'СКЛАД И БУТИК',rows:bySource},
      {title:'ПОЛНОТА СЕБЕСТОИМОСТИ',rows:[
        {name:'Известна',value:v.costQty},{name:'Неизвестна',value:v.unknownCostQty},
      ]},
      {title:'СВОБОДНО И РЕЗЕРВ',rows:[
        {name:'Свободно',value:v.free},{name:'В резерве',value:v.reserved},
      ]},
    ],
    'Дата оценки: '+captured+'\nИсточник: '+labelSourceFilter(choice.source)+
    ' · категория: '+labelCategory(choice.category)+
    ' · себестоимость известна у '+integerRu(v.costQty)+' из '+
    integerRu(v.quantity)+' шт. · цена продажи у '+integerRu(v.saleQty)+' шт.',
  )
  const sheets:Sheet[]=[overview]
  function financialGroupSheet(name:string,fields:(keyof WarehouseCapitalRow)[],headers:string[]){
    const entries=financeGroups(rows,fields)
    return reportSheet(name,name.toUpperCase(),subtitle,
      [...headers,'Физически, шт.','Резерв, шт.','Свободно, шт.','Себ. известна, шт.',
        'Стоимость по себ., ₸','Цена известна, шт.','Возможная выручка, ₸',
        'Обе цены, шт.','Возможная маржа, ₸','Возможная маржа, %','Охват себ., %','Охват цены, %'],
      entries.map(e=>[...e.labels.map(l=>T(l)),N(e.summary.quantity),N(e.summary.reserved),
        N(e.summary.free),N(e.summary.costQty),MONEY(e.summary.cost),N(e.summary.saleQty),
        MONEY(e.summary.sale),N(e.summary.bothQty),MONEY(e.summary.gross),ratio(e.summary.gross,e.summary.comparableSale),
        ratio(e.summary.costQty,e.summary.quantity),ratio(e.summary.saleQty,e.summary.quantity)]),
      [...fields.map(()=>33),18,18,18,23,28,23,28,20,28,22,20,20])
  }
  sheets.push(financialGroupSheet('Модели',['product'],['Модель']))
  sheets.push(financialGroupSheet('Исполнения',['product','gender','material','length','category'],
    ['Модель','Пол','Материал','Длина','Категория']))
  sheets.push(financialGroupSheet('Источники',['source'],['Источник']))
  sheets.push(reportSheet('Все остатки','ВСЕ ТОВАРЫ В НАЛИЧИИ',subtitle,
    ['Источник','Модель','Пол','Материал','Длина','Категория','Цвет','Размер','Физически, шт.',
      'Резерв, шт.','Свободно, шт.','Себестоимость / шт., ₸','Цена / шт., ₸',
      'Стоимость по себ., ₸','Возможная выручка, ₸','Возможная маржа, ₸',
      'Свободно по цене, ₸','Резерв по цене, ₸','Статус'],
    [...rows].sort((a,b)=>a.product.localeCompare(b.product,'ru')||a.material.localeCompare(b.material,'ru')||
      a.color.localeCompare(b.color,'ru')).map(r=>[
      T(labelSource(r.source)),T(r.product),T(labelCharacteristic(r.gender)),T(labelCharacteristic(r.material)),T(labelCharacteristic(r.length)),T(labelCategory(r.category)),T(labelCharacteristic(r.color)),T(labelCharacteristic(r.size)),
      N(r.quantity),N(r.reserved),N(r.free),
      r.costPrice===null?T('Неизвестна'):MONEY(r.costPrice),
      r.salePrice===null?T('Неизвестна'):MONEY(r.salePrice),
      r.costValue===null?T('Не оценено'):MONEY(r.costValue),
      r.retailValue===null?T('Не оценено'):MONEY(r.retailValue),
      r.grossPotential===null?T('Не оценено'):MONEY(r.grossPotential),
      r.salePrice===null?T('Не оценено'):MONEY(r.free*r.salePrice),
      r.salePrice===null?T('Не оценено'):MONEY(r.reserved*r.salePrice),
      T([r.overReserved?'Резерв превышает количество':'',r.archived?'Архивная модель или вариант':'',
        r.variantId===null?'Нет связанного варианта':''].filter(Boolean).join('; ')||'—')]),
    [16,37,15,21,19,18,20,15,18,18,18,27,25,28,29,27,25,25,42]))
  if(capital.historyPeriod){
    sheets.push(reportSheet('Капитал и риски','ФИНАНСЫ СКЛАДА',subtitle+' · '+capital.historyPeriod.days+' дней',['Показатель','Количество, шт.','С известной ценой, шт.','Стоимость, ₸'],[
      [T('Потенциальная оптовая выручка (альтернатива рознице)'),N(v.quantity),N(analysis.wholesaleQty),analysis.wholesaleQty?MONEY(analysis.wholesaleValue):T('Не оценена')],
      ...capitalRiskOrder.map(state=>{const g=analysis.groups[state];return [T(capitalRiskLabels[state]+' — '+capitalRiskDescriptions[state]),N(g.quantity),N(g.priced),g.priced?MONEY(g.cost):T('Не оценена')]})],[55,22,26,30]))
    if(capital.modelSalesQuality)sheets.push(reportSheet('Без заказов','МОДЕЛИ БЕЗ ЗАКАЗОВ ПО ДОСТУПНОЙ ИСТОРИИ',subtitle+' · '+capital.historyPeriod.days+' дней',['Модель','Свободно, шт.','С известной ценой, шт.','Известная себестоимость','Длительное наличие, шт.','Известная стоимость длительного наличия'],modelsWithoutSales(rows).map(m=>[T(m.name),N(m.quantity),N(m.priced),m.priced?MONEY(m.cost):T('—'),N(m.agedQuantity),MONEY(m.agedCost)]),[40,20,23,27,24,30]))
    sheets.push(reportSheet('История капитала','СВОБОДНЫЕ ОСТАТКИ И ИСТОРИЯ',subtitle+' · '+capital.historyPeriod.days+' дней',['Модель','Источник','Материал','Длина','Цвет','Размер','Пол','Категория','Свободно, шт.','Состояние','Себестоимость, ₸','Свободный капитал, ₸','Оптовая цена, ₸','Оптовая стоимость, ₸','Выдачи (обе точки)','Оценка расхода (верхняя граница)','Последнее движение','Средний остаток (обе точки), шт.','Дней в наличии (обе точки)'],rows.map(r=>[T(r.product),T(labelSource(r.source)),T(r.material),T(r.length),T(r.color),T(r.size),T(r.gender),T(labelCategory(r.category)),N(r.free),T(capitalRiskLabels[r.history?.state??'unknown']),r.costPrice===null?T('—'):MONEY(r.costPrice),r.costPrice===null?T('—'):MONEY(r.free*r.costPrice),r.wholesalePrice==null?T('—'):MONEY(r.wholesalePrice),r.wholesaleValue==null?T('—'):MONEY(r.wholesaleValue),r.history?.journalIssued==null?T('—'):N(r.history.journalIssued),r.history?.outflowUpper==null?T('—'):N(r.history.outflowUpper),T(r.history?.lastMovement??'—'),r.history?.averageQuantity==null?T('—'):N(Math.round(r.history.averageQuantity*100)/100),r.history?.availableDays==null?T('—'):N(r.history.availableDays)]),[35,16,20,20,20,14,14,16,18,43,23,24,20,22,22,24,20,29,27]))
  }
  if(capital.turnover&&choice.source==='all'){
    const t=capitalTurnover(capital.turnover,choice.category),decimal=(n:number|null)=>n===null?T('—'):N(Math.round(n*100)/100)
    sheets.push(reportSheet('Оборачиваемость','ОБОРАЧИВАЕМОСТЬ В ШТУКАХ',subtitle+' · склад и бутик · подтверждённая часть',['Модель','Вариантов','Подтверждено','Не оценено','Средний остаток','Выдано','Оборотов','Распродано'],[
    [T('ИТОГО (подтверждённая часть)'),N(t.variants),N(t.verified),N(t.unknown),decimal(t.verified?t.average:null),t.verified?N(t.issued):T('—'),decimal(t.ratio),N(t.depleted)],
    ...t.models.map(r=>[T(r.name),N(r.variants),N(r.verified),N(r.unknown),decimal(r.verified?r.average:null),r.verified?N(r.issued):T('—'),decimal(r.ratio),N(r.depleted)])],[44,15,16,15,22,16,16,17]))
    sheets.push(reportSheet('Метод оборачиваемости','КАК ЧИТАТЬ ОБОРАЧИВАЕМОСТЬ',subtitle,['Описание'],[[T(turnoverNote)]],[115]))
  }
  const global=capital.totals
  sheets.push(reportSheet('Качество','ПОЛНОТА ДАННЫХ И ИСКЛЮЧЕНИЯ',
    'Качество 0/минус и аномалий — глобально по всем источникам. Цена и количество — по выбранным фильтрам.',
    ['Показатель','Число','Описание'],[
      [T('Положительный физический остаток, шт.'),N(v.quantity),T('Включая резерв; после выбранных фильтров')],
      [T('Неизвестная себестоимость, шт.'),N(v.unknownCostQty),T('Не оценивается по себестоимости')],
      [T('Неизвестная цена продажи, шт.'),N(v.unknownSaleQty),T('Не оценивается по цене продажи')],
      [T('Известны обе цены, шт.'),N(v.bothQty),T('Только они входят в потенциальную валовую маржу')],
      [T('Строк с нулевым остатком (все источники)'),N(global.zeroRows),T('Исключены из расчёта')],
      [T('Строк с отрицательным остатком (все источники)'),N(global.negativeRows),T('Исключены из расчёта')],
      [T('Резерв превышает остаток (все источники)'),N(global.overReservedRows),T('Для оценки резерв ограничен физическим запасом')],
      [T('Позиция без каталожного варианта (все источники)'),N(global.unlinkedPositiveRows),T('Физическое количество учитывается')],
      [T('Цены каталога доступны'),T(capital.pricesAvailable?'Да':'Нет'),T('При отсутствии цен суммы являются частичными')],
      [T('Методика'),T('Оценочная'),T('Не бухгалтерская стоимость закупок и не гарантированная выручка')],
      ...(capital.historyPeriod?[[T('История капитала'),T(capital.historyPeriod.days+' дней'),T(capitalHistoryNote)]]:[]),
    ],[58,26,96]))
  return packageSheets(sheets)
}

const coverageNumber=(n:number|null,decimal=false):Cell=>n===null?T('—'):N(n,decimal?18:4)
const coverageStateCell=(r:Row)=>T(variantState(r),['empty','negative'].includes(tone(r))?19:r.risk==='low'?20:r.risk==='check'?21:r.risk==='ok'?22:0)
function coverageSummaryCells(rows:Row[]):Cell[]{
 const t=totalsFor(rows)
 return [N(rows.length),coverageNumber(t.free),N(rows.filter(r=>r.free!==null).length),N(t.issued),N(t.retail),N(t.wholesale),N(t.unknownChannel),N(t.replacements),N(t.shortage),N(t.risk),N(t.zero),N(t.checks),coverageNumber(t.observedCoverage,true)]
}
const coverageHeaders=['Вариантов','Свободно учтено, шт.','С известным остатком','Выдано, шт.','Розница, шт.','Опт, шт.','Канал неизвестен, шт.','Из них замены, шт.','Нехватка резерва, шт.','С риском','Без свободных','На сверку','Запас по выдачам, оценка дн.']
const coverageWidths=[13,18,19,15,13,13,18,18,17,13,15,13,23]
export function buildStockCoverageXlsx(args:CoverageReportArgs):Uint8Array{
 const d=coverageReportData(args),sub=d.subtitle+' · '+d.selection
 const {rows,models,totals}=d
 const overview:Sheet={name:'Обзор',widths:[22,18,18,22,18,18,22,18],freeze:3,tabColor:'1C775E',overview:true,rows:[],merges:[]}
 const add=(cells:Cell[])=>{overview.rows.push(cells);return overview.rows.length}
 const full=(value:string,style:number)=>{const i=add([T(value,style)]);overview.merges!.push('A'+i+':H'+i)}
 full('ЗАПАСЫ И ДЕФИЦИТ',1);full(sub,2);add([])
 add([T('Моделей',8),T(''),T('Вариантов',8),T(''),T('С риском',8),T(''),T('Без свободных',8)])
 overview.merges!.push('A4:B4','C4:D4','E4:F4','G4:H4')
 add([N(models.length,24),T(''),N(rows.length,24),T(''),N(totals.risk,24),T(''),N(totals.zero,24)])
 overview.merges!.push('A5:B6','C5:D6','E5:F6','G5:H6');add([])
 add([T('Свободно учтено',8),T(''),T('Выдано за период',8),T(''),T('Нужно сверить',8),T(''),T('Всего вариантов на точке',8)])
 overview.merges!.push('A7:B7','C7:D7','E7:F7','G7:H7')
 add([totals.free===null?T('—',9):N(totals.free,9),T(''),N(totals.issued,9),T(''),N(totals.checks,24),T(''),N(d.allCount,24)])
 overview.merges!.push('A8:B9','C8:D9','E8:F9','G8:H9');add([])
 full('СОСТОЯНИЕ ЗАПАСОВ',7)
 for(const [label,n] of [
 ['Нет свободных, были выдачи',rows.filter(r=>r.risk==='empty').length],
 ['Риск дефицита',rows.filter(r=>r.risk==='low').length],
 ['Есть запас',rows.filter(r=>r.risk==='ok').length],
 ['Нет выдач в журнале',rows.filter(r=>r.risk==='no-evidence').length],
 ['Мало данных для прогноза',rows.filter(r=>r.risk==='insufficient').length],
 ['Нет свободных, спрос неизвестен',rows.filter(r=>r.risk==='no-stock').length],
 ['Нет записи остатка',rows.filter(r=>r.risk==='not-stocked').length],
 ['Нужно сверить',totals.checks],
 ['Нехватка для резерва, шт.',totals.shortage],
 ['Выдано: розница',totals.retail],['Выдано: опт',totals.wholesale],['Выдано: канал неизвестен',totals.unknownChannel],['Из выданного — замены',totals.replacements],
 ['Архивные варианты',rows.filter(r=>r.risk==='archived').length],
 ] as [string,number][]) {
   const i=add([T(label,13),T(''),T(''),T(''),N(n,4)])
   overview.merges!.push('A'+i+':D'+i,'E'+i+':H'+i)
 }
 full('КАК ЧИТАТЬ ОТЧЁТ',7)
 full('Сформировано: '+d.when+' · Выборка: '+d.selection,2)
 for(const note of d.notes){const i=add([T(note,11)]);add([]);overview.merges!.push('A'+i+':H'+(i+1))}
 full('Листы: Модели → Исполнения → Цвета → Все варианты. Отдельный лист — позиции с риском.',2)
 const modelRecords:Cell[][]=[],groupRecords:Cell[][]=[],colorRecords:Cell[][]=[],variantRecords:Cell[][]=[],riskRecords:Cell[][]=[]
 for(const model of models){
   modelRecords.push([T(model.name,13),...coverageSummaryCells(model.rows)])
   for(const g of variantGroups(model.rows)){
     groupRecords.push([T(model.name),T(g.title),...coverageSummaryCells(g.rows)])
     for(const c of groupColors(g.rows)){
       colorRecords.push([T(model.name),T(g.title),T(c.name),...coverageSummaryCells(c.rows)])
       for(const r of c.rows){
         const record=[T(model.name),T(categoryLabel(r.category)),T(r.gender||'Не указан'),T(r.material||'Не указан'),T(r.length||'Не указана'),T(colorTitle(r)),T(sizeTitle(r)),coverageNumber(r.physical),coverageNumber(r.reserved),coverageNumber(r.free),N(r.issued),coverageNumber(r.retailIssued??null),coverageNumber(r.wholesaleIssued??null),coverageNumber(r.unknownChannelIssued??null),coverageNumber(r.replacementIssued??null),coverageNumber(r.regularRetailIssued??null),T(r.lastIssueDate??'—'),coverageNumber(r.rate,true),coverageNumber(r.daysLeft,true),coverageNumber(r.daysLeft===null?r.indicativeDays??null:null,true),coverageNumber(r.forecastDays??null),coverageNumber(r.forecastAvailableDays??null),coverageNumber(r.forecastIssued??null),coverageStateCell(r),T(r.active?'Активный':'Архивный')]
         variantRecords.push(record)
         if(r.risk==='empty'||r.risk==='low'||r.risk==='check'||(r.free!==null&&r.free<0))riskRecords.push(record)
       }
     }
   }
 }
 const detailHeaders=['Модель','Категория','Пол','Материал','Длина','Цвет','Размер','Остаток','Резерв','Свободно','Выдано','Розница','Опт','Канал неизвестен','Из них замены','Обычная розница','Последняя выдача','Розница/день','Дней запаса','Ориентир, дн.','Окно прогноза, дн.','Дней физ. наличия','Выдано для прогноза','Состояние','Каталог']
 const detailWidths=[35,17,12,24,20,23,15,13,13,14,13,13,13,18,18,18,18,14,16,16,18,18,20,34,15]
 return packageSheets([overview,
 reportSheet('Модели','ЗАПАСЫ ПО МОДЕЛЯМ',sub,['Модель',...coverageHeaders],modelRecords,[38,...coverageWidths]),
 ...(args.coverage.modelDemand?[reportSheet('Спрос моделей','ПРОГНОЗ ПО РОЗНИЧНЫМ ЗАКАЗАМ ВСЕЙ МОДЕЛИ',sub,['Модель','Заказано, шт.','Заказано в день','Свободно учтено','Запас по спросу, дн.','Сигнал','Полнота'],d.modelForecasts.map(m=>[T(m.name),coverageNumber(m.forecast?.ordered??null),coverageNumber(m.forecast?.rate??null,true),coverageNumber(m.forecast?.free??null),coverageNumber(m.forecast?.daysLeft??null,true),T(m.forecast?.hot?'Хит заканчивается':'—'),T(m.forecast?.complete?'История заказов':'Неполные данные')]),[38,20,20,20,24,25,25])]:[]),
 reportSheet('Исполнения','МОДЕЛЬ · МАТЕРИАЛ · ДЛИНА',sub,['Модель','Исполнение',...coverageHeaders],groupRecords,[35,52,...coverageWidths]),
 reportSheet('Цвета','ЦВЕТА ВНУТРИ ИСПОЛНЕНИЙ',sub,['Модель','Исполнение','Цвет',...coverageHeaders],colorRecords,[35,48,24,...coverageWidths]),
 reportSheet('Требуют внимания','РИСК ДЕФИЦИТА И СВЕРКА',sub,detailHeaders,riskRecords,detailWidths),
 reportSheet('Все варианты','ВСЕ ВАРИАНТЫ ВЫБОРКИ',sub,detailHeaders,variantRecords,detailWidths)
 ],true)
}

export function buildModelTrendsXlsx(args:{data:TrendResponse;choice:TrendChoice}):Uint8Array{
 const {data,choice}=args,a=modelTrends(data,choice)
 const subtitle=data.previous.start+' — '+data.previous.end+' / '+data.current.start+' — '+data.current.end+' · '+trendChannelLabel(data.channel)+' · '+trendScopeLabel(data.scope)+' · '+labelSourceFilter(choice.source)+' · '+labelCategory(choice.category)
 const records=a.models.map(m=>[T(m.name),N(m.previous.sold),N(m.current.sold),N(m.delta),m.percent===null?T('—'):N(Math.round(m.percent*100)/100),T(m.status),N(m.previous.returned),N(m.current.returned),N(m.previous.priced),N(m.current.priced),m.previous.moneyKnown?MONEY(m.previous.revenue):T('—'),m.current.moneyKnown?MONEY(m.current.revenue):T('—')])
 return packageSheets([
 reportSheet('Сводка','ДИНАМИКА МОДЕЛЕЙ',subtitle,['Показатель','Предыдущий период','Текущий период'],[
 [T('Заказано товаров'),N(a.previous.sold),N(a.current.sold)],[T('Из них по текущему составу'),N(a.previous.fallback),N(a.current.fallback)],[T('Возвраты'),N(a.previous.returned),N(a.current.returned)],[T('Товаров с распределённой суммой'),N(a.previous.priced),N(a.current.priced)],[T(choice.source==='all'&&choice.category==='all'?'Сумма продаж':'Стоимость выбранных товаров'),a.previous.moneyKnown?MONEY(a.previous.revenue):T('—'),a.current.moneyKnown?MONEY(a.current.revenue):T('—')],[T('Не распределено по моделям'),MONEY(a.previous.unallocated),MONEY(a.current.unallocated)],[T('Изменение, шт.'),T('—'),N(a.delta)],[T('Изменение, %'),T('—'),a.percent===null?T('—'):N(Math.round(a.percent*100)/100)],[T('Моделей с ростом / снижением'),N(a.up),N(a.down)]
 ],[43,26,26]),
 reportSheet('Модели','СРАВНЕНИЕ МОДЕЛЕЙ',subtitle,['Модель','Было, шт.','Стало, шт.','Изменение, шт.','Изменение, %','Состояние','Было возвратов','Стало возвратов','Было с распределённой суммой','Стало с распределённой суммой','Было продажи, ₸','Стало продажи, ₸'],records,[36,17,17,19,19,37,19,19,18,18,26,26]),
 reportSheet('Методика','КАК ЧИТАТЬ ДАННЫЕ',subtitle,['Описание'],[[T(trendNote)],[T('Предыдущий: '+trendQualityText(data.previousQuality))],[T('Текущий: '+trendQualityText(data.currentQuality))]],[115])
 ])
}

export function buildBusinessPerformanceXlsx(data:PerformanceSnapshot,mode:'summary'|'models'|'all'='all'):Uint8Array{
 const sub=data.startDate+' — '+data.endDate+' · '+performanceChannelLabel(data.channel),v=(n:number|null)=>n===null?T('—'):MONEY(n)
 const detail=data.variants||[],channels=profitGroups(detail,r=>r.channel,r=>performanceChannelLabel(r.channel)),models=profitGroups(detail,r=>r.modelKey,r=>r.name)
 const missingSheets=data.missingCostItems?.length?[reportSheet('Без себестоимости','ПОЗИЦИИ БЕЗ СЕБЕСТОИМОСТИ',sub,['Заказ №','Позиция','Товар / исполнение','Канал','Количество','Продажи, ₸','Причина'],data.missingCostItems.map(r=>[N(r.orderId),N(r.itemId),T(missingCostDescription(r)),T(performanceChannelLabel(r.channel)),N(r.quantity),v(r.revenue),T(missingCostReasonLabel(r.reason))]),[16,16,65,18,16,22,30])]:[]
 if(mode==='models'){
  return packageSheets([
   reportSheet('Модели','ПРИБЫЛЬНОСТЬ МОДЕЛЕЙ',sub,['Модель','Шт.','Выручка, ₸','Известная себестоимость, ₸','Известная прибыль, ₸','Маржа, %','Продажи без оценки, ₸','Данные'],models.map(g=>{const e=profitGroupEvidence(g);return [T(g.name),N(g.quantity),v(g.revenue),v(e.cost),v(e.profit),e.covered<=0||e.profit===null?T('—'):N(Math.round(e.profit/e.covered*10000)/100),v(e.missing),T(e.partial?'Неполные':g.estimated?'Оценка':'Сохранённые')]}),[36,16,24,28,28,18,28,22]),
   reportSheet('Варианты','ПРИБЫЛЬНОСТЬ ВАРИАНТОВ',sub,['Модель','Исполнение','Цвет','Размер','Канал','Метод','Шт.','Выручка, ₸','Себестоимость, ₸','Прибыль, ₸','Маржа, %'],detail.map(r=>[T(r.name),T(profitExecutionName(r)),T(r.color||'Не указано'),T(r.size||'Не указано'),T(performanceChannelLabel(r.channel)),T(marginBasisLabel(r.basis)),N(r.quantity),v(r.revenue),v(r.cost),v(r.profit),r.margin===null?T('—'):N(Math.round(r.margin*100)/100)]),[34,43,22,15,17,33,13,23,23,23,17]),
   ...missingSheets,
   reportSheet('Полнота данных','ПОЛНОТА ДАННЫХ',sub,['Показатель','Значение'],[[T('Заказов без полной истории'),N(data.unallocatedOrders)],[T('Операций без себестоимости'),N(data.unknownQuantity)],[T('Архив без детализации'),N(data.retainedOrders)]],[45,22])
  ])
 }
 const rows=data.realization?[
 [T('Чистая выручка'),N(data.orderCount),v(data.orderRevenue),T('—'),T('—'),T('—')],
 ...channels.map(g=>[T(g.name),N(g.quantity),v(g.revenue),v(g.cost),v(g.profit),g.margin===null?T('—'):N(Math.round(g.margin*100)/100)]),
 [T('Возвраты и обмены · уменьшение выручки'),T('—'),v(data.realization.returnsAmount),T('—'),T('—'),T('—')],
 [T('Возвращено себестоимости в запас'),T('—'),T('—'),v(data.realization.restoredCost),T('—'),T('—')],
 [T('Заказов без полной истории'),N(data.unallocatedOrders),T('—'),T('—'),T('—'),T('—')]
 ]:[[T(data.basis==='shipment'?'Продажи по дате полной отправки':'Продажи по дате оформления'),N(data.orderCount),v(data.orderRevenue),T('—'),T('—'),T('—')],
 ...(data.channelSales||[]).map(c=>{const e=profitGroupEvidence(channels.find(g=>g.key===c.channel),c.revenue);return [T(performanceChannelLabel(c.channel)+(e.partial?' · известная часть прибыли':'')),N(c.orders),v(c.revenue),v(e.cost),v(e.profit),e.margin===null?T('—'):N(Math.round(e.margin*100)/100)]}),
 [T('Не распределено, включая архив'),N(data.unallocatedOrders),v(data.unallocatedRevenue),T('—'),T('—'),T('—')],
 [T('Архив без детализации, все статусы'),N(data.retainedOrders),v(data.retainedRevenue),T('—'),T('—'),T('—')],
 [T('Продажи без себестоимости'),N(data.unknownQuantity),v(data.unknownRevenue),T('—'),T('—'),T('—')],
 ...([['Опт · подтверждённая часть',data.historical],...(data.retailHistorical?[['Розница · себестоимость при выдаче',data.retailHistorical] as const]:[]),['Розница · оценка',data.estimated]] as const).map(([name,p])=>[T(name),N(p.quantity),p.quantity?v(p.revenue):T('—'),p.quantity?v(p.cost):T('—'),p.quantity?v(p.profit):T('—'),p.margin===null?T('—'):N(Math.round(p.margin*100)/100)])]
 const auto=data.automaticProfit
 return packageSheets([
 ...(auto?[reportSheet('Расчёт прибыли','ПРИБЫЛЬ ЗА ПЕРИОД',sub,['Показатель','Сумма, ₸'],[
 [T('Продажи'),v(data.orderRevenue)],[T('Продажи с известной себестоимостью'),v(auto.coveredRevenue)],[T('Себестоимость'),v(auto.knownCost)],[T('Валовая прибыль по учтённым продажам'),v(auto.gross)],...auto.expenseGroups.map(r=>[T(expenseGroupLabels[r.group]),v(r.amount)]),[T('Учтённые расходы, всего'),v(auto.expenseTotal)],[T('Расчётная чистая прибыль'),v(auto.net)],[T('Прибыль по учтённым данным (не окончательная)'),v(auto.result)],[T('Продажи без себестоимости'),v(auto.missingRevenue)],...(data.orderCohort?[[T('Денежные возвраты (справочно)'),v(data.orderCohort.cashRefunds)],[T('Закупка запасов (отдельно)'),v(auto.stockPurchases??0)],[T('Фактические комиссии ДДС (не повторно)'),v(auto.commissionDeferred??0)]]:[]),...(auto.fees?[[T('Налог 3% · расчёт'),v(auto.fees.tax)],[T('Комиссия по известным ставкам'),v(auto.fees.commission)],[T('Оплаты без ставки'),v(auto.fees.unknownPaymentAmount)]]:[]),...(auto.advertising?[[T('Таргет · в расчёте'),v(auto.advertising.includedKzt)],[T('Таргет · источник'),T(auto.advertising.source==='target'?'Таргет':auto.advertising.source==='dds'?'ДДС':'Нет данных')],[T('По Таргету'),v(auto.advertising.targetKzt)],[T('По ДДС · таргет'),v(auto.advertising.ddsKzt)],[T('Разница (Таргет − ДДС)'),v(auto.advertising.differenceKzt)]]:[]),...auto.issues.map(msg=>[T(msg),T('')])
 ],[55,28]),reportSheet('Статьи расходов','УЧЁТ РАСХОДОВ',sub,['Категория','Статья','Сумма, ₸','В расчёте'],auto.expenseLines.map(r=>[T(r.category),T(r.article),v(r.amount),T(r.included?'Да':'Нет')]),[30,42,24,18])]:[]),
 ...(data.revenueBridge?[reportSheet('Сверка продаж','ПЕРВОНАЧАЛЬНЫЕ СУММЫ И ИЗМЕНЕНИЯ ЗАКАЗОВ',sub,['Показатель','Значение'],[[T('Первоначальная сумма (известная часть)'),v(data.revenueBridge.originalKnown)],[T('Текущая сумма заказов'),v(data.orderRevenue)],[T('Уменьшение заказов при возвратах (известно)'),v(data.revenueBridge.cohortReturnReduction)],[T('Изменения при обменах (известно)'),v(data.revenueBridge.cohortExchangeDelta)],[T('Прочие изменения / расхождения'),v(data.revenueBridge.unexplainedDelta)],[T('Сошлось по истории заказов'),N(data.revenueBridge.matchedOrders)],[T('Заказов без полной сверки'),N(data.revenueBridge.unverifiedOrders)],[T('Текущая стоимость без полной сверки'),v(data.revenueBridge.unreconciledCurrentRevenue+data.retainedRevenue)],[T('Уменьшение стоимости по датам возвратов (известно)'),v(data.revenueBridge.periodReturnReduction)],[T('Возвратов с подтверждённой суммой'),T(data.revenueBridge.periodReturnKnownCount+' / '+data.revenueBridge.periodReturnCount)],[T('Изменение стоимости по датам обменов (известно)'),v(data.revenueBridge.periodExchangeDelta)],[T('Обменов с подтверждённой суммой'),T(data.revenueBridge.periodExchangeKnownCount+' / '+data.revenueBridge.periodExchangeCount)],[T('Возвраты заказов периода после его окончания (известно)'),v(data.revenueBridge.cohortLaterReturnReduction??0)],[T('Обмены заказов периода после его окончания (известно)'),v(data.revenueBridge.cohortLaterExchangeDelta??0)],[T('Метод'),T('Справочная сверка; текущая стоимость заказов не уменьшается повторно.')]], [68,38])]:[]),
 ...(data.revenueBridge?.reviewOrders?.length?[reportSheet('Сверка заказов','ЗАКАЗЫ ДЛЯ СВЕРКИ',sub,['Заказ №','Первоначальная сумма','По истории','Текущая сумма','Причина'],data.revenueBridge.reviewOrders.map(r=>[N(r.orderId),v(r.original),v(r.expected),v(r.current),T(r.reason==='amount_mismatch'?'Изменение суммы не объяснено операциями':r.reason==='original_unknown'?'Нет первоначальной суммы':'Не подтверждена операция')]),[18,27,27,27,55])]:[]),
 ...(data.revenueBridge?.periodUnknownReturns?.length?[reportSheet('Сверка возвратов','ВОЗВРАТЫ БЕЗ ПОДТВЕРЖДЁННОГО ИЗМЕНЕНИЯ СУММЫ ЗАКАЗА',sub,['Возврат №','Заказ №','Дата','Возвращено денег, ₸'],data.revenueBridge.periodUnknownReturns.map(r=>[N(r.id),N(r.orderId),T(r.date),v(r.refund)]),[18,18,22,30])]:[]),
 reportSheet('Прибыльность','АНАЛИТИКА ПРИБЫЛЬНОСТИ',sub,['Показатель','Количество','Продажи, ₸','Себестоимость, ₸','Валовая прибыль, ₸','Маржа, %'],rows,[48,18,25,25,25,18]),
 ...(mode==='all'?[reportSheet('Модели','ПРИБЫЛЬНОСТЬ МОДЕЛЕЙ',sub,['Модель','Канал','Метод','Количество, шт.','Продажи, ₸','Себестоимость, ₸','Валовая прибыль, ₸','Маржа, %'],data.models.map(m=>[T(m.name),T(performanceChannelLabel(m.channel)),T(marginBasisLabel(m.basis)),N(m.quantity),v(m.revenue),v(m.cost),v(m.profit),m.margin===null?T('—'):N(Math.round(m.margin*100)/100)]),[35,18,39,19,23,24,24,17])]:[]),
 ...missingSheets,
 reportSheet('ДДС','РАСХОДЫ ДДС · ВСЯ КОМПАНИЯ',sub,['Категория','Статья','Сумма, ₸'],data.expenses.dds.map(r=>[T(r.category),T(r.article),v(r.amount)]),[35,40,23]),
 reportSheet('Цех и реклама','ОТДЕЛЬНЫЕ ИСТОЧНИКИ · ВСЯ КОМПАНИЯ',sub,['Источник','Показатель','Тенге','Доллары США','Количество'],[
 [T('Цех'),T('Начислено за работу'),v(data.expenses.workshop.charged),T('—'),T('—')],[T('Цех'),T('Выплачено за вычетом отмен'),v(data.expenses.workshop.paid),T('—'),T('—')],[T('Цех'),T('Записи готовности без цены за период'),T('—'),T('—'),N(data.expenses.workshop.unpriced)],
 ...data.expenses.target.map(r=>[T('Реклама'),T(r.type==='messages'?'Розница · обычный таргет':r.type==='traffic'?'Розница · переход':r.type==='wholesale'?'Оптовка':r.type),r.kztMinor===null?T('—'):N(r.kztMinor/100),r.usdMinor===null?T('—'):N(r.usdMinor/100),N(r.days)])],[22,43,23,23,19]),
 reportSheet('Методика','ОГРАНИЧЕНИЯ',sub,['Описание'],[[T(performanceNote)]],[115])
 ])
}

export function buildProfitClosingXlsx(args:{startDate:string;endDate:string;closing:ProfitClosing}):Uint8Array{
 const {startDate,endDate,closing:c}=args,sub=startDate+' — '+endDate+' · Версия '+c.revision,m=(n:number)=>MONEY(n/100)
 return packageSheets([
 reportSheet('Чистая прибыль','ПОДТВЕРЖДЁННЫЙ РАСЧЁТ ПРИБЫЛИ',sub,['Показатель','Сумма, ₸'],[...profitFields.map(f=>[T(f.name),m(c.amounts[f.key])]),[T('Валовая прибыль'),m(c.result.gross)],[T('Операционная прибыль'),m(c.result.operating)],[T('До налогов'),m(c.result.beforeTax)],[T('Чистая прибыль'),m(c.result.net)],[T('Рентабельность, %'),c.result.margin===null?T('—'):N(Math.round(c.result.margin*100)/100)]],[55,30]),
 reportSheet('Сверка','ОСНОВАНИЕ И ОГРАНИЧЕНИЯ',sub,['Показатель','Значение'],[[T('Основание'),T(c.note)],[T('Дата подтверждения'),T(c.createdAt)],[T('Администратор, ID'),N(c.actorId)],[T('Методика'),T(profitPeriodNote)]],[40,115]),
 reportSheet('ДДС источника','РАСХОДЫ ДДС НА МОМЕНТ СВЕРКИ',sub,['Категория','Статья','Сумма, ₸'],c.sources.dds.map(r=>[T(r.category),T(r.article),MONEY(r.amount)]),[35,40,25])
 ])
}
