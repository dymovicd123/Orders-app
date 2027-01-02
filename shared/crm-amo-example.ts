// Deliberately fictional records. No addresses, credentials or network references.
const at=1798761600
const contact=(id:number,name:string,number:string)=>({id,name,updated_at:at-70,custom_fields_values:[{field_id:1,field_code:'PHONE',field_name:'Телефон',values:[{value:number}]}]})
const lead={id:71,name:'Пример · жилет',updated_at:at-80,created_at:at-5400,pipeline_id:5,status_id:51,responsible_user_id:8,
 _embedded:{contacts:[{id:21,is_main:true}],tags:[{name:'Пример'}]},custom_fields_values:[{field_id:2,field_name:'Размер',values:[{value:'46'}]}]}
const chat={channel:'whatsapp',account:'test-store',thread:'test-dialog',updated_at:at-40}
export const amoExample={account_id:123,captured_at:at,_embedded:{
 pipelines:[{id:5,name:'Продажи',_embedded:{statuses:[{id:51,name:'Новый лид',sort:10},{id:52,name:'В работе',sort:20},{id:142,name:'Успешно',sort:10000},{id:143,name:'Не состоялось',sort:11000}]}}],
 users:[{id:8,name:'Тестовый менеджер'}],
 contacts:[contact(21,'Пример А','+7 000 000 0001'),contact(22,'Пример Б','+7 000 000 0002')],
 leads:[lead,{...lead,id:72,name:'Пример · жакет',status_id:52,_embedded:{contacts:[{id:22}]}}],
 tasks:[{id:31,updated_at:at-30,entity_type:'leads',entity_id:71,responsible_user_id:8,text:'Уточнить размер',complete_till:at+86400,is_completed:false}],
 messages:[{...chat,id:'m1',lead_id:71,direction:'in',text:'Есть ли фото?',created_at:at-60}],
 attachments:[{...chat,id:'f1',message_id:'m1',name:'Пример.jpg',size:2048}]
}}
export const amoChanges={account_id:123,captured_at:at+3600,_embedded:{
 contacts:[amoExample._embedded.contacts[0],contact(23,'Пример В','+7 000 000 0003')],
 leads:[{...lead,status_id:52,updated_at:at+90},{...lead,id:73,name:'Пример · пальто',created_at:at+100,updated_at:at+110,_embedded:{contacts:[{id:23}]}}],
 tasks:[{...amoExample._embedded.tasks[0],is_completed:true,updated_at:at+60}],
 messages:[{...chat,id:'m2',lead_id:71,updated_at:at+50,created_at:at+50,direction:'out',text:'Да, отправляю фото.'}]
}}
