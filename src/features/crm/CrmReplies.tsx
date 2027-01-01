import {useState} from 'react'

const replies=[
 ['Здравствуйте! Чем могу помочь?','Сәлеметсіз бе! Сізге қалай көмектесе аламын?'],
 ['Сейчас уточню наличие и вернусь с ответом.','Қазір бар-жоғын анықтап, сізге жауап беремін.'],
 ['Какой размер и цвет вас интересуют?','Сізге қандай өлшем мен түс керек?'],
 ['Когда вам удобно прийти на примерку?','Киіп көруге қашан келгеніңіз ыңғайлы?'],
 ['В какой город нужна доставка?','Қай қалаға жеткізу керек?'],
 ['Спасибо за обращение!','Хабарласқаныңызға рақмет!']
] as const

export function CrmReplies({text,change,disabled}:{text:string;change:(s:string)=>void;disabled:boolean}){
 const [open,setOpen]=useState(false),[language,setLanguage]=useState<0|1>(0)
 return <div className="crm-template-tools">
  <button type="button" className="secondary compact" disabled={disabled} aria-expanded={open} onClick={()=>setOpen(!open)}>Шаблоны ответов</button>
  {open&&<>
   {(['Русский','Қазақша'] as const).map((name,i)=><button key={name} type="button" aria-pressed={language===i} className={language===i?'primary compact':'secondary compact'} onClick={()=>setLanguage(i===1?1:0)}>{name}</button>)}
   <div className="crm-template-list">{replies.map(pair=>{
    const draft=text.trim()?text.trimEnd()+'\n'+pair[language]:pair[language]
    return <button type="button" className="secondary compact" key={pair[0]} disabled={disabled||draft.length>3000}
     onClick={()=>{change(draft);setOpen(false)}}>{pair[language]}</button>
   })}</div>
  </>}
 </div>
}
