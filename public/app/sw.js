const C='stihnu-v48',SHELL=['./','index.html','leaflet.js','manifest.json','icon-192.png','icon-512.png','badge-96.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(C).then(c=>c.addAll(SHELL)));self.skipWaiting()});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==C).map(x=>caches.delete(x)))));self.clients.claim()});
self.addEventListener('fetch',e=>{
  const u=new URL(e.request.url);
  if(u.origin!==location.origin||u.pathname.startsWith('/api/'))return; // žebříček vždy ze serveru // mapy, trasy, vyhledávání vždy ze sítě
  // vždy nejdřív síť (a obejít HTTP cache prohlížeče), offline z cache
  const req=e.request.mode==='navigate'?fetch(e.request.url,{cache:'no-cache',credentials:'same-origin'}):fetch(e.request,{cache:'no-cache'});
  e.respondWith(req.then(r=>{if(r.ok&&e.request.method==='GET'){const cp=r.clone();caches.open(C).then(c=>c.put(e.request,cp))}return r}).catch(()=>caches.match(e.request,{ignoreSearch:e.request.mode==='navigate'})));
});
// klepnutí na upozornění → otevřít / přepnout do aplikace
self.addEventListener('notificationclick',e=>{
  e.notification.close();
  e.waitUntil(clients.matchAll({type:'window',includeUncontrolled:true}).then(list=>{
    for(const c of list){if('focus' in c)return c.focus()}
    return clients.openWindow((e.notification.data&&e.notification.data.url)||'./');
  }));
});
