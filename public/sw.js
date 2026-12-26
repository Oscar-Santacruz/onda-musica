// Cache only the offline mini-player. Never cache application HTML, authentication,
// API responses, catalogue audio, access links or a specific account's metadata.
const version='musica-saved-v31'
const files=['/offline.html','/offline.js?v=31','/portable.css?v=18','/portable.js?v=18',
  '/audio-system.js?v=18','/player.js?v=31','/stream-watch.js?v=31','/icons.js?v=18','/account.js?v=11','/directory.js?v=17',
  '/library.js?v=25','/metadata.js?v=10','/playback-focus.js?v=14','/img/onda.png','/icon.svg']
const paths=new Set(files)
self.addEventListener('install',event=>event.waitUntil((async()=>{
  const cache=await caches.open(version)
  await cache.addAll(files.map(path=>new Request(path,{credentials:'omit',cache:'reload',redirect:'error'})))
  await self.skipWaiting()
})()))
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  for(const key of await caches.keys())if(key.startsWith('musica-saved-')&&key!==version)await caches.delete(key)
  await self.clients.claim()
})()))
self.addEventListener('fetch',event=>{
  const req=event.request,url=new URL(req.url)
  if(req.method!=='GET'||url.origin!==self.location.origin||req.headers.has('range'))return
  const main=req.mode==='navigate'&&['/','/index.html'].includes(url.pathname)&&
    [...url.searchParams.keys()].every(k=>['auto','reloj','equipos','descargas'].includes(k))
  const file=url.pathname+url.search
  if(!main&&!paths.has(file))return
  // A 401, expired guest screen or redirect is authoritative. Only a genuine
  // network failure can open the standalone player for this device's own files.
  event.respondWith(fetch(req).catch(async()=>{
    const cached=await (await caches.open(version)).match(main?'/offline.html':file)
    return cached||Response.error()
  }))
})
