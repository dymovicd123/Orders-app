import {useEffect,useState} from 'react'
import {usePhone} from '../../components/mobile/MobileWorkspace'
import {escapeHtmlText,formatMoney} from '../../app/utils'
import {downloadBlobFile,makeExportHtml} from '../export/documentExport'
type MoneyRow={sales_channel?:string;order_count:number;sales:number;debt:number;payments:number;refunds:number;delivery:number;netCash:number}
type MethodRow={sales_channel:string;method:string;payments:number;refunds:number;delivery:number;netCash:number}
type Report={ok:boolean;from:string;to:string;rows:MoneyRow[];all:MoneyRow;methodRows:MethodRow[];retainedOrderCount:number;margin:{complete:boolean;tooMany:boolean;verifiedCount:number;unverifiedCount:number;cost:number|null;grossProfit:number|null;marginPercent:number|null}}
type Channel='all'|'retail'|'wholesale'
type ExportTable={title:string;headers:string[];rows:string[][]}
const money=(value:number|null)=>value===null?'—':formatMoney(value)
const percent=(value:number|null)=>value===null?'—':value.toFixed(2)+'%'
const name=(channel?:string)=>channel==='retail'?'Розница':channel==='wholesale'?'Опт':'Всего'
function tablesFor(report:Report,channel:Channel):ExportTable[]{
 const totals=channel==='all'?[...report.rows,report.all]:report.rows.filter(row=>row.sales_channel===channel)
 const selected=report.methodRows.filter(row=>channel==='all'||row.sales_channel===channel)
 const combined=new Map<string,MethodRow>()
 if(channel==='all')for(const row of selected){
  const entry=combined.get(row.method)||{sales_channel:'all',method:row.method,payments:0,refunds:0,delivery:0,netCash:0}
  entry.payments+=row.payments;entry.refunds+=row.refunds;entry.delivery+=row.delivery;entry.netCash+=row.netCash;combined.set(row.method,entry)
 }
 const result:ExportTable[]=[{title:'Продажи и поступления',headers:['Канал','Заказы','Продажи','Долг','Оплаты','Возвраты','Доставка','Чистые поступления'],rows:totals.map(row=>[name(row.sales_channel),String(row.order_count),...[row.sales,row.debt,row.payments,row.refunds,row.delivery,row.netCash].map(money)])}]
 if(channel!=='retail')result.push({title:'Валовая прибыль опта',headers:['Себестоимость','Валовая прибыль','Маржа','Заказов с расчётом','Требуют проверки'],rows:[[money(report.margin.cost),money(report.margin.grossProfit),percent(report.margin.marginPercent),String(report.margin.verifiedCount),report.margin.tooMany?'Сократите период':String(report.margin.unverifiedCount)]]})
 result.push({title:'По способам оплаты',headers:['Канал','Способ оплаты','Оплаты','Возвраты','Доставка','Чистые поступления'],rows:[...selected,...combined.values()].map(row=>[name(row.sales_channel),row.method,...[row.payments,row.refunds,row.delivery,row.netCash].map(money)])})
 return result
}
function ChannelSummary({tables}:{tables:ExportTable[]}){
 const [full,setFull]=useState(false)
 return <div className="channel-summary">
   <button className="secondary compact" type="button" aria-expanded={full} onClick={()=>setFull(v=>!v)}>{full?'К сравнению':'Полные таблицы'}</button>
   {full?<FullTables tables={tables}/>:tables.map(t=>{
     const methods=t.headers[1]==='Способ оплаты'
     const margin=t.headers[0]==='Себестоимость'
     const first=methods?2:margin?0:1
     const rows=t.rows.slice().sort((a,b)=>Number(b[0]==='Всего')-Number(a[0]==='Всего'))
     return <section key={t.title}><h3>{t.title}{margin?' · ₸':''}</h3>
       {methods&&rows.length>0&&<small>Чистые поступления. Нажмите на способ для разбивки.</small>}{!rows.length&&<p>Нет операций за этот период.</p>}
       {rows.map((row,i)=>{
         const breakdown=<dl>{row.slice(first).map((amount,k)=><div key={k}><dt>{t.headers[k+first]}</dt><dd>{amount}</dd></div>)}</dl>
         return methods?<details key={i}><summary><span>{row[1]} · {row[0]}</span><b>{row[5]} ₸</b></summary>{breakdown}</details>:
          <div key={i}>{!margin&&<strong>{row[0]} · ₸</strong>}{breakdown}</div>
       })}
     </section>
   })}
 </div>
}
function FullTables({tables}:{tables:ExportTable[]}){
 return <>{tables.map(table=><div key={table.title} className="report-table-card"><h3>{table.title}</h3><div className="table-shell"><table className="data-table"><thead><tr>{table.headers.map(header=><th key={header}>{header}</th>)}</tr></thead><tbody>{table.rows.map((row,i)=><tr key={i}>{row.map((value,j)=><td key={j}>{value}</td>)}</tr>)}</tbody></table></div></div>)}</>
}
export function WholesaleFinanceReport({apiFetch,from,to,revision=0,selectedChannel,onBusy}:{apiFetch:(input:RequestInfo|URL,init?:RequestInit)=>Promise<Response>;from:string;to:string;revision?:number;selectedChannel?:Channel;onBusy?:(busy:boolean)=>void}){
 const phone=usePhone()
 const [report,setReport]=useState<Report|null>(null),[localChannel,setChannel]=useState<Channel>('all'),[error,setError]=useState(''),[busy,setBusy]=useState(false),[exportBusy,setExportBusy]=useState(false)
 const channel=selectedChannel||localChannel
 useEffect(()=>{onBusy?.(busy)},[onBusy,busy])
 useEffect(()=>{
  const controller=new AbortController()
  setReport(null);setError('')
  if(!from||!to||from>to){setBusy(false);setError('Проверьте период.');return}
  setBusy(true)
  apiFetch('/api/wholesale/report?'+new URLSearchParams({from,to}),{signal:controller.signal}).then(async response=>{
   const data=await response.json()
   if(!response.ok||!data.ok)throw new Error(data.message||'Не удалось загрузить отчёт.')
   if(!controller.signal.aborted)setReport(data)
  }).catch(err=>{if(!controller.signal.aborted)setError(String(err.message||err))}).finally(()=>{if(!controller.signal.aborted)setBusy(false)})
  return ()=>controller.abort()
 },[apiFetch,from,to,revision])
 const tables=report?tablesFor(report,channel):[]
 const period=report?report.from+' — '+report.to:''
 const note='Продажи и долг — по дате заказа; оплаты, возвраты и доставка — по дате операции. Включена сохранённая финансовая история.'
 const retained=report?.retainedOrderCount?('Архивы без финансовой детализации: '+report.retainedOrderCount+' заказов не включено.'): ''
 const title='Отчёт: '+(channel==='all'?'все продажи':name(channel))
 const filename='sales-'+channel+'-'+from+'-'+to
 async function exportWord(){
  if(!report)return
  setExportBusy(true);setError('')
  try{
   const {Document,HeadingLevel,PageOrientation,Packer,Paragraph,Table,TableCell,TableRow,TextRun,WidthType}=await import('docx')
   const cell=(text:string,bold=false)=>new TableCell({children:[new Paragraph({children:[new TextRun({text,bold,size:18})]})]})
   const children:Array<InstanceType<typeof Paragraph>|InstanceType<typeof Table>>=[new Paragraph({text:title,heading:HeadingLevel.HEADING_1}),new Paragraph(period),new Paragraph(note)]
   if(retained)children.push(new Paragraph(retained))
   for(const table of tables){
    children.push(new Paragraph({text:table.title,heading:HeadingLevel.HEADING_2}),new Table({width:{size:100,type:WidthType.PERCENTAGE},rows:[new TableRow({tableHeader:true,children:table.headers.map(x=>cell(x,true))}),...table.rows.map(row=>new TableRow({children:row.map(x=>cell(x))}))]}))
   }
   const doc=new Document({sections:[{properties:{page:{size:{orientation:PageOrientation.LANDSCAPE}}},children}]})
   downloadBlobFile(await Packer.toBlob(doc),filename+'.docx')
  }catch(err){setError(err instanceof Error?err.message:'Ошибка экспорта.')}finally{setExportBusy(false)}
 }
 async function exportPdf(){
  if(!report)return
  setExportBusy(true);setError('')
  try{
   const [{default:html2canvas},{jsPDF}]=await Promise.all([import('html2canvas'),import('jspdf')])
   const pdf=new jsPDF({orientation:'landscape',unit:'mm',format:'a4',compress:true})
   const chunks=tables.flatMap(table=>Array.from({length:Math.max(1,Math.ceil(table.rows.length/18))},(_,index)=>({...table,rows:table.rows.slice(index*18,index*18+18)})))
   for(let i=0;i<chunks.length;i++){
    const table=chunks[i],esc=escapeHtmlText
    const content='<p>'+esc(period)+'</p><p>'+esc(note)+'</p>'+(retained?'<p>'+esc(retained)+'</p>':'')+'<h2>'+esc(table.title)+'</h2><table><thead><tr>'+table.headers.map(x=>'<th>'+esc(x)+'</th>').join('')+'</tr></thead><tbody>'+table.rows.map(row=>'<tr>'+row.map(x=>'<td>'+esc(x)+'</td>').join('')+'</tr>').join('')+'</tbody></table>'
    const iframe=document.createElement('iframe');iframe.style.cssText='position:fixed;left:-20000px;top:0;width:1200px;height:900px;border:0';document.body.appendChild(iframe)
    try{
     const doc=iframe.contentWindow?.document;if(!doc)throw Error('Не удалось подготовить PDF.')
     doc.open();doc.write(makeExportHtml(title,content));doc.close()
     await new Promise(resolve=>window.setTimeout(resolve,80))
     const height=Math.max(700,doc.documentElement.scrollHeight+24);iframe.style.height=height+'px'
     const canvas=await html2canvas(doc.body,{backgroundColor:'#ffffff',logging:false,scale:1.6,windowWidth:1200,windowHeight:height})
     if(i)pdf.addPage('a4','landscape')
     const ratio=Math.min((pdf.internal.pageSize.getWidth()-12)/canvas.width,(pdf.internal.pageSize.getHeight()-12)/canvas.height)
     pdf.addImage(canvas.toDataURL('image/jpeg',0.92),'JPEG',6,6,canvas.width*ratio,canvas.height*ratio,undefined,'FAST')
    }finally{iframe.remove()}
   }
   pdf.save(filename+'.pdf')
  }catch(err){setError(err instanceof Error?err.message:'Ошибка экспорта.')}finally{setExportBusy(false)}
 }
 return <section className="order-step-card"><div className="actions">{selectedChannel===undefined&&(['all','retail','wholesale'] as Channel[]).map(value=><button key={value} className={'secondary compact '+(channel===value?'is-active':'')} onClick={()=>setChannel(value)}>{value==='all'?'Общий':name(value)}</button>)}<button className="secondary compact" disabled={!report||exportBusy} onClick={()=>void exportWord()}>Word</button><button className="secondary compact" disabled={!report||exportBusy} onClick={()=>void exportPdf()}>PDF</button></div>
 {error&&<p role="alert">{error}</p>}{busy?<p>Загрузка…</p>:report?<><div className="muted-note">{period} · {note}{retained?' '+retained:''}</div>{phone?<ChannelSummary tables={tables}/>:<FullTables tables={tables}/>}</>:null}</section>
}
