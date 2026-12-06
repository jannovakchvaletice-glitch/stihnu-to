// Aplikace se přestěhovala do /app/. Tento starý service worker se sám odregistruje,
// aby úvodní stránka nebyla obsluhována z mezipaměti staré verze.
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',e=>{e.waitUntil((async()=>{
  for(const k of await caches.keys())await caches.delete(k);
  await self.registration.unregister();
  for(const c of await self.clients.matchAll({type:'window'}))c.navigate(c.url);
})())});
