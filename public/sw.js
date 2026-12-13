const cacheName='nutrinepal-shell-v2-15';
const shell=['/','/app/style.css','/app/app.js','/app/nutrition.js','/app/store.js','/app/local-store.js','/app/record-schema.js','/app/tools.js','/app/older-data.js','/app/barcode-data.js','/app/barcode-scanner.js','/app/barcode-decode.js','/app/product-cache.js','/data/recipes.json','/data/recipe-nutrition.json','/data/foods.json','/manifest.webmanifest','/app-icons/icon-192.png','/app/workout.webp','/images/thali.jpg'];
const optional=new Set(['/vendor/zxing.min.js']);
self.addEventListener('install',event=>event.waitUntil(caches.open(cacheName).then(cache=>cache.addAll(shell))));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  for(const key of await caches.keys())if(key.startsWith('nutrinepal-shell-')&&key!==cacheName)await caches.delete(key);
  await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
  const request=event.request,url=new URL(request.url);
  if(request.method!=='GET'||url.origin!==location.origin||request.headers.get('RSC')==='1')return;
  const key=request.mode==='navigate'&&(url.pathname==='/'||url.pathname==='/app'||url.pathname==='/app/')?'/':url.pathname;
  if(!shell.includes(key)&&!optional.has(key))return;
  event.respondWith((async()=>{
    const cache=await caches.open(cacheName);
    const existing=await cache.match(key);
    if(existing)return existing;
    let response;
    try{response=await fetch(request);}catch{
      return (await cache.match(key))??new Response('NutriNepal is offline.',{status:503});
    }
    if(response.ok&&response.type==='basic'){
      const copy=response.clone();
      event.waitUntil(cache.put(key,copy).catch(()=>{}));
    }
    return response;
  })());
});
