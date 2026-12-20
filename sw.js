// 有網路時一律取最新版並存起來；沒網路時用上次存的版本
const C='flightsim';
const CORE=['./','globe.html','more.js','world/atc.js','routes.html','tracks/w/stats.js','live-url.js','config.js','land.js','dem.js','sat.js','ports.js','three.min.js','tracks/index.js','tracks/flights.js','manifest.webmanifest','icon-192.png'];
self.addEventListener('install',e=>{self.skipWaiting();e.waitUntil(caches.open(C).then(c=>c.addAll(CORE)))});
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('fetch',e=>{
  const u=new URL(e.request.url);
  if(e.request.method!=='GET'||u.origin!==location.origin||u.pathname.endsWith('/live.json'))return;
  e.respondWith((async()=>{
    const c=await caches.open(C);
    try{const r=await fetch(e.request,{cache:'no-cache'});if(r.ok)c.put(e.request,r.clone());return r}
    catch(x){const r=await c.match(e.request,{ignoreSearch:true});if(r)return r;throw x}
  })());
});
