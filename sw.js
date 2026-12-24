// Cache only the Textur app shell. Audio and project files stay in IndexedDB.
const cacheName='textur-editor-12'
const base=self.registration.scope
const assets=['index.html','local-transcription.js','app.webmanifest','textur.svg'].map(p=>new URL(p,base).href)
self.addEventListener('install',event=>event.waitUntil((async()=>{
 const cache=await caches.open(cacheName)
 await cache.addAll(assets.map(url=>new Request(url,{cache:'reload'})))
 await self.skipWaiting()
})()))
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()))
self.addEventListener('fetch',event=>{
 if(event.request.method!=='GET')return
 const url=new URL(event.request.url)
 url.search=''
 const key=url.href===base?assets[0]:url.href
 if(!assets.includes(key))return
 event.respondWith((async()=>{
 const cache=await caches.open(cacheName)
 try{
 const response=await fetch(event.request)
 if(response.ok&&!response.redirected)await cache.put(key,response.clone()).catch(()=>{})
 if(response.ok)return response
 return await cache.match(key)||response
 }catch{return await cache.match(key)||Response.error()}
 })())
})
