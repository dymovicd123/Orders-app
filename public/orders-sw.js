// Only handle document navigations. Never cache account, API or asset data.
self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()))
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()))
self.addEventListener('fetch',event=>{
  const req=event.request
  if(req.method!=='GET'||req.mode!=='navigate')return
  const url=new URL(req.url)
  if(url.origin!==location.origin||url.pathname!=='/')return
  event.respondWith(fetch(req,{cache:'no-store'}).catch(()=>new Response(
    '<!doctype html><html lang="ru"><meta name="viewport" content="width=device-width,initial-scale=1"><meta charset="utf-8">'+
    '<title>Нет соединения</title><body style="color-scheme:light dark;font:17px system-ui;margin:10vh 8vw"><h1>Нет связи</h1>'+
    '<p>Восстановите соединение. Перед повторной оплатой или складской операцией проверьте её в журнале.</p>'+
    '<button style="font:inherit;padding:14px 22px" onclick="location.reload()">Повторить загрузку</button></body></html>',
    {headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}})))
})
