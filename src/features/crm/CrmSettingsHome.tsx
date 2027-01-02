const settings=[
  ['pipelineSettings','Воронки и этапы','Задайте путь сделки от обращения до продажи'],
  ['channels','Каналы связи','Добавьте номер или страницу и проверьте связь'],
  ['automation','Автоматизация','Распределяйте сделки и задавайте сроки ответа и задач'],
  ['permissions','Права CRM','Укажите, что могут делать менеджеры'],
  ['storage','Хранилище','Проверьте свободное место и удалите лишние файлы'],
  ['amoPreview','Импорт из amoCRM','Проверьте выгрузку без переноса данных']
] as const

type Target=typeof settings[number][0]
export function CrmSettingsHome({demo,navigate}:{demo:boolean;navigate:(id:Target)=>void}){
  function row([id,label,description]:typeof settings[number],i:number){
    const offline=demo&&(id==='channels'||id==='automation'||id==='amoPreview')
    return <button type="button" key={id} aria-label={label} disabled={offline}
      className="crm-setting-tile" onClick={()=>navigate(id)}>
      <span aria-hidden="true">{i+1}</span>
      <div><strong>{label}</strong><small>{offline?'Доступно после выхода из демо':description}</small></div>
      {!offline&&<span aria-hidden="true">›</span>}
    </button>
  }
  return <section className="crm-settings-home">
    <section className="card"><h3>Настройка продаж</h3>{settings.slice(0,3).map(row)}</section>
    <section className="card"><h3>Доступ и данные</h3>{settings.slice(3).map(row)}</section>
  </section>
}
