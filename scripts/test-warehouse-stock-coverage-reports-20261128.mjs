import assert from 'node:assert/strict'
import {unzipSync} from 'fflate'
import {buildStockCoverageXlsx} from '../src/features/inventory/views/warehouseReportExcel.ts'
import {buildStockCoverageDocx} from '../src/features/inventory/views/warehouseReportDocument.ts'
import {coverageReportData,selectCoverageRows} from '../src/features/inventory/views/stockCoverageReportData.ts'
const base={retailIssued:4,wholesaleIssued:2,unknownChannelIssued:0,replacementIssued:1,regularRetailIssued:3,regularRetailDays:3,regularRetailOrders:3,variantId:1,productId:1,product:'БАЯН СҰЛУ',category:'adult',gender:'ЖЕН',color:'Мокрый асфальт',material:'Замша',length:'Длинный',size:'48',active:1,stockRows:1,physical:13,reserved:1,activeReserved:1,free:12,issued:6,issueDays:3,forecastState:'estimated',rate:6/30,daysLeft:60,risk:'ok'}
const rows=[base,{...base,variantId:2,size:'50',physical:0,reserved:0,activeReserved:0,free:0,issued:4,issueDays:1,forecastState:'empty',rate:4/30,daysLeft:0,risk:'empty'},
{...base,variantId:3,size:'52',physical:null,reserved:null,free:null,issued:0,issueDays:0,forecastState:'unavailable',rate:null,daysLeft:null,risk:'not-stocked',stockRows:0},
{...base,variantId:4,size:'54',physical:0,reserved:0,free:0,issued:0,issueDays:0,forecastState:'no-evidence',rate:null,daysLeft:null,risk:'no-stock'},
{...base,variantId:5,size:'56',physical:0,reserved:1,free:-1,issued:0,issueDays:0,forecastState:'unavailable',rate:null,daysLeft:null,risk:'check'},
{...base,variantId:6,size:'58',category:'child',material:'Шёлк',physical:3,reserved:1,free:2,issued:4,issueDays:2,forecastState:'insufficient',rate:4/30,daysLeft:null,risk:'low'}]
for(let i=0;i<45;i++)for(let j=0;j<17;j++)rows.push({...base,variantId:1000+i*100+j,productId:i+10,product:'МОДЕЛЬ_'+i,color:'ЦВЕТ_'+j,size:String(j+40)})
rows.push({...base,variantId:9999,productId:999,product:'=HYPERLINK("evil")',color:'ОСОБЫЙ_ЦВЕТ'})
const coverage={ok:true,source:'warehouse',days:30,start:'2026-10-29',end:'2026-11-27',reserveModel:true,gaps:{unjournaledLines:6,unidentifiedDispatches:0,unidentifiedStock:0},rows}
const args={coverage,filter:'all',query:'',generatedAt:'2026-11-28T10:00:00Z'}
const data=coverageReportData(args)
assert.equal(data.rows.length,rows.length)
assert.equal(data.models.length,47)
assert.equal(data.totals.risk,2)
assert.equal(data.totals.zero,3)
assert.equal(data.totals.shortage,1)
assert.equal(data.totals.free,rows.reduce((n,r)=>n+Math.max(0,r.free??0),0))
const read=(zip,path)=>new TextDecoder().decode(zip[path])
const zip=unzipSync(buildStockCoverageXlsx(args))
const workbook=read(zip,'xl/workbook.xml')
for(const name of ['Обзор','Модели','Исполнения','Цвета','Требуют внимания','Все варианты'])assert(workbook.includes(name))
assert.equal((workbook.match(/<sheet name=/g)||[]).length,6)
const detail=read(zip,'xl/worksheets/sheet6.xml')
assert.equal((detail.match(/<row r="/g)||[]).length,rows.length+4)
assert(detail.includes('МОДЕЛЬ_44')&&detail.includes('ЦВЕТ_16')&&detail.includes('ОСОБЫЙ_ЦВЕТ'))
assert(detail.includes('мало данных для прогноза'));assert(detail.includes('Из них замены')&&detail.includes('Обычная розница'));assert(detail.includes('<v>60</v>')&&detail.includes('<v>-1</v>')&&detail.includes('Не числится на точке'))
assert(detail.includes('t="inlineStr"')&&!detail.includes('<f>'))
assert(detail.includes('<autoFilter')&&detail.includes('state="frozen"'))
assert(read(zip,'xl/styles.xml').includes('cellXfs count="25"'))
assert(read(zip,'xl/worksheets/sheet1.xml').includes('Без журнала: 6'))
assert(read(zip,'xl/worksheets/sheet2.xml').includes('Нехватка резерва, шт.'))
assert.equal((read(zip,'xl/worksheets/sheet5.xml').match(/<row r="/g)||[]).length,7)
const word=await buildStockCoverageDocx(args)
const xml=read(unzipSync(new Uint8Array(await word.arrayBuffer())),'word/document.xml')
assert.equal((xml.match(/Размер: /g)||[]).length,rows.length)
for(const phrase of ['Запасы и дефицит','МОДЕЛЬ_44','ЦВЕТ_16','Склад','Детские','Шёлк','Свободно: 12 шт.','60 дн.','Резерв больше остатка','Не числится на точке','Остаток:','Скорость:','Без журнала: 6','мало данных для прогноза'])assert(xml.includes(phrase),phrase)
assert(!xml.includes('SKU'))
const filtered={...args,filter:'attention',query:'баян'}
assert.equal(selectCoverageRows(rows,filtered.filter,filtered.query).length,2)
const fx=read(unzipSync(buildStockCoverageXlsx(filtered)),'xl/worksheets/sheet6.xml')
assert.equal((fx.match(/<row r="/g)||[]).length,6)
assert(!fx.includes('МОДЕЛЬ_44'))
const fd=await buildStockCoverageDocx(filtered)
assert.equal((read(unzipSync(new Uint8Array(await fd.arrayBuffer())),'word/document.xml').match(/Размер: /g)||[]).length,2)
assert.throws(()=>buildStockCoverageXlsx({...args,coverage:{ok:false}}),/полного снимка/)
console.log('STOCK_COVERAGE_WORD_EXCEL_ALL_VARIANTS_FILTERS_NUMERIC_ZERO_UNKNOWN_PASS')

const agingRows=rows.slice(0,2).map((row,i)=>({...row,agingState:i===0?'idle':'recent',idleQuantity:i===0?12:0,idleCost:i===0?12000:null,currentUnitCost:1000,lastMovement:'2026-08-01',lastAddition:'2026-08-01'}))
const agingArgs={...args,coverage:{...coverage,days:90,rows:agingRows},filter:'idle'}
assert.equal(coverageReportData(agingArgs).totals.idleQuantity,12)
assert.equal(coverageReportData(agingArgs).totals.idleCost,12000)
const agedZip=unzipSync(buildStockCoverageXlsx(agingArgs))
assert(read(agedZip,'xl/workbook.xml').includes('Без движения'))
assert(read(agedZip,'xl/worksheets/sheet7.xml').includes('<v>12000</v>'))
const agedDoc=await buildStockCoverageDocx(agingArgs)
assert(read(unzipSync(new Uint8Array(await agedDoc.arrayBuffer())),'word/document.xml').includes('Запасы без движения'))
