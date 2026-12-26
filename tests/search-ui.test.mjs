// The app uses these event targets instead of a network, audio decoder or real user data.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {setImmediate as settle} from 'node:timers/promises'
const events={},elements={},attrs=new Map(),seen=[],play=[]
class Element extends EventTarget{
  constructor(id){super();this.id=id;this.dataset={};this.value='';this.innerHTML='';this.textContent='';this.hidden=false;this.style={setProperty(){},removeProperty(){}};this.classList={toggle(){},add(){},remove(){},contains(){return false}};this.readyState=0;this.paused=true;this.duration=120;this.currentTime=0}
  closest(){return null}
  append(){} blur(){} focus(){} setSelectionRange(){}
  matches(){return false}
  getAttribute(k){return this[k]}setAttribute(k,v){this[k]=v}removeAttribute(k){delete this[k]}
  querySelector(k){if(k==='.find-tabs')return this.innerHTML.includes('find-tabs')?el(k):null;return k[0]==='#'||k==='.lf-count'?el(k):null}
  querySelectorAll(){return []}
  pause(){this.paused=true}
  load(){}
  async play(){play.push(this.src);this.paused=false;this.readyState=4;this.dispatchEvent(new Event('playing'))}
}
const el=id=>elements[id]??=new Element(id)
const body=el('body')
Object.assign(body.dataset,{session:'guest',login:'/login',logout:'/logout',release:'test'})
const loc=new URL('https://music.test/')
const doc=Object.assign(new Element('document'),{body,baseURI:loc.href,documentElement:el('html'),
  querySelector:k=>{
    if(k==='#filtered-tracks'&&!el('#content').innerHTML.includes('id="filtered-tracks"'))return null
    if(k==='#easy-start'||k==='.rail'||k.startsWith('dialog')||k==='.mini24')return null
    return el(k)
  },
  getElementById:k=>el('#'+k),createElement:k=>new Element(k),
  addEventListener:(k,cb)=>{(events[k]??=[]).push(cb)}
})
const storage={getItem:k=>k==='musica:stats-off'?'1':attrs.get(k)??null,setItem:(k,v)=>attrs.set(k,v),removeItem:k=>attrs.delete(k)}
const code=crypto.randomUUID(),tracks=[['Mañana','Norte'],['Bailar','Luz']].map(([title,artist],i)=>({code:crypto.randomUUID(),artist,title,album:'Sonidos',year:2000+i,duration:110,genre:'House'}))
const fetch=async url=>{
 if(url.startsWith('/api/catalog'))return Response.json({tracks,next:null})
 if(url.startsWith('/api/public-playlists'))return Response.json({items:[{name:'Viaje',code,count:2,ids:tracks.map(t=>t.code)}],tracks,next:null})
 throw Error('Solicitud inesperada '+url)
}
const state=(obj,_,url)=>seen.push([obj,url])
test('Inicio completo, buscador, playlist pública y filtro de artista sin interrupciones',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  Object.assign(globalThis,{window:globalThis,document:doc,history:{pushState:state,replaceState:state},localStorage:storage,sessionStorage:storage,location:loc,fetch,matchMedia:()=>({matches:false}),innerWidth:390,innerHeight:820,scrollTo(){},requestAnimationFrame:()=>0,addEventListener(){},removeEventListener(){},BroadcastChannel:undefined,setInterval:()=>0})
  await import('../public/app.js')
  await settle()
  const h=()=>el('#content').innerHTML
  const click=(action,id='',isPublic=false)=>{
   const b=new Element('trigger')
   b.dataset={action,id,publicList:id}
   b.closest=k=>k===(isPublic?'a[data-public-list]':'button[data-action]')?b:null
   for(const fn of events.click)fn({button:0,preventDefault(){},target:b})
  }
  const search=q=>{el('#query').value=q;el('#query').dispatchEvent(new Event('input'))}
  assert.ok(h().includes('Vista simple')&&h().includes('home-links'),h().slice(0,185))
  assert.equal(seen[0][0].onda.tab,'full')
  search('manana 2000')
  assert.ok(h().includes('Mañana')&&!h().includes('Bailar'))
  search('luz')
  click('search-tab','artist')
  assert.ok(h().includes('playtile round')&&h().includes('Luz'))
  click('search-tab','')
  search('viaje')
  assert.ok(h().includes('data-public-list')&&!h().includes('music-search-link'))
  click(null,code,true)
  assert.ok(h().includes('Todos los artistas')&&h().includes('id="filtered-tracks"'))
  assert.equal(play[0],'/api/listen/'+tracks[0].code+'/audio')
  el('#lf-artist').value='Luz'
  el('#lf-artist').onchange()
  assert.ok(el('#filtered-tracks').innerHTML.includes('Bailar')&&!el('#filtered-tracks').innerHTML.includes('Mañana'))
  assert.equal(play.length,1)
  click('play-set','table')
  assert.equal(play[1],'/api/listen/'+tracks[1].code+'/audio')
  click('home')
  assert.ok(h().includes('Vista simple'))
  assert.equal(play.length,2)
  assert.match(h(),/Playlists automáticas/)
  click('automaticas')
  assert.match(h(),/data-am-play="estilo.house"/)
  click('automatic','estilo.house')
  assert.match(h(),/Fijar en inicio/)
  assert.equal(seen.at(-1)[1],'https://music.test/?automatica=estilo.house')
  assert.equal(play.at(-1),'/api/listen/'+tracks[0].code+'/audio')
  click('pin-automatic','estilo.house')
  click('home')
  assert.match(h(),/am-pins/)
})
