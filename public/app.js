import {acousticPanel} from './acoustic-panel.js?v=28'
import {acousticSamples} from './acoustic-samples.js?v=26'
import {personalMusic} from './personal.js?v=31'
import {simpleStart,isSimple,initialHome,resolvePublicLists} from './easy.js?v=33'
import {playlistFilter} from './list-search.js?v=33'
import {mixCache} from './automatic.js?v=33'
import {mixShelf} from './mix-shelf.js?v=33'
import {createStats} from './stats.js?v=25'
import {meter,deviceMode,enabled,setEnabled} from './meter.js?v=19'
import {loadDirectory,readPublicTracks,rate,needsCatalog} from './directory.js?v=30'
import {danceStyle,dances,dancePreview,danceClip} from './puppies.js?v=14'
import {playbackFocus,followYouTube} from './playback-focus.js?v=14'
import {demoLists} from './demo-lists.js?v=13'
import {profile,scoped,accountLink,watchSession} from './account.js?v=11'
import {partyStudio,playerQR} from './party.js?v=11'
import {musicStudio,studioStrip} from './studio.js?v=26'
import {shareLinks} from './sharing.js?v=25'
import {icon} from './icons.js?v=24'
import {miniPlayer} from './mini.js?v=24'
import {openPortable,openAccess,installPrompt} from './portable.js?v=23'
import {savedMusic,prepareOffline} from './saved.js?v=25'
import {LinkedLists,mediaIDs,mediaKey,accountList,isVideo,linkName,urlsFor,videoTitle} from './youtube.js?v=6'
import {Cloud,combineTracks,request} from './cloud.js?v=25'
import {reviewCorrections} from './corrections.js?v=11'
import {reviewContribution} from './contribute-all.js?v=16'
import {preflight,MetadataError} from './metadata.js?v=10'
import {importFolder} from './batch.js?v=25'
import {clean,filterSongs,searchMusic,searchLists,matchesLink,matchesText,searchWords} from './search.js?v=32'
import {samples as originalSamples} from './samples.js'
const samples=originalSamples.map(t=>({...t,acoustic:acousticSamples[t.id]}))
import {Player} from './player.js?v=31'
import {catalog,suggest,genreOptions} from './discover.js?v=14'
import {musicLink,readRoute} from './links.js?v=33'
import {openMixer} from './mixer.js?v=26'
import {requestBoard} from './requests.js?v=11'
import {deviceControls} from './devices.js?v=24'
import * as library from './library.js?v=25'

const $=s=>document.querySelector(s), all=s=>[...document.querySelectorAll(s)]
installPrompt()
const content=$('#content'), dialog=$('#dialog'), query=$('#query'), menu=$('#menu')
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const clock=s=>`${Math.floor((s||0)/60)}:${String(Math.floor((s||0)%60)).padStart(2,'0')}`
const count=n=>`${n} ${n===1?'canción':'canciones'}`
const size=n=>n<1e6?`${Math.ceil(n/1024)} KB`:n<1e9?`${(n/1e6).toFixed(1)} MB`:`${(n/1e9).toFixed(2)} GB`
const dot='<span class="sep"></span>'
const stat=ids=>{
  const seconds=ids.reduce((s,id)=>s+(get(id)?.duration||0),0), m=Math.round(seconds/60)
  return count(ids.length)+(seconds?dot+(m>=60?Math.floor(m/60)+' h '+m%60+' min':m?m+' min':Math.round(seconds)+' s'):'')
}
const cmd=(action,id='')=>`data-action="${action}" data-id="${esc(id)}"`
const ib=(action,label,glyph,id='',cls='ico',sz=20,fill=false)=>`<button ${cmd(action,id)} class="${cls}" title="${esc(label)}" aria-label="${esc(label)}">${icon(glyph,sz,fill)}</button>`
const btn=(action,text,glyph='',id='',cls='')=>`<button class="btn ${cls}" ${cmd(action,id)}>${glyph?icon(glyph,18):''}${esc(text)}</button>`
const option=(action,text,glyph,id='',cls='')=>`<button class="option ${cls}" ${cmd(action,id)}>${icon(glyph,19)}${esc(text)}</button>`
const prefs={dogs:'sometimes',dogStyle:'rotate',favs:[],dislikes:[],recents:[],lists:[],demo:true,profile:'Mi perfil',sort:'added'}
try{Object.assign(prefs,JSON.parse(localStorage.getItem(scoped('onda-library')))||{})}catch{}
prefs.dogStyle=danceStyle(prefs.dogStyle)
if(!Array.isArray(prefs.dislikes))prefs.dislikes=[]
const publisher=document.body.dataset.catalog==='publisher'
let directory=[],catalogError=false,catalogBusy=false,catalogReadAt=0,publicIds=[]
// The entry page can play the listed tracks directly. Deep links and all
// advanced tools continue to use the full, classified catalogue.
let compactDirectory=!location.search||isSimple(initialHome(location.search))
const guest=document.body.dataset.session==='guest'
const accountName=document.body.dataset.accountName||''
const cloud=new Cloud(prefs,syncIndicator)
function signInLink(youtube=false,where=''){
  if(where.startsWith('/?'))return `<a class="sign-in" target="_top" href="${esc(accountLink(document.body.dataset.login,where))}">Iniciar sesión con ChatGPT</a>`
  const url=where==='requests'?document.body.dataset.requestsLogin:where==='devices'?document.body.dataset.devicesLogin:where==='zip'?document.body.dataset.zipLogin:where==='alias'?document.body.dataset.aliasLogin:where==='correction'?document.body.dataset.correctionLogin:
    where==='pc'?document.body.dataset.pcLogin:where==='community'?document.body.dataset.feedLogin:where==='bulk'?document.body.dataset.bulkLogin:youtube?document.body.dataset.ytLogin:document.body.dataset.login
  return `<a class="sign-in" target="_top" href="${esc(url)}">Iniciar sesión con ChatGPT</a>`
}
let deviceStore
try{deviceStore={getItem:k=>localStorage.getItem(scoped(k)),setItem:(k,v)=>localStorage.setItem(scoped(k),v)}}catch{}
watchSession()
const loginButton=$('#enter-chatgpt')
function refreshLogin(){
  loginButton.hidden=!guest
  if(guest)loginButton.href=accountLink(document.body.dataset.login,location.pathname+location.search)
}
refreshLogin()
const linked=new LinkedLists(cloud,deviceStore)
let previewDemos=false,localTracks=[],reading=null,uploadChoice=false,libraryLoaded=false
function save(){
  cloud.trackChanges()
  try{localStorage.setItem(scoped('onda-library'),JSON.stringify(prefs))}
  catch{toast('Este navegador no permite guardar tus preferencias.')}
}
const listFinder=playlistFilter(),automaticShelf=mixShelf(),indexMixes=mixCache()
const automaticLists=()=>indexMixes(byId,prefs.dislikes)
const pinnedKey='automatic-playlists'
let pinned=[]
try{
  const keys=JSON.parse(deviceStore?.getItem(pinnedKey)||'[]')
  if(Array.isArray(keys))pinned=keys.filter(k=>typeof k==='string')
}catch{}
function pinAutomatic(key){
  if(!automaticLists().some(g=>g.id===key))return
  const remove=pinned.includes(key)
  pinned=remove?pinned.filter(k=>k!==key):[key,...pinned]
  let saved=false
  try{if(deviceStore){deviceStore.setItem(pinnedKey,JSON.stringify(pinned));saved=true}}catch{}
  render(true)
  toast(remove?'Se quitó del inicio.':saved?'Fijada en el inicio de este equipo.':'Fijada durante esta sesión.')
}
function autoSection(full=false){
  const groups=automaticLists()
  if(!groups.length){
    if(!full)return ''
    if(catalogBusy||!libraryLoaded)return '<p class="feed-notice" role="status">Cargando playlists automáticas…</p>'
    return empty('Playlists automáticas','Aparecen cuando hay dos canciones distintas de un mismo estilo o artista.','list','library','Ver biblioteca')
  }
  const pins=full?[]:pinned.map(id=>groups.find(g=>g.id===id)).filter(Boolean)
  const links=pins.length?`<div class="am-pins" aria-label="Playlists fijadas">${pins.map(g=>btn('automatic',g.name,'play',g.id)).join('')}</div>`:''
  return links+automaticShelf.view(groups,{layout:full?'browser':'preview',art,pinned,tab:view.tab})
}
let toastTimer, slide=0, view=initialHome(location.search), searchReturn=null, modal='', pending, busy=false
let userTracks=[], avail=[], byId=new Map(), scopes={}, groups=[], heroes=[], dataReady=false
const sharedCache=new Map()
const get=id=>byId.get(id)||sharedCache.get(id)
const playable=()=>[...avail,...localPlayer.queue.filter(id=>sharedCache.has(id)||previewDemos&&!prefs.demo&&get(id)?.demo)]
let videoFocus
const focus=playbackFocus(kind=>{
  if(kind==='mix'){releaseMixer?.interrupt();return}
  if(kind==='youtube'){videoFocus?.pause();return}
  const wasPlaying=localPlayer.playing
  localPlayer.pause()
  if(!player.remote){
    dj.silence()
    if(party.active)party.disarm()
    if(wasPlaying)toast('Pausado. La música sigue en otra pestaña.')
  }
})
const localPlayer=new Player($('#audio'),get,(type,value)=>{
  remotes.localEvent(type)
  if(!player.remote)signal(type,value)
},focus)
let player=localPlayer,mini
localPlayer.external=()=>player
const canSend=id=>!!(get(id)?.cloud||get(id)?.demo||get(id)?.publicCopy)
const remotes=deviceControls({player:localPlayer,get,notify:signal,esc,clock,icon,toast,openModal,top,dialog,canSend,
  change:next=>{player=next;if(dataReady){signal('track');syncVolume();syncControls()}},
  available:async(id,queue=[])=>{
    const ids=[id,...(queue||[])]
    if(ids.some(t=>t?.[0]==='m'&&!canSend(t)))await refreshAccount(true)
    if(ids.some(t=>t?.startsWith('a-')&&!canSend(t)))await loadPublic()
    if(ids.some(t=>/^o[0-8]$/.test(t)&&!canSend(t)))revealSamples()
    return [...byId.keys()].filter(canSend)
  }
})
if(!guest)player=remotes.player
mini=miniPlayer({output:()=>player,icon,clock,coverURL,artHue,
  isFavorite:id=>prefs.favs.includes(id),
  action:action=>act({dataset:{action,id:action==='favorite'?player.id:''}}),
  visibility:value=>remotes.setMini(value),
  artFallback:()=>player.playing&&!reduced.matches&&danceClip(danceNumber,prefs.dogStyle,prefs.dogs)
})
function openMini(){
  if(dialog.open)dialog.close()
  mini.open()
}
function devicesDialog(track=''){
  if(modal==='devices'&&dialog.open&&!track){dialog.close();return}
  remotes.show(track,guest?signInLink(false,'devices'):'')
}
const lists=()=>[...prefs.lists,...(prefs.demo?demoLists:[])]
const findList=id=>lists().find(l=>l.id===id)||(previewDemos?demoLists.find(l=>l.id===id):undefined)
const published=()=>publicIds.slice()
const visible=ids=>ids.filter(id=>byId.has(id))
function refreshTracks(){
  userTracks=combineTracks(localTracks,cloud.tracks)
  syncIndicator()
  const mine=new Set(userTracks.filter(t=>t.cloud&&t.catalogCode).map(t=>t.catalogCode))
  const raw=[...userTracks,...directory.filter(t=>t.cloud?!cloud.version:!mine.has(t.catalogCode)),...(prefs.demo?samples:[])]
  const tracks=compactDirectory?raw:catalog(raw)
  byId=new Map(tracks.map(t=>[t.id,t]))
  publicIds=tracks.filter(t=>t.catalogCode&&(t.publicCopy||publisher&&t.cloud))
    .sort((a,b)=>b.added-a.added).map(t=>t.id)
  avail=[...byId.keys()]
  if(previewDemos)revealSamples()
}
function toast(msg){
  mini?.message(msg)
  const el=$('#toast')
  clearTimeout(toastTimer)
  el.textContent=msg
  el.hidden=false
  toastTimer=setTimeout(()=>el.hidden=true,3500)
}
// Share a single URL across all rows that use the same embedded artwork.
const coverCache=new Map()
function coverURL(t){
  if(!t?.cover?.startsWith('data:image/jpeg;base64,')||!t.id)return t?.cover
  const old=coverCache.get(t.id)
  if(old?.source===t.cover)return old.url
  if(old)URL.revokeObjectURL(old.url)
  const data=atob(t.cover.slice(t.cover.indexOf(',')+1))
  const bytes=new Uint8Array(data.length)
  for(let i=0;i<data.length;i++)bytes[i]=data.charCodeAt(i)
  const url=URL.createObjectURL(new Blob([bytes],{type:'image/jpeg'}))
  coverCache.set(t.id,{source:t.cover,url})
  return url
}
function artHue(t){
  return [...(t?.album==='Sin álbum'?t?.title:t?.album)||t?.name||'Música'].reduce((a,c)=>(a*31+c.charCodeAt(0))%360,0)
}
function art(t,cls='',defer=false){
  if(t?.cover)return `<span class="art ${cls}"><img alt="" loading="lazy" decoding="async" draggable="false" ${defer?'fetchpriority="low" data-cover':'src'}="${esc(coverURL(t))}"></span>`
  const hue=artHue(t)
  return `<span class="art placeholder ${cls}" style="--h:${hue}">${t?.title?'<span class="vinyl"></span>':icon('list','46%')}</span>`
}
const meta=t=>`<span class="meta"><b>${esc(t.title)}</b><span>${esc(t.artist)}</span></span>`
function heart(id){
  if(id==='remote')return ''
  if(get(id)?.community)return ib('enqueue','Agregar a la cola','queue',id)
  const on=prefs.favs.includes(id)
  return ib('favorite',on?'Quitar de favoritos':'Agregar a favoritos','heart',id,'ico heart'+(on?' on':''),19,on)
}
function nav(){
  const tabs=[['home','Inicio','home'],['library','Mi biblioteca','library'],['favorites','Favoritos','heart'],['community','Comunidad','community'],['recent','Recientes','history'],['stats','Estadísticas','stats'],['motor','Motor de sonido','wave']]
  const current=view.page==='directory'?'library':view.page==='suggestion'?'lists':view.page==='requests'?'community':['group','hero'].includes(view.page)?'library':['playlist','public-list','automaticas','automatic'].includes(view.page)?'lists':view.page
  function entry([id,name,g],mobile){
    const active=id===current
    return `<button class="nav-item ${mobile?'':'nav'} ${active?'active':''}" ${cmd(id)} ${active?'aria-current="page"':''}>${icon(g,mobile?21:22,active&&['home','favorites'].includes(id))}${mobile&&id==='library'?'Biblioteca':name}</button>`
  }
  $('#nav').innerHTML=tabs.map(t=>entry(t,false)).join('')
  $('#mobile-nav').innerHTML=[...tabs.slice(0,4),['lists','Playlists','list']].map(t=>entry(t,true)).join('')
  const linkedSide=linked.items.map(l=>`<button class="shortcut" ${cmd('yt-open',l.id)}>${linkedArt(l)}<span>${esc(l.name)}</span></button>`).join('')
  $('#side-lists').innerHTML=linkedSide+lists().map(l=>`<button class="shortcut ${view.page==='playlist'&&view.key===l.id?'active':''}" ${cmd('playlist',l.id)}>${art(get(visible(l.ids)[0])||l)}<span>${esc(l.name)}</span></button>`).join('')||`<button class="shortcut" ${cmd('create')}>${icon('plus')}Crear playlist</button>`
  $('.avatar').title=guest?'Ajustes de perfil':'ChatGPT · '+(accountName||profile.slice(0,6))+' · Ajustes de perfil'
  $('.avatar').textContent=(prefs.profile==='Mi perfil'&&accountName?accountName:prefs.profile).split(/\s+/).slice(0,2).map(t=>t[0]).join('').toUpperCase()||'M'
}
function go(page,key='',tab='',replace=false){
  view={page,key,tab}
  if(page!=='search')endSearch()
  if(page==='home'){
    slide=0
    if(tab!=='simple')personal.refresh()
    else {personal.browse();if(!compactDirectory)refreshDirectoryIfStale()}
  }
  if(page==='taste')personal.refresh(true)
  if(page==='motor')motor.select(key)
  if(page==='lists')personal.browse(false,true)
  if(['playlist','public-list','automatic'].includes(page))listFinder.open('',[])
  if(page==='radio'||page==='djia')personal.refresh()
  if(page==='directory'||page==='automaticas')refreshDirectoryIfStale()
  const target=page==='home'&&tab==='simple'?'/?simple=1':page==='easy-list'||page==='public-list'?'/?lista='+encodeURIComponent(key):
    page==='automaticas'?'/?automaticas=1':page==='automatic'?musicLink(location.origin,page,key):
    page==='stats'?'/?estadisticas=1'+analytics.audienceQuery+(key?'&tema='+encodeURIComponent(key):''):['playlist','track','suggestion','shared'].includes(page)?musicLink(location.origin,page,key):
    page==='party'&&key?'/?jam='+encodeURIComponent(key):page==='radio'&&key?'/?radio='+encodeURIComponent(key):
    page==='library'&&tab==='category'?'/?generos=1':({motor:'/?motor=1',taste:'/?gustos=1',directory:'/?catalogo=1',party:'/?fiesta=1',djia:'/?djia=1',radio:'/?radio=1',requests:'/?pedidos=1',lists:'/?listas=1',community:'/?comunidad=1'}[page]||'/')
  history[replace?'replaceState':'pushState']({onda:view},'',target)
  render()
  window.scrollTo(0,0)
}
function endSearch(){
  query.value=''
  searchReturn=null
  $('header').classList.remove('searching')
  $('#clear-search').hidden=true
  $('kbd').hidden=false
  query.blur()
}
function clearSearch(){
  view=searchReturn||view
  endSearch()
  render()
}
function searchUI(){
  if(isSimple(view)){
    const input=$('#eh-search')||$('#lf-query')
    if(input){input.focus();return}
    go('home','','full')
  }
  $('header').classList.add('searching')
  $('#clear-search').hidden=false
  $('kbd').hidden=true
  query.focus()
}
function librarySearch(q){
  const shelves=personal.publicLists()
  const words=searchWords(q)
  const hits=words.length?automaticLists().filter(g=>matchesText(g.name,words)):[]
  const matches=searchLists(lists(),shelves.pages,q)
  for(const g of hits)matches.push({id:g.id,automatic:true,name:g.name,count:g.ids.length})
  const result=searchMusic(avail,q,get,{
    savedVideo:linked.items.some(item=>matchesLink(item.name,q)),savedList:matches.length>0,
    pending:!libraryLoaded||catalogBusy||shelves.browsing||shelves.next!==null&&!shelves.problem,
    offline:navigator.onLine===false,
    unavailable:catalogError||shelves.problem||!guest&&(!cloud.version||!cloud.active)
  })
  return {...result,lists:matches}
}
function searchMoreLists(){
  const state=personal.publicLists()
  if(view.page==='search'&&!state.browsing&&!state.problem&&state.next!==null)personal.browse(true)
}
function searchTabs(tab){
  const options=[['','Todo'],['song','Canciones'],['artist','Artistas'],['album','Álbumes'],['lists','Playlists'],['category','Géneros']]
  return `<div class="tabs find-tabs" role="group" aria-label="Filtrar resultados">${options.map(([id,name])=>
    `<button class="btn ${id===tab?'active':''}" ${cmd('search-tab',id)} aria-pressed="${id===tab}">${name}</button>`).join('')}</div>`
}
function searchShelves(items,showAll){
  if(!items.length)return ''
  const shown=showAll?items:items.slice(0,4)
  return `<section class="find-shelves" aria-label="Playlists encontradas"><div class="head-row"><h2>Playlists</h2>
    ${shown.length<items.length?`<button class="text-btn" ${cmd('search-tab','lists')}>Ver todas (${items.length})</button>`:''}</div>
    <div class="public-grid">${shown.map(l=>{
      const content=`<span class="find-icon">${icon('list',23)}</span><span class="meta"><b>${esc(l.name)}</b><span>${l.automatic?'Automática':l.code?'Pública':'Mi playlist'} · ${count(l.count)}</span></span>${icon('right',17)}`
      return l.code?`<a class="public-item" href="/?lista=${encodeURIComponent(l.code)}" data-public-list="${esc(l.code)}">${content}</a>`:
        `<button class="public-item" ${cmd(l.automatic?'automatic':'playlist',l.id)}>${content}</button>`
    }).join('')}</div></section>`
}
function searchOption(result,term){
  return `<p role="status">${esc(result.message)}</p>`+(result.url?`
    <a class="music-search-link" href="${esc(result.url)}" target="_blank" rel="noopener noreferrer">
      ${icon('yt',38)}<span class="meta"><b>Buscar en YouTube Music</b><span dir="auto">${esc(term.trim())}</span></span>
      ${icon('search',20)}
    </a>${btn('request-new','Pedir en Comunidad','plus',term,'ask-missing')}`:'')
}
function submitSearch(){
  const term=query.value
  if(!term.trim())return
  if(mediaKey(term))return openPastedLink(term)
  const result=librarySearch(term)
  // Stay in the original tab for local hits. Open the same link as a tap,
  // synchronously with the keyboard action, only for a confirmed miss.
  if(view.page!=='search'||view.key!==term)query.dispatchEvent(new Event('input'))
  const link=$('.music-search-link')
  if(!view.tab&&result.automatic&&link?.href===result.url)link.click()
  if(libraryLoaded)query.blur()
}
query.addEventListener('input',()=>{
  if(!searchReturn)searchReturn=view
  view=query.value.trim()?{page:'search',key:query.value,tab:view.page==='search'?view.tab:''}:searchReturn
  searchMoreLists()
  $('#clear-search').hidden=false
  $('kbd').hidden=true
  render();window.scrollTo(0,0)
})
query.addEventListener('focus',searchUI)
query.addEventListener('blur',()=>{
  if(!query.value.trim()&&!matchMedia('(max-width:710px)').matches){$('#clear-search').hidden=true;$('kbd').hidden=false}
})
addEventListener('popstate',e=>{
  if(dialog.open)dialog.close()
  endSearch()
  view=e.state?.onda||initialHome(location.search)
  render()
})
function buildHeroes(){
  const own=userTracks.length>0
  const first={name:own?'Mi colección':'Hora dorada',label:own?'Tu biblioteca':'Mix destacado',ids:own?userTracks.map(t=>t.id):avail,art:'img/sunset.webp',demo:!own}
  const others=lists().filter(l=>visible(l.ids).length).slice(0,2).map(l=>({...l,ids:visible(l.ids),label:'Playlist',art:coverURL(get(visible(l.ids)[0]))||'img/sunset.webp'}))
  if(others.length<2&&visible(prefs.favs).length)others.push({name:'Favoritos',ids:visible(prefs.favs),label:'Tu selección',art:coverURL(get(visible(prefs.favs)[0]))||'img/sunset.webp'})
  const open=published()
  const directoryHero={name:'Catálogo público',label:'Música para todos',ids:open,art:'img/sunset.webp',directory:true}
  heroes=open.length?(own?[first,directoryHero,...others.slice(0,1)]:[directoryHero,...others]):[first,...others]
  if(slide>=heroes.length)slide=0
}
function hero(){
  const h=heroes[slide]
  return `<section class="hero ${slide&&h.art!=='img/sunset.webp'?'alt':''}" aria-label="Selección destacada">
    <div class="hero-bg" style="background-image:url('${esc(h.art)}')"></div>
    <div class="hero-copy">
      <div class="eyebrow">${icon('wave',20)}${h.label}</div>
      <h1><button class="clip" ${cmd('open-hero',slide)}>${esc(h.name)}</button></h1>
      <p>${stat(h.ids)}${h.demo?`<span class="sep sample-label"></span><span class="sample-label">Música de muestra</span>`:''}</p>
      <div class="actions">${btn('play-set','Reproducir','play','hero','primary play-set')}${ib('shuffle-set','Reproducción aleatoria','shuffle','hero','circle',21)}${btn('mixer','Mesa DJ','wave','','mix-open')}</div>
    </div>
    ${heroes.length>1?`<div class="pager">${heroes.map((h,i)=>`<button aria-label="Ver ${esc(h.name)}" ${cmd('slide',i)}><span class="${slide===i?'selected':''}"></span></button>`).join('')}</div>`:''}
  </section>`
}
function card(id){
  const t=get(id)
  return `<div class="card" data-track="${id}">
  <button ${cmd('song',id)} data-scope="rail" aria-label="Reproducir ${esc(t.title)} de ${esc(t.artist)}">
    ${art(t).replace('</span>',`<span class="playball">${icon('play',19)}</span></span>`)}
    <b>${esc(t.title)}</b><span class="artist">${esc(t.artist)}</span>
  </button>${ib('more','Opciones de '+t.title,'dots',id,'ico more',18)}</div>`
}
let rowLimit=120
function rows(ids,limit=rowLimit){
  scopes.table=ids
  return `<div class="list"><div class="columns"><span class="num">#</span><span>Título</span><span>Álbum</span><span></span><span class="head-icon" title="Duración">${icon('clock',16)}</span><span></span></div>
    ${ids.slice(0,limit).map((id,i)=>{
      const t=get(id),tag=`${cmd('song',id)} data-scope="table"`
      return `<div class="row${prefs.dislikes.includes(id)?' disliked':''}" data-track="${id}">
        <button class="num" ${tag} aria-label="Reproducir ${esc(t.title)}"><span class="index">${i+1}</span><i class="hover-icon">${icon('play',16)}</i></button>
        <button class="info" ${tag}>${art(t)}${meta(t)}${locationIcon(t)}</button>
        ${t.community?`<span class="album clip">${esc(t.album)}</span>`:`<button class="album clip" ${cmd('album',id)}>${esc(t.album)}</button>`}
        ${view.page==='favorites'&&view.tab==='less'?lessButton(id):heart(id)}<span class="dur">${clock(t.duration)}</span>${ib('more','Opciones de '+t.title,'dots',id)}
      </div>`
    }).join('')}</div>${view.page!=='home'&&ids.length>limit?'<button class="btn show-more" data-action="more-rows">Mostrar más canciones</button>':''}`
}
function empty(title,text,glyph='note',action='import',label='Importar MP3'){
  return `<section class="empty">${icon(glyph,42)}<h2>${esc(title)}</h2><p>${esc(text)}</p>${action?btn(action,label,action==='import'?'upload':action==='create'?'plus':'','','primary'):''}</section>`
}
function linkedArt(item){
  let h=0
  for(const ch of item.id)h=(h*31+ch.charCodeAt(0))%360
  return `<span class="art linked-art" aria-hidden="true" style="--h:${h}"><i></i>${icon('play',16)}</span>`
}

function linkedSection(page,q=''){
  const matches=linked.items.filter(item=>!q||matchesLink(item.name,q))
  if(page==='search'&&!matches.length)return ''
  const limited=page==='home'&&matches.length>3
  const rows=(limited?matches.slice(0,3):matches).map(item=>`<div class="linked-row">
    <button class="linked-open" ${cmd('yt-open',item.id)} aria-label="Abrir ${esc(item.name)} en Música">
      ${linkedArt(item)}<span class="meta"><b>${esc(item.name)}</b><span>${isVideo(item.id)?'Video de YouTube':'Playlist de YouTube'}${item.local?' · Solo acá':''}</span></span>
    </button>
    ${ib('yt-more','Opciones de '+item.name,'dots',item.id)}
  </div>`).join('')
  return `<section class="yt-section yt-${page} ${matches.length?'has-links':''}" aria-label="YouTube Music">
    <div class="yt-heading"><h2>${icon('yt',28)}YouTube Music</h2>
      ${btn('yt-add','Pegar enlace','link','','yt-add')}</div>
    ${rows?`<div class="linked-grid">${rows}</div>`:''}
    ${limited?`<button class="text-btn yt-all" ${cmd('lists')}>Ver todo (${matches.length})</button>`:''}
  </section>`
}
function youtubeMenu(button,id){
  const item=linked.get(id)
  if(!item)return
  showMenu(button,option('copy-yt','Copiar enlace','link',id)+option('yt-open',isVideo(id)?'Abrir video':'Abrir playlist','play',id)+
    (item.local?option('yt-sync',guest?'Sincronizar con mi cuenta':'Subir a mi cuenta','cloud',id):'')+
    option('yt-rename','Cambiar nombre','edit',id)+
    option('yt-remove','Quitar de Música','trash',id,'danger'))
}
function linkDialog(id='',initial='',alias=''){
  const item=id?linked.get(id):null
  if(id&&!item)return
  openModal('yt-link',top(item?'Cambiar nombre':'YouTube y YouTube Music')+`
  <form id="yt-form" data-key="${esc(id)}" novalidate>
    ${item?'':`<p>En el video, la canción o la playlist, tocá <b>Compartir</b> y después <b>Copiar enlace</b>.</p>
    <label for="yt-url">Enlace de YouTube o YouTube Music</label>
    <div class="yt-url-wrap">
      <input class="field" id="yt-url" name="url" inputmode="url" type="text" maxlength="4096" autocapitalize="none" autocorrect="off" autocomplete="off" spellcheck="false" enterkeyhint="go" placeholder="Pegá el enlace acá" aria-describedby="yt-hint yt-error" value="${esc(initial)}">
      <button type="button" class="yt-paste" data-action="yt-paste" title="Pegar desde el portapapeles" aria-label="Pegar desde el portapapeles">${icon('clipboard',20)}</button>
    </div>
    <div id="yt-choice" role="group" aria-label="Contenido del enlace" hidden>
      <button type="button" value="video" aria-pressed="true">${icon('play',17)}Solo el video</button>
      <button type="button" value="playlist" aria-pressed="false">${icon('list',17)}Toda la playlist</button>
    </div>
    <p id="yt-hint" class="minor" aria-live="polite"></p>`}
    <label>Nombre${item?'':' (opcional)'}<input class="field" name="name" placeholder="${isVideo(id)?'Título del video':'Nombre para tu biblioteca'}" maxlength="80" autocomplete="off" value="${esc(item?.name||alias)}"></label>
    <p id="yt-error" class="yt-error" role="alert" hidden></p>
    <button class="btn primary wide-btn" type="submit" id="yt-save">${item?'Guardar':'Guardar y abrir'}</button>
    ${item?'':`<button type="button" class="btn wide-btn" id="yt-preview" data-action="yt-preview" hidden>Abrir sin guardar</button>`}
    ${!item&&guest?`<p class="yt-guest">Se guarda en este navegador. Iniciá sesión para sincronizarlo con tus otros dispositivos.</p>${signInLink(true)}`:''}
    ${item?'':`<button class="btn wide-btn" type="submit" id="yt-local" hidden>Guardar solo en este dispositivo</button>`}
  </form>`,'yt-form-panel')
  const input=$('#yt-url')
  if(!input){$('#yt-form [name=name]').select();return}
  input.addEventListener('input',()=>linkHint())
  $('#yt-choice').addEventListener('click',event=>{
    const choice=event.target.closest('button')
    if(choice)linkHint(choice.value)
  })
  $('#yt-form .sign-in')?.addEventListener('click',()=>{
    const id=chosenLink()
    if(!id)return
    try{sessionStorage.setItem('onda-yt-draft',JSON.stringify({time:Date.now(),id,name:$('#yt-form [name=name]').value.trim()}))}catch{}
  })
  if(initial)linkHint()
  else input.focus()
}
function chosenLink(){
  return mediaKey($('#yt-url').value,$('#yt-choice [aria-pressed=true]')?.value)
}
function suggestTitle(id,field,label){
  const request=new AbortController()
  const timeout=setTimeout(()=>request.abort(),3500)
  const cancel=()=>request.abort()
  field.addEventListener('input',cancel,{once:true})
  field.suggestionReady=videoTitle(id,request.signal).then(title=>{
    if(!title||!field.isConnected||request.signal.aborted||field.dataset.key!==id||field.value)return
    field.value=title
    field.dataset.suggestion=title
    if(label)label.textContent=title
  }).finally(()=>{
    clearTimeout(timeout)
    field.removeEventListener('input',cancel)
  })
}
function linkHint(choice='video'){
  const input=$('#yt-url'),options=mediaIDs(input.value),selector=$('#yt-choice')
  selector.hidden=!(options.video&&options.playlist)
  for(const b of selector.children)b.setAttribute('aria-pressed',String(b.value===choice))
  const id=chosenLink(),item=linked.get(id)
  $('#yt-error').hidden=true
  input.removeAttribute('aria-invalid')
  const type=isVideo(id)?'Video':'Playlist'
  $('#yt-hint').textContent=item?'Ya guardaste «'+item.name+'».':
    !id?'':!selector.hidden?'El enlace incluye un video y una playlist.':
    accountList(id)?'Esta lista personal se abre en YouTube Music.':type+' de YouTube'
  $('#yt-save').textContent=item?(item.local&&!guest?'Guardar en mi cuenta':isVideo(id)?'Abrir video':'Abrir playlist'):'Guardar y abrir'
  const name=$('#yt-form [name=name]')
  name.parentElement.hidden=!!item
  name.placeholder=isVideo(id)?'Título del video':'Nombre para tu biblioteca'
  if(name.dataset.key!==id){
    if(name.dataset.suggestion===name.value)name.value=''
    delete name.dataset.suggestion
    name.dataset.key=id
    if(isVideo(id)&&!item&&!name.value)suggestTitle(id,name)
  }
  $('#yt-preview').hidden=!id||!!item
  $('#yt-local').hidden=true
}
function openPastedLink(value){
  const {video,playlist}=mediaIDs(value)
  clearSearch()
  if(video&&!playlist)return openYouTube(video,{name:''})
  linkDialog('',value.trim())
}
function previewLink(){
  const id=chosenLink()
  if(id)openYouTube(id,{name:$('#yt-form [name=name]').value.trim()})
}
async function pasteLink(){
  const input=$('#yt-url')
  if(!input)return
  try{
    const pasted=await navigator.clipboard.readText()
    if(!pasted)throw Error()
    if(!input.isConnected)return
    input.value=pasted.trim()
    linkHint()
    if(!chosenLink())throw Error()
    input.blur()
  }catch{
    if(!input.isConnected)return
    input.focus()
    input.select()
    $('#yt-hint').textContent='Mantené presionado el campo y elegí Pegar para ingresar el enlace.'
  }
}
query.addEventListener('paste',e=>{
  const pasted=e.clipboardData?.getData('text/plain')?.trim()
  if(pasted&&mediaKey(pasted)){
    e.preventDefault()
    openPastedLink(pasted)
  }
})
async function submitYouTube(f,form,localOnly){
  const saveBtn=f.querySelector('#yt-save')
  if(saveBtn.disabled)return
  const editing=f.dataset.key,id=editing||chosenLink(),field=f.querySelector('[name=name]')
  const name=form.get('name').trim()
  const error=f.querySelector('#yt-error'),input=f.querySelector('#yt-url')
  const showError=message=>{error.textContent=message;error.hidden=false}
  if(!id){
    input.setAttribute('aria-invalid','true')
    input.focus()
    return showError('Pegá un enlace válido de YouTube o YouTube Music para un video, una canción o una playlist.')
  }
  if(editing&&!name)return showError('Escribí un nombre.')
  const item=linked.get(id)
  if(!editing&&item&&(!item.local||guest||localOnly))return openYouTube(id)
  const label=saveBtn.textContent
  const buttons=f.querySelectorAll('input,button')
  buttons.forEach(b=>b.disabled=true)
  error.hidden=true
  saveBtn.textContent='Guardando…'
  try{
    if(!name&&!item&&isVideo(id))await field.suggestionReady
    if(!f.isConnected||!dialog.open)return
    await linked.change(editing?'rename':'add',id,editing?name:item?.name||field.value.trim(),editing?!!item?.local:guest||localOnly)
    render(true)
    if(!f.isConnected||!dialog.open)return
    if(editing){dialog.close();toast('Nombre actualizado.')}
    else openYouTube(id)
  }catch(e){
    if(!f.isConnected)return
    showError(e.message||'No se pudo guardar el enlace.')
    if(!editing&&!localOnly&&!guest)f.querySelector('#yt-local').hidden=false
  }finally{
    if(f.isConnected){
      buttons.forEach(b=>b.disabled=false)
      saveBtn.textContent=label
    }
  }
}
function openYouTube(id,preview){
  const item=linked.get(id)
  if(!item&&!preview)return toast('Este enlace ya no está disponible.')
  const {embed,canonical,youtube}=urlsFor(id,location.origin)
  const video=isVideo(id),direct=accountList(id)
  const name=item?.name||preview?.name||linkName(id)
  const status=item?(item.local?'En este dispositivo':'En tu cuenta'):'Sin guardar'
  const external=(url,text)=>`<a class="btn" rel="noopener noreferrer" href="${esc(url)}" target="_blank">${text}</a>`
  if(localPlayer.playing)localPlayer.pause()
  const watchURL=new URL(embed)
  watchURL.searchParams.set('enablejsapi','1')
  openModal('yt-player',`<div class="dialog-top">
    <div class="yt-title">${icon('yt',32)}<div class="meta"><b dir="auto">${esc(name)}</b><span id="yt-status">${video?'Video':'Playlist'} · ${status}</span></div></div>
    ${ib('close','Cerrar','close')}</div>
    ${direct?'':`<div class="yt-frame-wrap"><iframe id="musica-youtube" title="YouTube · ${esc(name)}" referrerpolicy="strict-origin-when-cross-origin" src="${esc(watchURL.href)}" allow="encrypted-media; fullscreen; autoplay; picture-in-picture; accelerometer; gyroscope; web-share" allowfullscreen></iframe></div>`}
    ${item?'':`<form id="yt-bookmark" data-key="${esc(id)}">
      <input class="field" name="name" aria-label="Nombre para tu biblioteca" placeholder="${video?'Título del video':'Nombre de la playlist'}" maxlength="80" autocomplete="off" value="${esc(preview.name)}">
      <button class="btn primary" type="submit">${icon('plus',18)}Guardar</button>
      <p role="alert" class="yt-error" hidden></p>
    </form>`}
    <div class="yt-watch-bottom">
      <p id="yt-support" role="status">${direct?'Esta lista personal requiere tu sesión de Google.':video?'Si el video no se reproduce acá, abrilo en YouTube.':'Si la lista es privada, abrila en YouTube Music.'}</p>
      <div class="yt-out">${video?external(youtube,'YouTube'):''}${external(canonical,video?'YouTube Music':'Abrir en YouTube Music')}</div>
    </div>`,'yt-player')
  if(!item&&video&&!preview.name){
    const field=$('#yt-bookmark input')
    field.dataset.key=id
    suggestTitle(id,field,$('.yt-title b'))
  }
  const bottom=$('.yt-watch-bottom')
  bottom.addEventListener('click',event=>{
    if(!event.target.closest('a'))return
    setTimeout(()=>{if(dialog.open&&bottom.isConnected)dialog.close()},0)
  })
  const frame=dialog.querySelector('iframe')
  if(frame){
    videoFocus=followYouTube(frame,focus)
    const fallback=()=>{
      if(!frame.isConnected)return
      videoFocus?.close();videoFocus=null
      frame.parentElement.remove()
      $('#yt-support').textContent='No se pudo cargar el reproductor. Abrí el enlace directamente en YouTube.'
    }
    frame.addEventListener('error',fallback,{once:true})
    const blocked=e=>{if(e.effectiveDirective==='frame-src'&&e.blockedURI?.startsWith('https://www.youtube.com'))fallback()}
    document.addEventListener('securitypolicyviolation',blocked)
    dialog.addEventListener('close',()=>document.removeEventListener('securitypolicyviolation',blocked),{once:true})
  }
}
async function bookmarkYouTube(form){
  const id=form.dataset.key,button=form.querySelector('button'),field=form.querySelector('input')
  if(button.disabled)return
  const error=form.querySelector('.yt-error'),local=guest||form.dataset.local==='true'
  button.disabled=field.disabled=true
  error.hidden=true
  try{
    if(!field.value.trim())await field.suggestionReady
    if(!form.isConnected||!dialog.open)return
    if(!linked.get(id))await linked.change('add',id,field.value.trim(),local)
    const item=linked.get(id)
    render(true)
    if(!form.isConnected||!item)return
    $('.yt-title b').textContent=item.name
    $('#yt-status').textContent=item.local?'Guardado en este dispositivo':'Guardado en tu cuenta'
    form.remove()
  }catch(e){
    if(!form.isConnected)return
    button.disabled=field.disabled=false
    error.hidden=false
    error.textContent=e.message||'No se pudo guardar el enlace.'
    if(!local){
      form.dataset.local='true'
      button.textContent='Guardar acá'
    }
  }
}
async function syncYouTube(id){
  const item=linked.get(id)
  if(!item?.local)return
  if(guest)return linkDialog('',urlsFor(id,location.origin).canonical,item.name)
  try{
    await linked.change('add',id,item.name)
    render(true)
    toast(isVideo(id)?'Video guardado en tu cuenta.':'Playlist guardada en tu cuenta.')
  }catch(e){toast(e.message)}
}
function removeYouTube(id){
  const item=linked.get(id)
  if(!item)return
  ask('Quitar de Música',`Se quitará «${item.name}» de Música. El contenido original seguirá en YouTube.`,'Quitar',async()=>{
    try{
      await linked.change('remove',id,null,!!item.local)
      render(true)
      toast(isVideo(id)?'Video quitado de Música.':'Playlist quitada de Música.')
    }catch(e){toast(e.message)}
  })
}
const recommendations=()=>suggest([...byId.values()],prefs.favs,prefs.recents,prefs.dislikes)
const matchedList=ids=>prefs.lists.find(l=>l.ids.length===ids.length&&l.ids.every((id,i)=>id===ids[i]))
function suggestions(compact=false){
  const picks=recommendations()
  if(!picks.length)return ''
  return `<section class="home-block discover">
    <div class="head-row"><h2>Sugeridas para vos</h2>${compact?'<button class="text-btn" data-action="lists">Ver todas</button>':''}</div>
    <div class="suggestions">${picks.slice(0,compact?4:24).map((item,i)=>`<button ${cmd('suggestion',item.id)}>
      <span class="sleeve hue-${i%6}">${icon(i%2?'wave':'disc',28)}</span>
      <span class="meta"><b>${esc(item.name)}</b><span>${count(item.ids.length)}</span></span></button>`).join('')}</div></section>`
}
function savePick(key,share=false){
  const item=recommendations().find(p=>p.id===key)
  if(!item)return
  const same=matchedList(item.ids)
  const id=same?.id||'p'+Date.now()
  if(!same){
    prefs.lists.unshift({id,publish:!guest,syncSamples:!guest,name:item.name,ids:item.ids})
    save()
  }
  go('playlist',id)
  if(share)sharing.openPlaylist(id)
  else if(!same)toast('Playlist guardada en tu biblioteca.')
}
function home(){
  const back=party.active?btn('party','Volver a la Jam · '+party.name,'jam','','back-live'):dj.active?btn(dj.active,dj.active==='radio'?'Volver a la radio en vivo':'Volver al DJ con IA','wave',dj.active==='radio'?dj.seed:'','back-live'):''
  if(!avail.length&&catalogBusy)return '<p class="feed-notice" role="status">Cargando catálogo público…</p>'
  if(!avail.length)return back+studioStrip(icon)+btn('mixer','Mesa DJ','wave','','mix-open')+linkedSection('home')+(linked.items.length?'':empty('Tu música empieza acá','Elegí tus archivos MP3 o arrastralos sobre esta ventana.'))
  scopes.hero=heroes[slide].ids
  const disliked=new Set(prefs.dislikes)
  scopes.rail=[...new Set([...visible(prefs.recents),...visible(prefs.favs),...avail])].filter(id=>!disliked.has(id)).slice(0,24)
  const ordered=userTracks.length||directory.length?avail:[...avail.slice(6),...avail.slice(0,6)]
  return `${hero()}${back}${autoSection()}${studioStrip(icon)}${personal.section(scopes,true)}${suggestions(true)}${linkedSection('home')}
  ${scopes.rail.length?`<section class="home-block">
    <div class="head-row"><h2>En rotación</h2><div class="actions rail-actions">
      ${ib('rail','Anteriores','left','-1','circle',17)}${ib('rail','Siguientes','right','1','circle',17)}
    </div></div>
    <div class="rail">${scopes.rail.map(card).join('')}</div>
  </section>`:''}
  <section class="home-block latest">
    <div class="head-row"><h2>Agregadas recientemente</h2><button class="text-btn" ${cmd('library')}>Ver todo</button></div>
    ${rows(ordered,6)}
  </section>`
}
function getGroups(ids,tab){
  const grouped=new Map()
  for(const id of ids){
    const t=get(id),label=t[tab]||'Sin información',key=clean(label)+(tab==='album'?'_'+clean(t.artist):'')
    if(!grouped.has(key))grouped.set(key,{name:label,ids:[],subtitle:tab==='album'?t.artist:''})
    grouped.get(key).ids.push(id)
  }
  return [...grouped.values()].sort((a,b)=>a.name.localeCompare(b.name,'es'))
}
function tiles(items,tab){
  groups=items
  const shown=view.page==='search'?items.slice(0,rowLimit):items
  return `<div class="grid">${shown.map((l,i)=>{
    const ids=visible(l.ids)
    return `<button class="playtile ${tab==='artist'?'round':''}" ${tab==='lists'?cmd('playlist',l.id):cmd('group',i)}>${art(get(ids[0])||l)}<b>${esc(l.name)}</b><small class="clip">${esc(l.subtitle||count(ids.length))}</small></button>`
  }).join('')}</div>${shown.length<items.length?btn('more-rows','Mostrar más','','','show-more'):''}`
}
function collection(){
  const {page,key,tab}=view
  let title='Mi biblioteca',ids=[...avail],subtitle='',list,extra='',nothing='',section='',controls=''
  switch(page){
    case 'djia':case 'radio':case 'party':return '<div class="studio" id="studio"></div>'
    case 'motor':return motor.view(scopes)
    case 'taste':return personal.section(scopes)
    case 'stats':return '<section class="insight" id="stats" aria-label="Estadísticas de Música"></section>'
    case 'requests':return board.page()
    case 'community':return feedPage()
    case 'directory':{
      title='Catálogo público'
      ids=published()
      section='<p class="minor">Escuchá hasta 24 horas como invitado. Después, iniciá sesión para seguir.</p>'
      extra=btn('share-directory','Copiar enlace','link')+ib('refresh-directory','Actualizar catálogo','refresh','','circle')
      nothing=catalogBusy||publisher&&!libraryLoaded?'<p role="status">Cargando catálogo…</p>':catalogError?empty('No se pudo cargar el catálogo','Revisá tu conexión.','globe','refresh-directory','Reintentar'):empty('Catálogo vacío','Todavía no hay canciones públicas.','globe','home','Volver al inicio')
      break
    }
    case 'library':
      if(!guest)ids=ids.filter(id=>!get(id)?.publicCopy)
      section=`<div class="tabs">${published().length?btn('directory','Catálogo público','globe'):''}${[['','Canciones'],['category','Géneros'],['artist','Artistas'],['album','Álbumes']].map(([k,n])=>btn('tab',n,'',k,(tab||'')===k?'active':'')).join('')}${btn('recent','Recientes','history','','mobile-recent')}</div>`
      if(tab==='category'&&ids.length){
        const categories=getGroups(ids,tab).sort((a,b)=>b.ids.length-a.ids.length)
        groups=categories
        controls=`<p class="minor genre-note">Según el género del MP3 y las pistas del título o artista. Podés corregirlo en Editar información.</p><div class="suggestions genres">${categories.map((g,i)=>`<button ${cmd('group',i)}><span class="sleeve hue-${i%6}">${icon('wave',24)}</span><span class="meta"><b>${esc(g.name)}</b><span>${count(g.ids.length)}</span></span></button>`).join('')}</div>`
      }else if(tab&&ids.length)controls=tiles(getGroups(ids,tab),tab)
      else{
        if(prefs.sort!=='added')ids.sort((a,b)=>get(a)[prefs.sort].localeCompare(get(b)[prefs.sort],'es'))
        extra=`<label class="sort">${icon('sort',17)}<select aria-label="Ordenar canciones" id="sort">${[['added','Recientes'],['title','Título'],['artist','Artista'],['album','Álbum']].map(([k,t])=>`<option value="${k}" ${prefs.sort===k?'selected':''}>${t}</option>`).join('')}</select><i>${icon('down',16)}</i></label>`
      }
      break
    case 'favorites':
      section=`<div class="tabs taste-tabs">${btn('favorites','Me gusta','heart','',tab==='less'?'':'active')}${btn('less-list','No me gusta','less','',tab==='less'?'active':'')}</div>`
      if(tab==='less'){
        title='No me gusta'
        if(prefs.dislikes.some(id=>/^o[0-8]$/.test(id)))revealSamples()
        ids=visible(prefs.dislikes)
        section+='<p class="minor taste-hint">El DJ, la radio y las sugerencias omiten estos temas. Tocá el signo menos para volver a recomendarlos.</p>'
        return `<div class="page-head"><h1>${title}</h1>${section}</div>`+(ids.length?rows(ids):empty('Sin canciones marcadas','Elegí «Menos de esta» en el menú de una canción o en el reproductor.','less','library','Ver biblioteca'))
      }
      title='Favoritos';ids=visible(prefs.favs)
      nothing=empty('Todavía no hay favoritos','Marcá el corazón de una canción para guardarla acá.','heart','library','Ver biblioteca')
      break
    case 'recent':
      title='Recientes';ids=visible(prefs.recents)
      extra='<button class="text-btn" data-action="clear-history">Borrar historial</button>'
      nothing=empty('Historial vacío','Acá vas a encontrar las últimas canciones que escuchaste.','history','library','Ver biblioteca')
      break
    case 'lists':
      return `<section class="page-head"><div class="head-row"><h1>Playlists</h1>${btn('create','Crear','plus','','primary')}</div>${!guest?'<p>Las playlists nuevas se publican al sincronizar los temas del catálogo. Podés ocultarlas desactivando su enlace.</p>':''}</section>`+autoSection()+personal.gallery()+suggestions()+linkedSection('lists')+(lists().length?`<section class="mp3-lists"><h2>Mis playlists de MP3</h2>${tiles(lists(),page)}</section>`:'')
    case 'track':case 'shared':{
      const id=page==='shared'?'c-'+key:key
      const t=get(id)
      if(!t)return missingRoute(page,key)
      title=t.title;subtitle=page==='shared'?'Comunidad · '+t.artist:t.artist;ids=[id]
      extra=btn('copy-track','Copiar enlace','link',id)
      break
    }
    case 'automaticas':return autoSection(true)
    case 'automatic':{
      const item=automaticLists().find(g=>g.id===key)
      if(!item){
        if(catalogBusy||!libraryLoaded)return '<p class="feed-notice" role="status">Cargando música…</p>'
        return empty('Selección no disponible','Necesitás al menos dos temas de este artista o estilo en tu catálogo.','list','automaticas','Ver automáticas')
      }
      title=item.name
      ids=item.ids
      subtitle='Playlist automática · '+(item.type==='artista'?'Artista':'Estilo')
      const kept=pinned.includes(key)
      extra=btn('pin-automatic',kept?'Quitar del inicio':'Fijar en inicio',kept?'check':'plus',key)
      if(ids.filter(id=>get(id)?.catalogCode).length>=2)extra+=ib('copy-automatic','Copiar enlace de la playlist automática','link',key,'circle')
      extra+=btn('automaticas','Ver automáticas','list',item.type)
      break
    }
    case 'suggestion':{
      const item=recommendations().find(p=>p.id===key)
      if(!item&&guest)return missingRoute(page,key)
      if(!item)return empty('La selección cambió','Actualizá tus recomendaciones desde Playlists.','list','lists','Ver playlists')
      title=item.name;ids=item.ids;subtitle='Sugerida · '+item.reason
      const saved=matchedList(ids)
      extra=btn('save-pick',saved?'Ver guardada':guest?'Guardar playlist':'Guardar playlist pública',saved?'check':'plus',key)
        +(guest?'':btn('share-pick',saved?'Compartir playlist':'Publicar y compartir','share',key))
        +ib('copy-suggestion','Copiar enlace privado de selección','link',key,'circle')
      break
    }
    case 'public-list':{
      const entry=personal.publicLists().pages.find(l=>l.code===key)
      const [resolved]=resolvePublicLists(entry?[entry]:[],byId.values(),samples)
      if(!resolved?.ready){
        if(catalogBusy||!libraryLoaded)return '<p class="feed-notice" role="status">Cargando la playlist…</p>'
        return `<div class="page-head"><h1>Playlist pública</h1><a class="text-btn" href="/?lista=${encodeURIComponent(key)}">Abrir enlace de la playlist</a></div>`
      }
      ids=resolved.songs.map(t=>t.id)
      if(ids.some(id=>/^o[0-8]$/.test(id)))revealSamples()
      title=resolved.name
      subtitle='Playlist pública'
      extra=btn('lists','Ver playlists','list')
      break
    }
    case 'playlist':
      list=findList(key)
      if(!list)return missingRoute('playlist',key)
      if(list.ids.some(id=>/^o[0-8]$/.test(id)))revealSamples()
      title=list.name;ids=visible(list.ids)
      if(list.published)subtitle='Playlist pública'
      else if(list.hasLink)subtitle='Playlist · Enlace activo'
      if(!list.demo)extra=`${ib('pick','Agregar canciones','add',key,'circle')}${ib('manage','Editar playlist','dots',key,'circle')}${!guest?ib('downloads','Guardar en este dispositivo','download',key,'circle'):''}`
      else subtitle='Playlist de muestra'
      extra+=btn('copy-playlist',list.hasLink?'Copiar o desactivar enlace':'Copiar enlace para compartir','link',key)
      nothing=empty('Playlist vacía','Agregá canciones de tu biblioteca.','list',avail.length?'pick':'import',avail.length?'Agregar canciones':'Importar MP3')
      break
    case 'group':{
      const item=getGroups(avail,tab).find(l=>l.ids.includes(key))
      if(!item)return empty('Sin canciones','Volvé a tu biblioteca.','library','library','Ver biblioteca')
      ids=item.ids;title=item.name;subtitle=tab==='category'?'Género':item.subtitle||'Artista';break
    }
    case 'hero':{
      const item=heroes[key]||heroes[0]
      title=item.name;ids=item.ids;subtitle=item.demo?'Música de muestra':item.label;break
    }
    case 'search':{
      const result=librarySearch(key)
      const type=tab||'',specific=type==='artist'||type==='album'||type==='category'
      const head=`<div class="page-head search-head"><h1>Resultados</h1>${searchTabs(type)}`
      const none=`<p class="search-empty" role="status">No hay coincidencias en este filtro.</p>${btn('search-tab','Ver todo','','','reset-search')}`
      if(specific){
        const found=filterSongs(result.matches,key,get,type)
        const items=getGroups(found,type)
        return head+(items.length?`<p role="status">${items.length} ${items.length===1?'resultado':'resultados'}</p></div>`+tiles(items,type):none+'</div>')
      }
      const shelves=!type||type==='lists'?searchShelves(result.lists,type==='lists'):''
      const links=!type||type==='lists'?linkedSection('search',key):''
      if(type==='lists')return head+(shelves+links||(personal.publicLists().browsing?'<p role="status">Buscando playlists…</p>':none))+'</div>'
      title='Resultados'
      ids=result.matches
      section=searchTabs(type)+shelves+links
      if(!ids.length)return head+(type?none:shelves+links||(result.message?searchOption(result,key):none))+'</div>'
      break
    }
  }
  const filterable=ids.length&&['playlist','public-list','automatic','suggestion','directory'].includes(page)
  if(filterable){
    const filtered=listFinder.open(page+'-'+(key||''),ids.map(get),{automatic:page==='playlist'||page==='public-list',dislikes:prefs.dislikes})
    const table=filtered.map(t=>t.id)
    const actions=btn('play-set','Reproducir','play','table','primary play-set')+ib('shuffle-set','Reproducción aleatoria','shuffle','table','circle')+
      (ids.length>1?btn('mixer','Mezclar','wave','table'):'')
    return `<div class="page-head">${subtitle?`<div class="eyebrow">${esc(subtitle)}</div>`:''}<h1>${esc(title)}</h1>
      <p>${stat(ids)}</p>${section}<div class="actions">${actions}${extra}</div>${listFinder.markup()}</div>
      <div id="filtered-tracks">${rows(table)}</div>`
  }
  return `<div class="page-head">${subtitle?`<div class="eyebrow">${esc(subtitle)}</div>`:''}<h1>${esc(title)}</h1>
    ${ids.length?`<p>${stat(ids)}</p>`:''}
    ${section}
    ${!controls&&(ids.length||list)?`<div class="actions">${ids.length?btn('play-set','Reproducir','play','table','primary play-set')+ib('shuffle-set','Reproducción aleatoria','shuffle','table','circle'):''}${ids.length>1?btn('mixer','Mezclar','wave','table'):''}${extra}</div>`:''}
  </div>`+(controls||(ids.length?rows(ids):nothing||empty('Tu biblioteca está vacía','Importá tus MP3 para empezar a escuchar.')))
}
function adjustRail(){
  const rail=$('.rail')
  if(!rail)return
  const max=rail.scrollWidth-rail.clientWidth
  $('.rail-actions').hidden=max<=2
  $('[data-action=rail][data-id="-1"]').disabled=rail.scrollLeft<=2
  $('[data-action=rail][data-id="1"]').disabled=rail.scrollLeft>=max-2
}
function bindListFilter(){
  const results=$('#filtered-tracks')
  if(!results)return
  const controls=()=>{
    for(const el of all('.page-head [data-id="table"]')){
      el.disabled=!scopes.table.length||el.dataset.action==='mixer'&&scopes.table.length<2
    }
  }
  controls()
  listFinder.bind(content,(songs,launch)=>{
    rowLimit=120
    results.innerHTML=rows(songs.map(t=>t.id))
    controls()
    syncControls()
    if(launch&&songs.length&&!(player.playing&&isContext('table')))playSelection('table',false)
  })
}
function render(keep=false){
  if(!keep)rowLimit=120
  const scroll=keep?$('.rail')?.scrollLeft:0
  menu.hidden=true
  const simple=isSimple(view)
  if(!simple&&compactDirectory){
    loadPublic()
    refreshTracks()
  }
  const focusInfo=keep&&simple?easy.focusInfo():null
  const active=keep&&!simple&&document.activeElement?.closest('.list-find')?document.activeElement:null
  const cursor=active?.selectionStart
  document.body.classList.toggle('easy-mode',simple)
  if(!simple){
    easy.unmount()
    if(keep||view.page!=='search'||!content.querySelector('.find-tabs'))nav()
    if(view.page!=='search')buildHeroes()
  }
  scopes={}
  refreshLogin()
  if(view.page!=='party')party.unmount()
  content.innerHTML=simple?easy.view({page:view.page,key:view.key,state:personal.publicLists(),scopes,
    tracks:byId.values(),samples,ready:dataReady,loading:catalogBusy||!libraryLoaded}):
    view.page==='home'?`<div class="home-links">${btn('lists','Playlists públicas','list')}${btn('simple','Vista simple','user')}</div>`+home():collection()
  if(simple)easy.bind(focusInfo)
  else if(view.page==='motor')motor.bind()
  else if(view.page==='stats')analytics.mount($('#stats'),view.key)
  else if(view.page==='party')party.mount($('#studio'),view.key||'')
  else if(['radio','djia'].includes(view.page))dj.mount($('#studio'),view.page,view.key||'')
  if(!simple)bindListFilter()
  if(!simple&&['home','lists','automaticas'].includes(view.page)){
    automaticShelf.bind(content,g=>openPlaylist(g.id,'automatic'),tab=>go('automaticas','',tab))
  }
  if(active){
    const el=document.getElementById(active.id)
    el?.focus({preventScroll:true})
    if(el&&cursor!=null)el.setSelectionRange(cursor,cursor)
  }
  const rail=$('.rail')
  if(rail){
    if(scroll)rail.scrollLeft=scroll
    rail.addEventListener('scroll',adjustRail,{passive:true})
    adjustRail()
  }
  syncControls()
}
addEventListener('resize',()=>{adjustRail();menu.hidden=true})
function transport(){
  return `<div class="controls">${ib('shuffle','Aleatorio','shuffle','','ico mode',19)}${ib('prev','Anterior','prev','','ico skip',20)}
    ${ib('toggle','Reproducir','play','','playball',23)}${ib('next','Siguiente','next','','ico skip',20)}${ib('repeat','Repetir','repeat','','ico mode',20)}</div>
    <div class="seekline"><span>0:00</span><input type="range" min="0" max="1000" step="1" value="0" class="seek" aria-label="Posición de reproducción"><span>0:00</span></div>`
}
function updateButton(b,label,glyph,sz){
  if(b.title===label&&b.childElementCount)return
  b.title=label
  b.setAttribute('aria-label',label)
  b.innerHTML=icon(glyph,sz)
}
function syncProgress(){
  mini?.progress()
  if(modal==='portable')travelPlayer?.refresh(true)
  const t=player.elapsed, d=player.duration
  for(const el of all('.seek')){
    if(el.matches(':active'))continue
    el.value=d?Math.round(t/d*1000):0
    el.style.setProperty('--pc',(Number(el.value)/10)+'%')
    el.previousElementSibling.textContent=clock(t)
    el.nextElementSibling.textContent=clock(d)
    el.setAttribute('aria-valuetext',clock(t)+' de '+clock(d))
    el.disabled=!d
  }
}
function syncVolume(){
  mini?.volume()
  const range=$('#volume'),level=player.muted?0:player.volume
  range.value=level
  range.style.setProperty('--pc',level*100+'%')
  range.setAttribute('aria-valuetext',Math.round(level*100)+' %')
  updateButton($('[data-action=mute]'),player.muted?'Activar sonido':'Silenciar',player.muted?'muted':'volume',20)
}
function current(){
  mini?.sync()
  const t=player.track
  $('#current').innerHTML=t?`<button ${cmd('expand')} aria-label="Ampliar ${esc(t.title)}">${art(t)}${meta(t)}</button>${lessButton(t.id)}${heart(t.id)}`:`<button ${cmd('import')}>${art()}${meta({title:'Sin canciones',artist:'Importar MP3'})}</button>`
  document.title=t&&player.playing?t.title+' · '+t.artist+' — Música':'Música'
}
function selection(name){
  const hidden=new Set(prefs.dislikes)
  return (scopes[name]||[]).filter(id=>!hidden.has(id))
}
function isContext(name){
  const base=player.base
  const matches=ids=>!!ids.length&&ids.length===base.length&&ids.every((id,i)=>id===base[i])
  return matches(scopes[name]||[])||!!prefs.dislikes.length&&matches(selection(name))
}
function openPlaylist(id,page='playlist'){
  go(page,id)
  if(scopes.table?.length&&!(player.playing&&isContext('table')))playSelection('table',false)
}
function mainToggle(){
  if(!player.playing&&['playlist','public-list','automatic','directory','suggestion','search'].includes(view.page)){
    if(scopes.table?.length&&!isContext('table'))return playSelection('table',false)
    if(scopes.table?.length===0)return toast('No hay canciones con esos filtros.')
  }
  return player.toggle()
}
function playSelection(name,shuffle){
  if(!shuffle&&isContext(name)&&(player.playing||!prefs.dislikes.includes(player.id)))return player.toggle()
  const ids=selection(name)
  if(!ids.length)return toast('Todos estos temas están en No me gusta. Podés elegir uno directamente.')
  if(!player.remote){tasteQueue=name==='taste'?ids:null;tap=null}
  return player.start(ids,null,shuffle)
}
const reduced=matchMedia('(prefers-reduced-motion: reduce)')
let danceTrack='',danceNumber=-1
function dogPreview(style){
  if(reduced.matches)return ''
  return dancePreview(style).map(src=>`<img src="${src}" width="48" height="48" alt="">`).join('')
}
function syncDog(){
  const visible=player.playing&&!player.audio.paused&&danceTrack===player.id&&!reduced.matches
  const src=visible?danceClip(danceNumber,prefs.dogStyle,prefs.dogs):''
  for(const art of all('#current .art, .full-content>.art, .card .art')){
    const existing=art.querySelector('.dancing-pup')
    const card=art.closest('.card')
    if(!src||(card&&!card.classList.contains('is-playing'))){existing?.remove();continue}
    if(existing?.getAttribute('src')===src)continue
    existing?.remove()
    const dog=document.createElement('img')
    dog.alt='';dog.className='dancing-pup';dog.dataset.style=prefs.dogStyle
    dog.decoding='async';dog.src=src
    art.append(dog)
  }
}
reduced.addEventListener?.('change',()=>{
  syncDog()
  const select=$('.dancing select')
  if(select)$('.dancing .dogs').innerHTML=dogPreview(select.value)
})
function syncControls(){
  mini?.sync()
  if(dataReady&&isSimple(view))easy.sync()
  if(modal==='portable')travelPlayer?.refresh()
  const playing=player.playing
  const waiting=player.status==='loading'||player.status==='retrying'
  for(const button of all('.playball[data-action=toggle]')){
    button.classList.toggle('is-buffering',waiting)
    button.setAttribute('aria-busy',String(waiting))
  }
  for(const b of all('.playball[data-action=toggle],.ico[data-action=toggle]'))updateButton(b,playing?'Pausar':'Reproducir',playing?'pause':'play',b.closest('dialog')?29:22)
  for(const b of all('[data-action=shuffle]')){
    b.classList.toggle('on',player.shuffle)
    b.setAttribute('aria-pressed',String(player.shuffle))
    updateButton(b,player.shuffle?'Desactivar aleatorio':'Activar aleatorio','shuffle',20)
  }
  for(const b of all('[data-action=repeat]')){
    b.classList.toggle('on',!!player.repeat)
    b.setAttribute('aria-pressed',String(!!player.repeat))
    updateButton(b,['Repetir la cola','Repetir esta canción','Desactivar repetición'][player.repeat],player.repeat===2?'one':'repeat',20)
  }
  for(const b of all('.play-set')){
    const pause=playing&&isContext(b.dataset.id)
    b.innerHTML=icon(pause?'pause':'play',18)+(pause?'Pausar':'Reproducir')
  }
  for(const el of all('[data-track]')){
    const live=el.dataset.track===player.id&&playing
    if(live===el.classList.contains('is-playing'))continue
    el.classList.toggle('is-playing',live)
    const ball=el.querySelector('.playball'), index=el.querySelector('.index')
    if(ball){ball.classList.toggle('live',live);ball.innerHTML=icon(live?'pause':'play',19)}
    if(index){
      index.dataset.number||=index.textContent
      index.innerHTML=live?`<i class="on">${icon('wave',17)}</i>`:index.dataset.number
      el.querySelector('.hover-icon').innerHTML=icon(live?'pause':'play',16)
    }
    const b=el.querySelector('[data-action=song]')
    if(b)b.setAttribute('aria-label',(live?'Pausar ':'Reproducir ')+get(el.dataset.track)?.title)
  }
  syncDog()
  document.title=player.track&&playing?player.track.title+' · '+player.track.artist+' — Música':'Música'
}
function signal(type,value){
  if(type==='finished'){if(!party.ended())dj.ended();return}
  if(type==='progress')return syncProgress()
  if(['controls','track','playing'].includes(type)){party.update(type,value);dj.update(type,value)}
  if(type==='volume'){dj.update('volume');return syncVolume()}
  if(type==='error'&&modal==='portable'){travelPlayer?.refresh();return travelPlayer?.message(value)}
  if(type==='error'){if(dialog.open)dialog.close();return toast(value)}
  if(type==='empty')return importDialog()
  if(type==='track'){
    current()
    syncProgress()
    if(modal==='full')expanded()
    if(modal==='queue')queueDialog()
  }
  if(type==='playing'){
    if($('#toast').textContent==='Pausado. La música sigue en otra pestaña.')$('#toast').hidden=true
    if(dialog.open&&modal==='mix')dialog.close()
    if(dialog.open&&modal==='yt-player'&&!player.remote){player.pause();return}
    if(value!==danceTrack){danceTrack=value;danceNumber++}
    // The receiver records this play. A controller must not duplicate it.
    if(!player.remote){
      if(dataReady&&!isSimple(view)&&['home','taste','radio','djia'].includes(view.page))personal.refresh()
      prefs.recents=[value,...prefs.recents.filter(i=>i!==value)].slice(0,200)
      save()
      if(view.page==='recent')render(true)
    }
  }
  syncControls()
}
let releaseMixer
function mixer(seeds=[]){
  releaseMixer=openMixer({dialog,openModal,top,player,focus,tracks:[...byId.values()],esc,clock,icon,seeds})
}
addEventListener('musica-trial-expired',()=>{
  mini.close();localPlayer.pause();dj.stop();party.disarm();closeMix()
})
function closeMix(){
  if(videoFocus){videoFocus.close();videoFocus=null}
  if(releaseMixer){releaseMixer();releaseMixer=null}
}
function openModal(type,html,cls=''){
  closeMix()
  menu.hidden=true
  const floating=type==='devices'&&matchMedia('(min-width: 711px)').matches&&typeof dialog.show==='function'
  if(dialog.open&&dialog.classList.contains('is-connect-float')!==floating)dialog.close()
  const same=modal===type&&dialog.open
  const oldScroll=same?dialog.scrollTop:0
  dialog.removeAttribute('aria-label')
  if(type!=='portable')travelPlayer=null
  dialog.className=cls
  dialog.innerHTML=html
  modal=type
  if(floating)dialog.classList.add('is-connect-float')
  if(type==='devices')dialog.setAttribute('aria-label','Conectar dispositivos')
  if(!dialog.open)floating?dialog.show():dialog.showModal()
  dialog.scrollTop=oldScroll
}
dialog.addEventListener('close',()=>{if(!dialog.open){if(modal==='portable'&&/[?&](reloj|auto)=1/.test(location.search))history.replaceState({onda:view},'','/');travelPlayer=null;closeMix();modal='';pending=null;dialog.innerHTML=''}})
document.addEventListener('pointerdown',e=>{
  if(dialog.open&&dialog.classList.contains('is-connect-float')&&!dialog.contains(e.target)&&!e.target.closest('[data-action="devices"]'))dialog.close()
})
dialog.addEventListener('click',e=>{
  if(e.target!==dialog)return
  const r=dialog.getBoundingClientRect()
  if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close()
})
function top(title){return `<div class="dialog-top"><h2>${esc(title)}</h2>${ib('close','Cerrar','close')}</div>`}
function queueDialog(){
  const list=player.queue
  const line=(id,i,live=false)=>{
    const t=live?player.track:get(id)
    if(!t)return player.remote?'<p>Solo disponible en el otro equipo.</p>':''
    return `<div class="queue-line ${live?'live':''}">
      <button ${cmd(live?'toggle':'jump',i)}>${art(t)}${meta(t)}</button>
      ${live?ib('toggle','Reproducir','play'):ib('dequeue','Quitar de la cola','close',i,'ico',17)}
    </div>`
  }
  const next=list.slice(player.pos+1)
  openModal('queue',top(player.remote?'Cola en '+player.name:'Cola de reproducción')+(player.remote&&player.remaining>18?'<p>Próximas 18 de '+player.remaining+' canciones</p>':'')+btn('mixer','Mesa DJ','wave','','choose-folder')+
    (player.track?`<h3>Ahora suena</h3>${line(player.id,player.pos,true)}
    <div class="head-row"><h3>A continuación</h3>${next.length?'<button class="text-btn" data-action="clear-queue">Vaciar cola</button>':''}</div>
    ${next.length?next.map((id,k)=>line(id,player.pos+1+k)).join(''):'<p>No hay más canciones en la cola.</p>'}`:'<p>Elegí una canción para empezar.</p>'),'drawer')
  syncControls()
}
function expanded(){
  const t=player.track
  if(!t)return importDialog()
  openModal('full',`<div class="full-top">${ib('close','Minimizar','down','','ico',26)}${ib('mini','Minirreproductor','mini')}<button class="btn" data-action="car-mode">${icon('car',19)}Modo auto</button>${ib('queue','Cola de reproducción','queue','','ico',23)}</div>
  <div class="full-content">${art(t)}<div class="full-info">${meta(t)}<div class="actions">${t.remote?'':ib('copy-track','Copiar enlace','link',t.id)}${ib('devices','Dispositivos','device')}${lessButton(t.id)}${heart(t.id)}</div></div><div class="deck">${transport()}</div></div>`,'fullscreen')
  const img=$('.full-content img')
  dialog.style.setProperty('--glow','#503529')
  if(img)img.onload=()=>{
    try{
      const c=document.createElement('canvas');c.width=c.height=1
      const ctx=c.getContext('2d');ctx.drawImage(img,0,0,1,1)
      const [r,g,b]=ctx.getImageData(0,0,1,1).data
      dialog.style.setProperty('--glow',`rgb(${r*.7} ${g*.7} ${b*.7})`)
    }catch{}
  }
  syncProgress();syncControls()
}
function lessLabel(id){
  return prefs.dislikes.includes(id)?'Volver a recomendar':'Menos de esta'
}
function lessButton(id){
  const song=get(id)
  if(!song||song.community||id==='remote')return ''
  const on=prefs.dislikes.includes(id)
  return ib('dislike',lessLabel(id),'less',id,'ico less'+(on?' marked':''),21)
}
function refreshRatings(){
  dj.tasteChanged()
  if(['favorites','home','hero','lists','suggestion','taste','automaticas','automatic','public-list','playlist','easy-list','search'].includes(view.page))render(true)
  current()
  all('.heart').forEach(b=>{if(b.dataset.id)b.outerHTML=heart(b.dataset.id)})
  all('.less').forEach(b=>{if(b.dataset.id)b.outerHTML=lessButton(b.dataset.id)})
  for(const row of all('.row[data-track]'))row.classList.toggle('disliked',prefs.dislikes.includes(row.dataset.track))
  syncDog()
}
function favorite(id){
  if(!get(id))return
  rate(prefs,id,'favs')
  save();refreshRatings()
}
function dislike(id){
  const t=get(id)
  if(!t||t.community||id==='remote')return
  const on=rate(prefs,id,'dislikes')
  save()
  refreshRatings()
  if(on&&id===player.id&&player.playing&&!party.active&&!player.remote){
    if(!dj.skip())player.next()
  }
  const msg=on?'Guardada en Favoritos → No me gusta.':'Volveremos a recomendar esta canción.'
  if(dialog.open&&modal==='full'){
    const note=dialog.querySelector('.copied-note')||document.createElement('p')
    note.className='copied-note';note.setAttribute('role','status')
    note.textContent=msg;dialog.append(note)
    clearTimeout(note.hideTimer);note.hideTimer=setTimeout(()=>note.remove(),3200)
  }else toast(msg)
}
// Keep a background player from overwriting a new rating on its next save.
addEventListener('storage',e=>{
  if(e.key!==scoped('onda-library')||!e.newValue)return
  let data
  try{data=JSON.parse(localStorage.getItem(e.key))}catch{return}
  if(!Array.isArray(data?.favs)||!Array.isArray(data.dislikes))return
  if(['dislikes','favs'].every(key=>JSON.stringify(data[key])===JSON.stringify(prefs[key])))return
  const visible=cloud.current()
  prefs.favs=data.favs;prefs.dislikes=data.dislikes
  const changed=cloud.current()
  for(const key of ['favs','dislikes']){
    if(JSON.stringify(visible[key])===JSON.stringify(cloud.previous[key]))cloud.previous[key]=changed[key]
  }
  if(dataReady)refreshRatings()
})
function showMenu(anchor,html){
  menu.innerHTML=html
  menu.hidden=false
  const rect=anchor.getBoundingClientRect(), box=menu.getBoundingClientRect()
  const x=Math.max(10,Math.min(innerWidth-box.width-10,rect.right-box.width))
  const y=rect.bottom+box.height+10<innerHeight?rect.bottom+5:Math.max(8,rect.top-box.height-5)
  Object.assign(menu.style,{left:x+'px',top:y+'px'})
  menu.querySelector('button')?.focus({preventScroll:true})
}
function revealSamples(){
  if(prefs.demo)return
  previewDemos=true
  for(const sample of samples)if(!byId.has(sample.id))byId.set(sample.id,sample)
}
function missingRoute(page,key){
  const reason=page==='shared'?'Este aporte se retiró o no está disponible para tu cuenta.':'Abrí el enlace con la cuenta o el navegador que tiene esta música.'
  if(!guest)return empty('Enlace no disponible',reason,'link','library','Mi biblioteca')
  const login=new URL(document.body.dataset.login,location.origin)
  login.searchParams.set('return_to','/'+new URL(musicLink(location.origin,page,key)).search)
  return `<section class="empty">${icon('link',40)}<h2>Abrir en Música</h2><p>Iniciá sesión para acceder a este enlace. Los archivos privados requieren la cuenta que los guardó.</p><a class="sign-in" target="_top" href="${esc(login.href)}">Iniciar sesión con ChatGPT</a></section>`
}
function rememberShared(t){
  const id='c-'+t.id,base='/api/community/'+t.id
  sharedCache.set(id,{...t,id,shareId:t.id,community:true,url:base+'/audio',cover:t.art?base+'/cover':''})
  return id
}
async function openShared(key,replace=false,play=false){
  if(!guest){
    try{
      const info=await request('/api/community/'+key)
      const id=rememberShared(info.track)
      if(play)player.start([id],id,false)
    }catch(e){sharedCache.delete('c-'+key);toast(e.message)}
  }
  go('shared',key,'',replace)
}
async function copyMusicLink(page,key){
  let note='Solo funciona en tu cuenta o en el dispositivo de origen.'
  if(page==='track'){
    const t=get(key)
    if(!t)return
    if(t.community&&t.shareId){page='shared';key=t.shareId;note='Disponible para miembros de Comunidad.'}
    else if(t.demo)note='Canción de muestra.'
    else if(!t.cloud)note='MP3 local. Solo se abre en este navegador.'
  }else if(page==='playlist'&&findList(key)?.demo)note='Playlist de muestra.'
  else if(page==='yt')note='Se mantienen los permisos de YouTube.'
  else if(page==='automatic')note='La selección se actualiza con el catálogo de quien abre el enlace.'
  else if(page==='suggestion')note='La selección depende de tu biblioteca.'
  const url=musicLink(location.origin,page,key)
  try{
    await navigator.clipboard.writeText(url)
    if(dialog.open){
      const saved=dialog.querySelector('.copied-note')||document.createElement('p')
      saved.className='copied-note';saved.setAttribute('role','status')
      saved.textContent='Enlace copiado. '+note;dialog.append(saved)
      clearTimeout(saved.hideTimer);saved.hideTimer=setTimeout(()=>saved.remove(),3200)
    }else toast('Enlace copiado. '+note)
  }catch{
    openModal('copy-link',top('Copiar enlace')+`<p>${esc(note)}</p><input class="field" aria-label="Enlace" readonly value="${esc(url)}">`)
    dialog.querySelector('input').select()
  }
}
function trackMenu(el,id){
  const song=get(id)
  if(!song)return
  if(song.community)return showMenu(el,
    option('copy-track',song.mine?'Compartir enlace':'Copiar enlace de Comunidad','link',id)+option('soon','Reproducir después','next',id)+option('enqueue','Agregar a la cola','queue',id)+
    (song.mine?option('withdraw','Retirar de Comunidad','close',song.shareId):option('report','Reportar y ocultar','flag',id)))
  const owned=view.page==='playlist'&&!findList(view.key)?.demo
  const soundOption=(song.local||song.cloud||song.acoustic)?option('motor','Sonido y similares','wave',id):''
  const statsOption=song.catalogCode&&!guest?option('stats','Estadísticas del tema','stats',song.catalogCode):''
  if(song.publicCopy)return showMenu(el,
    option('radio','Iniciar radio','radio',id)+soundOption+statsOption+option('copy-track','Copiar enlace público','link',id)+
    option('dislike',lessLabel(id),'less',id)+option('add-to','Agregar a playlist','add',id)+
    (owned?option('unlist','Quitar de esta playlist','close',id):'')+option('favorite',prefs.favs.includes(id)?'Quitar de favoritos':'Agregar a favoritos','heart',id)+
    option('soon','Reproducir después','next',id)+option('enqueue','Agregar a la cola','queue',id)+
    option('artist','Ver artista','user',id)+option('album','Ver álbum','disc',id))
  showMenu(el,
    option('radio','Iniciar radio','radio',id)+soundOption+statsOption+option('copy-track',song.hasLink?'Copiar o desactivar enlace':publisher&&song.catalogCode?'Copiar enlace público':'Copiar enlace para compartir','link',id)+
    option('dislike',lessLabel(id),'less',id)+option('add-to','Agregar a playlist','add',id)+
    (publisher&&song.cloud?option('catalog-state',song.catalogCode?'Retirar del catálogo público':'Publicar en el catálogo','globe',id):'')+
    (canSend(id)?option('devices','Enviar a otro dispositivo','device',id):'')+
    option('soon','Reproducir después','next',id)+
    option('enqueue','Agregar a la cola','queue',id)+
    option('favorite',prefs.favs.includes(id)?'Quitar de favoritos':'Agregar a favoritos','heart',id)+
    option('artist','Ver artista','user',id)+option('album','Ver álbum','disc',id)+
    (!song.demo?(song.cloud?(song.local?option('free-local','Quitar copia del dispositivo','device',id):option('cache','Guardar en el dispositivo','download',id)):option('sync-one','Subir y publicar','cloud',id)):'')+
    (song.cloud?(song.shareId?option('withdraw','Retirar de Comunidad','community',song.shareId):option('contribute','Compartir en Comunidad','community',id)):'')+
    (owned?option('unlist','Quitar de esta playlist','close',id):'')+
    (get(id).demo?option('hide','Ocultar música de muestra','settings'):option('edit','Editar información','edit',id)+option('delete',song.cloud?'Eliminar de mi cuenta':'Quitar de la biblioteca','trash',id,'danger')))
}
function ask(title,body,label,handler){
  pending=handler
  openModal('confirm',top(title)+`<p>${esc(body)}</p><div class="dialog-bottom">${btn('close','Cancelar')}${btn('confirm',label,'','','primary')}</div>`)
}
function managePlaylist(el,id){
  showMenu(el,option('copy-playlist',findList(id)?.hasLink?'Copiar o desactivar enlace':'Copiar enlace para compartir','link',id)+option('rename','Cambiar nombre','edit',id)+option('remove-list','Eliminar playlist','trash',id,'danger'))
}
function addDialog(id){
  openModal('add',top('Agregar a playlist')+`<div class="stack">${option('create-add','Nueva playlist','plus',id)}
    ${prefs.lists.map(l=>`<button class="option" ${cmd('list-add',l.id)} data-song="${id}" ${l.ids.includes(id)?'disabled':''}>${art(get(visible(l.ids)[0])||l)}<span class="clip">${esc(l.name)}${l.hasLink?' · Compartida':''}</span>${l.ids.includes(id)?icon('check'):''}</button>`).join('')}
  </div>`)
}
const field=(label,name,value='',max=180)=>`<label>${esc(label)}<input class="field" name="${name}" maxlength="${max}" required pattern=".*\\S.*" autocomplete="off" value="${esc(value)}"></label>`
function submitBar(label){
  return `<div class="dialog-bottom">${btn('close','Cancelar').replace('<button','<button type="button"')}<button class="btn primary" type="submit">${esc(label)}</button></div>`
}
function playlistDialog(id='',song=''){
  const l=findList(id)
  openModal('playlist',top(l?'Editar playlist':'Crear playlist')+`<form id="playlist-form" data-list="${id}" data-song="${song}">
    ${!guest&&!l?'<p>Al sincronizarla, el nombre y los temas del catálogo aparecerán en Playlists públicas. Podés desactivar el enlace después.</p>':''}
    ${l?.hasLink?'<p>El nuevo nombre se verá en el enlace compartido.</p>':''}
    ${field('Nombre de la playlist','name',l?.name||'',64)}${submitBar(l?'Guardar':'Crear playlist')}</form>`)
  $('#playlist-form input').focus()
}
function picker(id=view.key){
  const list=findList(id)
  if(!list||list.demo)return
  if(!avail.length)return importDialog()
  const main=avail.filter(x=>!list.ids.includes(x))
  openModal('picker',top('Agregar canciones')+`<form id="picker-form" data-list="${id}">
    ${list.hasLink?'<p>Las canciones que agregues y sincronices estarán disponibles para cualquiera que tenga el enlace.</p>':''}
    <div class="filter">${icon('search',18)}<input type="search" id="filter-songs" placeholder="Buscar en tu biblioteca" aria-label="Buscar en tu biblioteca"></div>
    <div class="stack">${main.map(x=>`<label class="checkline">${art(get(x))}${meta(get(x))}<input type="checkbox" name="ids" value="${x}"></label>`).join('')}
    <p id="filter-none" ${main.length?'hidden':''}>${main.length?'No hay coincidencias.':'Todas las canciones ya están en esta playlist.'}</p></div>
    ${submitBar('Agregar')}</form>`)
  $('#picker-form [type=submit]').disabled=true
}
function editDialog(id){
  const t=get(id)
  openModal('edit',top('Editar información')+`<form id="edit-form" data-song="${id}">
    ${publisher&&t.catalogCode?'<p>Tus cambios se verán en el catálogo público.</p>':''}
    ${prefs.lists.some(l=>l.hasLink&&l.ids.includes(id))?'<p>El título, el artista y la portada se verán en las playlists compartidas que incluyen este tema.</p>':''}
    <div class="edit-cover"><div id="cover-preview">${art(t)}</div>
      <div><label class="btn file-label">Cambiar portada<input type="file" id="new-cover" name="image" accept="image/jpeg,image/png,image/webp"></label>
      <button type="button" class="text-btn" data-action="reset-cover" ${t.cover?'':'hidden'}>Quitar portada</button></div>
    </div><p id="cover-message" hidden></p>
    ${field('Título','title',t.title,240)}${field('Artista','artist',t.artist,240)}${field('Álbum','album',t.album,240)}
    <label>Género musical<input class="field" name="genre" maxlength="60" list="musical-genres" placeholder="${esc(t.category||'Automático')}" value="${esc(t.genre||'')}"></label>
    <datalist id="musical-genres">${genreOptions.map(x=>'<option value="'+esc(x)+'"></option>').join('')}</datalist>
    <p>Los cambios se guardan en Música. Tu archivo original se conserva intacto.</p>${submitBar('Guardar')}</form>`)
}
function settings(){
  const bytes=localTracks.reduce((n,t)=>n+t.size,0)
  openModal('settings',top('Ajustes · Música v'+document.body.dataset.release)+`<div class="account-card">${guest?'<b data-trial-clock>Invitado · 24 horas</b><p>Usá tu cuenta de ChatGPT para acceder a tus canciones, listas y dispositivos.</p>'+signInLink(false,location.search?'/'+location.search:''):
     icon('user',21)+'<span class="meta"><b>Sesión con ChatGPT</b><span>'+esc(accountName||'Mi cuenta')+' · '+profile.slice(0,6)+'</span></span><a href="'+esc(document.body.dataset.logout)+'" target="_top">Cerrar sesión</a>'}</div>
    ${btn('equipments','Celular, auto y reloj','connect','','wide-btn')}${btn('downloads','En este dispositivo','download','','wide-btn')}
    ${!guest&&sharing.count()?btn('manage-links','Enlaces activos · '+sharing.count(),'link','','wide-btn'):''}
    ${btn('motor','Motor de sonido','wave','','wide-btn')}${btn('taste','Mis gustos','wave','','wide-btn')}${btn('stats','Estadísticas','stats','','wide-btn')}
    <label class="settings-line"><span><b>Estadísticas de escucha</b><span class="minor">Incluir mis escuchas del catálogo en las estadísticas y en mi perfil musical. El sitio muestra resultados agrupados.</span></span><input type="checkbox" role="switch" id="allow-stats" ${enabled()?'checked':''}></label>
    <form id="settings-form">
    ${field('Nombre de perfil','name',prefs.profile,60)}
    <label class="settings-line dancing"><span><b>Perritos en portada</b><span class="dogs" aria-hidden="true">${dogPreview(prefs.dogStyle)}</span></span><select class="field" name="dogStyle" aria-label="Perritos en portada">${dances.map(([v,label])=>`<option value="${v}" ${v===prefs.dogStyle?'selected':''}>${label}</option>`).join('')}</select></label>
    <label class="settings-line"><span>Mostrar al reproducir</span><select class="field" name="dogs">${[['sometimes','A veces'],['always','Siempre'],['off','Nunca']].map(([k,v])=>`<option value="${k}" ${prefs.dogs===k?'selected':''}>${v}</option>`).join('')}</select></label>
    <label class="settings-line"><span><b>Música de muestra</b><span class="minor">Incluye nueve instrumentales y tres playlists.</span></span><input type="checkbox" role="switch" name="demo" class="switch" ${prefs.demo?'checked':''}></label>
    <div class="settings-line">${icon('device',22)}<span><b>En este dispositivo</b><span class="minor">${count(localTracks.length)} · ${size(bytes)}${localTracks.some(t=>t.temporary)?' · Hay canciones temporales':''}</span></span></div>
    <button type="button" class="option sync-settings" data-action="cloud">${icon('cloud',22)}<span><b>Sincronización</b><span class="minor">${count(cloud.tracks.size)} en tu cuenta</span></span></button>
    ${publisher?'<p>Las nuevas subidas son públicas. Usá el menú de una canción para retirarla del catálogo.</p>':''}
    <p>Los MP3 que subas a tu cuenta estarán disponibles en otros dispositivos. Los que guardes solo acá se borran si eliminás los datos del sitio.</p>
    ${submitBar('Guardar')}</form>`)
  if(guest)window.dispatchEvent(new window.Event('musica-trial-status'))
}
function setDemos(show){
  previewDemos=false
  prefs.demo=show
  refreshTracks();save()
  slide=0
  if(view.page==='playlist'&&!findList(view.key))go('home')
  else render(true)
  localPlayer.reconcile(playable())
}
async function removeSong(id){
  const song=get(id)
  if(!song||busy)return
  try{
    if(song.cloud)await cloud.remove(song)
    if(song.local)await library.deleteTrack(song)
  }catch(e){toast(e.message||'No se pudo quitar la canción.');return}
  if(coverCache.has(id)){URL.revokeObjectURL(coverCache.get(id).url);coverCache.delete(id)}
  localTracks=localTracks.filter(t=>t.id!==id)
  for(const l of prefs.lists)l.ids=l.ids.filter(x=>x!==id)
  for(const k of ['recents','favs','dislikes'])prefs[k]=prefs[k].filter(x=>x!==id)
  save();refreshTracks();render(true);localPlayer.reconcile(playable())
  toast('Canción eliminada de Música.')
}
function syncIndicator(){
  const b=$('#cloud')
  if(!b)return
  const countLocal=localTracks.filter(t=>!cloud.tracks.has(t.id)).length
  b.innerHTML=icon(cloud.active?'cloudOK':'cloud',22)
  b.classList.toggle('alert',!!cloud.message)
  b.title=guest?'Iniciar sesión para sincronizar':cloud.message||`Sincronización · ${count(cloud.tracks.size)} en tu cuenta`
  b.dataset.local=String(countLocal)
}
function locationIcon(t){
  if(t.catalogCode&&(t.publicCopy||publisher&&t.cloud))return `<i class="where catalog-mark" title="Catálogo público" aria-label="Catálogo público">${icon('globe',15)}</i>`
  if(t.community)return t.mine?'<span class="mine-tag">Tu aporte</span>':''
  if(t.cloud&&t.hasLink)return `<i class="where link-enabled" title="Enlace para compartir activo" aria-label="Enlace para compartir activo">${icon('link',16)}</i>`
  if(t.shareId)return `<i class="where" title="Compartida con la comunidad">${icon('community',15)}</i>`
  if(t.demo)return ''
  const title=t.local?(t.cloud?'Guardada en tu cuenta y en este dispositivo':'Solo en este dispositivo'):'En tu cuenta'
  return `<i class="where" title="${title}" aria-label="${title}">${icon(t.cloud?t.local?'cloudOK':'cloud':'device',15)}</i>`
}
function syncDialog(){
  if(busy){toast('Hay una transferencia en curso.');return}
  const local=localTracks.filter(t=>!cloud.tracks.has(t.id))
  const allCloud=[...cloud.tracks.values()]
  const label=tracks=>count(tracks.length)+' · '+size(tracks.reduce((n,t)=>n+t.size,0))
  const phoneQR=playerQR(location.origin)
  openModal('sync',top('Sincronización')+`
    ${guest?`<p>Ingresá con tu cuenta de ChatGPT para sincronizar tus canciones y playlists.</p>${signInLink()}`:`<div class="storage-info">${icon('cloud',25)}<span><b>Mi cuenta</b><span>${label(allCloud)}</span></span></div>`}
    <div class="storage-info">${icon('device',25)}<span><b>Solo en este dispositivo</b><span>${label(local)}</span></span></div>
    ${linked.items.length?`<div class="storage-info">${icon('yt',25)}<span><b>YouTube Music</b><span>${cloud.youtube.length} en tu cuenta · ${linked.items.filter(l=>l.local).length} solo acá</span></span></div>`:''}
    ${phoneQR?`<div class="access-phone">${phoneQR}<div><b>Abrir en el celular</b><p>Escaneá el código e ingresá con la misma cuenta de ChatGPT. Tu PC puede quedar apagada.</p></div></div>`:''}
    ${publisher?'<p class="sync-copy">Los MP3 que subas se publicarán en el catálogo. Cualquiera podrá escucharlos y guardar los archivos.</p>':''}
    <p class="sync-copy">Tus MP3, favoritos, canciones marcadas y playlists se sincronizan entre dispositivos al subir las canciones a tu cuenta.</p>
    ${/iPhone|iPad|iPod/.test(navigator.userAgent)&&!navigator.standalone?'<p class="ios-guide"><b>En tu pantalla de inicio</b>En Safari, tocá Compartir y después Agregar a Inicio. Activá Abrir como app web y tocá Agregar.</p>':''}
    ${cloud.message?`<p class="network-error">${esc(cloud.message)}</p>`:''}
    ${!guest&&local.length?btn('sync-all','Subir y publicar '+count(local.length),'upload','','primary wide-btn'):''}
    ${guest?'':btn('sync-refresh','Actualizar biblioteca','refresh','','wide-btn')}
    ${!allCloud.length&&!local.length?btn('import','Importar MP3','upload','','primary wide-btn'):''}`)
}
function updateLibrary(){
  refreshTracks()
  save()
  if(view.page==='playlist'&&!findList(view.key))go('home')
  else render(true)
  localPlayer.reconcile(playable())
}
function accountArrived(){
  if(cloud.tracks.size&&!prefs.seenAccount){
    prefs.seenAccount=true
    prefs.demo=false
  }
}
async function refreshAccount(force=false){
  if(guest||busy||reading||!dataReady)return
  const iconEl=$('#cloud')
  iconEl.classList.add('working')
  try{
    reading=cloud.pull(force)
    if(await reading){
      accountArrived()
      updateLibrary()
      if(dialog.open&&modal==='sync')syncDialog()
    }
    if(force)toast('Biblioteca actualizada.')
  }catch(e){
    cloud.setStatus(false,e.message)
    if(force)toast(e.message)
  }finally{
    reading=null
    if(view.page==='search')render(true)
    iconEl.classList.remove('working')
  }
}
async function uploadLocal(t,file){
  const cleanTrack=preflight(t,file?.name)
  const record=await cloud.upload(cleanTrack,file)
  if(!record.art||cleanTrack.cover){
    Object.assign(t,cleanTrack,{revision:record.revision})
    await library.updateTrack(t).catch(()=>{})
  }
  prefs.seenAccount=true
}
function noticeTransfer(result,failures,message){
  if(!failures)return toast(result)
  if(dialog.open)return toast(message)
  openModal('transfer',top('Transferencia incompleta')+`<p>${esc(result)}</p>
    <p class="network-error">${esc(message)}</p>
    <p>Las copias locales siguen disponibles. Podés reintentar desde Sincronización.</p>
    <div class="dialog-bottom">${btn('close','Cerrar')}${btn('cloud','Sincronización','cloud','','primary')}</div>`)
}
async function sendLocal(tracks){
  if(!tracks.length||busy)return
  if(tracks.length>1&&!guest)return bulkUpload(tracks.map(localTrack=>({localTrack,title:localTrack.title,size:localTrack.size})))
  busy=true
  const status=$('#status')
  status.hidden=false
  let failed=0,err=''
  try{
    if(reading)await reading.catch(()=>{})
    if(!cloud.version)await cloud.pull()
    for(const [i,t] of tracks.entries()){
      status.textContent=`Subiendo ${i+1} de ${tracks.length}…`
      try{await uploadLocal(t,await library.getAudio(t.id))}
      catch(e){err=e.message;failed++}
    }
    updateLibrary()
    const success=tracks.length-failed
    noticeTransfer(`${count(success)} en tu cuenta${failed?' · '+failed+' sin subir':''}`,failed,err)
  }catch(e){cloud.setStatus(false,e.message);toast(e.message)}
  finally{busy=false;status.hidden=true}
}
async function storeCopy(id){
  const t=cloud.tracks.get(id)
  if(!t||localTracks.some(row=>row.id===id))return false
  const blob=await cloud.download(t),local={...t,cover:''}
  if(t.art){
    try{
      const r=await fetch(get(id).cover,{credentials:'same-origin'})
      if(r.ok)local.cover=await library.thumbnail({blob:await r.blob()})
    }catch{}
  }
  await library.insertTrack(local,blob)
  localTracks.push(local)
  if(local.temporary)throw Error('No hay espacio para una copia permanente. Las otras canciones guardadas se conservan.')
  return true
}
async function cacheSong(id){
  if(busy||!get(id)?.cloud||get(id).local)return
  busy=true
  const status=$('#status')
  status.hidden=false
  status.textContent='Guardando en este dispositivo…'
  try{
    prepareOffline()
    if(await storeCopy(id))toast('Guardada en este dispositivo.')
  }catch(e){toast(e.message)}
  finally{busy=false;status.hidden=true;updateLibrary()}
}
function downloads(selected=''){
  savedMusic({dialog,openModal,top,esc,count,size,guest,signIn:signInLink,local:()=>localTracks,get,selected,
    lists:()=>[{id:'favorites',name:'Favoritos',ids:prefs.favs},...prefs.lists],
    play:(ids,id)=>{
      if(player.remote){toast('Desconectá el control remoto para escuchar las copias locales.');dialog.close();return}
      dialog.close();dj.stop();party.disarm();player.start(ids,id,false)
    },
    saveAll:async(files,proceed)=>{
      if(busy)throw Error('Hay otra transferencia en curso.')
      busy=true
      let n=0
      try{
        if(reading)await reading
        for(const t of files){
          if(!proceed(n))break
          if(await storeCopy(t.id))n++
        }
        return n
      }finally{busy=false;updateLibrary()}
    }
  })
}
let travelPlayer
function travel(mode){
  openModal('portable','<div id="portable"></div>','portable-screen')
  dialog.setAttribute('aria-label',mode==='auto'?'Modo auto':'Modo reloj')
  travelPlayer=openPortable($('#portable'),{mode,current:()=>player,exit:()=>dialog.close(),
    next:()=>{if(!party.skip()&&!dj.skip())player.next()},
    peers:guest?null:remotes.peers,selectPeer:remotes.control,local:remotes.detach,
    login:guest?accountLink(document.body.dataset.login,'/?'+mode+'=1'):null,
    choices:()=>{
      const rows=[{title:'Favoritos',ids:prefs.favs,glyph:'heart'},
        {title:'En este dispositivo',ids:localTracks.filter(t=>!t.temporary).map(t=>t.id),glyph:'download'},
        {title:'Catálogo público',ids:published(),glyph:'globe'},
        {title:'Recientes',ids:prefs.recents,glyph:'history'},
        ...lists().map(l=>({title:l.name,ids:l.ids}))]
      return rows.map(l=>({...l,ids:visible(l.ids).filter(id=>!prefs.dislikes.includes(id)&&(!player.remote||canSend(id)))}))
    }
  })
}
function accessHub(){
  openAccess({dialog,openModal,top,audio:localPlayer.audio,guest,signin:signInLink})
}
async function freeLocal(id){
  const t=get(id)
  if(!t?.cloud||!t.local||busy)return
  try{
    await library.deleteTrack(t)
    localTracks=localTracks.filter(x=>x.id!==id)
    updateLibrary()
    toast('Copia local eliminada. La canción sigue en tu cuenta.')
  }catch{toast('No se pudo quitar la copia local.')}
}
function importDialog(){
  if(busy){toast('Ya hay una transferencia en curso.');return}
  openModal('import',top('Importar música')+`
    <button class="yt-import" data-action="yt-add">${icon('yt',32)}<span><b>YouTube Music</b><span class="minor">Pegar video, canción o playlist</span></span>${icon('link',19)}</button>
    <h3 class="import-mp3">Archivos MP3</h3>
    <p class="import-note">Revisamos los nombres antes de importar. Si faltan datos, usá «Artista - Título.mp3».</p>
    ${guest?`<p>Importá en este navegador o iniciá sesión para subir y publicar MP3.</p>${signInLink(false,'bulk')}`:''}
    <label ${guest?'hidden':''} class="settings-line account-choice"><span><b>Subir y publicar</b><span class="minor">Los nuevos MP3 y sus portadas serán públicos.</span></span>
      <input type="checkbox" role="switch" id="sync-choice" class="switch" ${cloud.active?'checked':''}></label>
    <button class="dropzone" ${cmd('files')}>${icon('upload',33)}
      <b>Elegí tus MP3</b><small>Podés seleccionar varios o arrastrarlos acá</small>
      <span class="btn primary">Elegir archivos</span>
    </button>
    ${'webkitdirectory' in $('#folder')?btn('folder','Elegir carpeta','folder','','choose-folder'):''}
    <p class="import-note" id="destination-hint"></p>
    ${btn('catalog','Catálogos y ZIP','folder','','choose-folder')}
    ${btn('pc-help','Importador para PC','device','','choose-folder')}`)
  showDestination()
}
function catalogDialog(){
  openModal('catalog',top('Catálogos y ZIP')+`
    <p>Descargá un paquete de música CC0 o elegí tu propio ZIP de MP3. Al subirlos, se publicarán en el catálogo con sus portadas.</p>
    <a href="https://github.com/uncle-sheepsky/duru-ai-cc0-bgm/releases/download/v2026.11.14b/duru-ai-cc0-bgm-mp3.zip" rel="noopener noreferrer" target="_blank" class="option catalog-link">${icon('download',22)}<span><b>DURU-AI</b><small class="minor">43 instrumentales · ZIP de 292 MB</small></span></a>
    <a href="https://carf-coder.itch.io/keynata-commons-music-pack" rel="noopener noreferrer" target="_blank" class="option catalog-link">${icon('link',22)}<span><b>Keynata Commons</b><small class="minor">99 composiciones · Ver descargas</small></span></a>
    <p>Máximo 512 MB por ZIP y 500 MP3. Revisá la cantidad antes de subir. Se omiten los duplicados.</p>
    ${guest?signInLink(false,'zip'):btn('zip','Elegir ZIP','upload','','primary choose-folder')}<p role="status" id="zip-note"></p>`)
}
$('#zip').onchange=async e=>{
  const file=e.target.files[0],feedback=$('#zip-note')
  e.target.value=''
  if(!file||busy||guest||!feedback)return
  const choose=dialog.querySelector('[data-action=zip]')
  choose.disabled=true;feedback.textContent='Leyendo el índice del ZIP…'
  try{
    const {openPack}=await import('./archive.js?v=9')
    const pack=await openPack(file)
    if(!feedback.isConnected||!dialog.open||busy){await pack.close();return}
    let started=false
    ask('Importar ZIP',count(pack.files.length)+' · '+size(pack.sum)+' en «'+file.name+'». Los nuevos MP3 se publicarán en el catálogo.','Subir y publicar',async()=>{
      started=true
      try{await bulkUpload(pack.files)}finally{await pack.close()}
    })
    dialog.addEventListener('close',()=>{if(!started)pack.close()},{once:true})
  }catch(e){feedback.textContent='No se pudo abrir el ZIP. '+e.message;choose.disabled=false}
}
function showDestination(){
  const sharing=$('#sync-choice').checked
  $('#destination-hint').textContent=sharing?'Cualquiera podrá escuchar y guardar los archivos. Subí solo música que puedas compartir. Hasta 80 MB por canción.':
    'Las canciones se guardarán solo en este navegador.'+(cloud.active||guest?'':' La conexión con tu cuenta no está disponible en este momento.')
}
async function importFiles(input,share=false){
  const files=Array.from(input).filter(file=>/\.mp3$/i.test(file.name)||['audio/mpeg','audio/mp3'].includes(file.type))
  if(!files.length){toast('No se encontraron archivos MP3.');return}
  if(share&&!guest&&files.length>1)return bulkUpload(files)
  if(busy){toast('Esperá a que termine la transferencia.');return}
  busy=true
  const status=$('#status'),first=!userTracks.length
  status.hidden=false
  let duplicates=0,failed=0,temporary=0,copied=0,synced=0,unsent=0,reason=''
  const review=[]
  const started=Date.now()
  try{
    if(reading)await reading.catch(()=>{})
    let canShare=true
    if(share&&!cloud.version){
      try{await cloud.pull()}catch(e){canShare=false;reason=e.message;cloud.setStatus(false,reason)}
    }
    const known=new Map(localTracks.map(t=>[t.id,t]))
    for(let i=0;i<files.length;i++){
      status.textContent=`Importando ${i+1} de ${files.length}…`
      const file=files[i]
      try{
        const id=await library.fingerprint(file)
        let t=known.get(id)
        if(t&&(!share||cloud.tracks.has(id))){duplicates++;continue}
        if(!t){
          t=await library.inspect(file,id)
          t.added=started+files.length-i
          await library.insertTrack(t,file)
          copied++;localTracks.push(t);known.set(id,t)
        }
        if(share&&!cloud.tracks.has(id)){
          status.textContent=`Subiendo ${i+1} de ${files.length}…`
          if(canShare){
            try{await uploadLocal(t,file);synced++}
            catch(e){unsent++;reason=e.message}
          }else unsent++
        }
        if(t.temporary&&!cloud.tracks.has(id))temporary++
      }catch(e){
        failed++
        if(e instanceof MetadataError)review.push(file.name+' · '+e.message)
      }
    }
    if(copied||synced){
      if(first)prefs.demo=false
      refreshTracks();save()
      if(first||!['home','playlist','library'].includes(view.page))go('library')
      else render(true)
      localPlayer.reconcile(playable())
      if(!player.remote&&!player.playing&&!player.shuffle&&player.queue.length<avail.length&&view.page!=='playlist'&&player.queue.length===avail.length-copied){
        const selected=player.id
        player.base=[...avail]
        player.queue=[...avail]
        player.pos=Math.max(0,avail.indexOf(selected))
        player.changed()
      }
    }
    const result=[copied?`${count(copied)} ${copied===1?'importada':'importadas'}`:'',
      synced?`${synced} en tu cuenta`:'',duplicates?`${duplicates} ${duplicates===1?'duplicado':'duplicados'}`:'',
      failed?`${failed} sin importar`:'',unsent?`${unsent} sin subir`:''].filter(Boolean).join(' · ')
    if(temporary||review.length){
      const warning=temporary?`<p>${temporary} ${temporary===1?'canción solo estará disponible':'canciones solo estarán disponibles'} en esta sesión. El navegador no permitió guardar más archivos.</p>`:''
      const skipped=review.length?'<ul>'+review.map(note=>'<li>'+esc(note)+'</li>').join('')+'</ul>':''
      openModal('temporary',top(review.length?'Revisá los nombres':'Almacenamiento limitado')+
        `<p>${esc(result)}</p>${warning}${skipped}<div class="dialog-bottom">${btn('close','Entendido','','','primary')}</div>`)
    }else noticeTransfer(result,unsent,reason)
  }finally{busy=false;status.hidden=true}
}
for(const input of [$('#folder'),$('#files')]){
  input.addEventListener('change',()=>{const files=[...input.files];input.value='';if(files.length)importFiles(files,uploadChoice)})
}
async function fromEntry(entry){
  if(entry.isFile)return new Promise(resolve=>entry.file(f=>resolve([f]),()=>resolve([])))
  if(!entry.isDirectory)return []
  const reader=entry.createReader(),out=[]
  while(true){
    const batch=await new Promise(resolve=>reader.readEntries(resolve,()=>resolve([])))
    if(!batch.length)break
    for(const item of batch)out.push(...await fromEntry(item))
  }
  return out
}
let dragDepth=0
document.addEventListener('dragenter',e=>{
  if(![...e.dataTransfer.types].includes('Files'))return
  e.preventDefault()
  dragDepth++
  if(!dialog.open)$('#drop').hidden=false
})
document.addEventListener('dragleave',()=>{dragDepth=Math.max(0,dragDepth-1);if(!dragDepth)$('#drop').hidden=true})
document.addEventListener('dragover',e=>{if([...e.dataTransfer.types].includes('Files'))e.preventDefault()})
document.addEventListener('drop',async e=>{
  e.preventDefault();dragDepth=0;$('#drop').hidden=true
  const share=modal==='import'&&$('#sync-choice')?.checked===true
  if(dialog.open)dialog.close()
  const files=[...e.dataTransfer.files]
  const entries=[...e.dataTransfer.items].map(item=>item.webkitGetAsEntry?.()).filter(Boolean)
  if(entries.some(x=>x.isDirectory)){
    const nested=await Promise.all(entries.map(fromEntry))
    importFiles(nested.flat(),share)
  }else importFiles(files,share)
})
document.addEventListener('input',e=>{
  const el=e.target
  if(el.matches('.seek'))player.seek(Number(el.value)*player.duration/1000)
  else if(el.id==='volume'){player.volumeTo(Number(el.value));player.save()}
  else if(el.id==='filter-songs'){
    const ids=new Set(filterSongs(avail,el.value,get))
    const lines=all('#picker-form .checkline')
    for(const line of lines)line.hidden=!ids.has(line.querySelector('input').value)
    $('#filter-none').hidden=lines.some(line=>!line.hidden)
  }else if(el.matches('#picker-form .checkline input')){
    const n=all('#picker-form .checkline input:checked').length
    const submit=$('#picker-form [type=submit]')
    submit.disabled=!n;submit.textContent=n?'Agregar ('+n+')':'Agregar'
  }
})
document.addEventListener('change',async e=>{
  if(e.target.name==='dogStyle')$('.dancing .dogs').innerHTML=dogPreview(e.target.value)
  if(e.target.id==='sync-choice')showDestination()
  if(e.target.id==='new-cover'&&e.target.files.length){
    const file=e.target.files[0],form=e.target.form
    const submit=form.querySelector('[type="submit"]'),msg=$('#cover-message'),reset=form.querySelector('[data-action=reset-cover]')
    submit.disabled=reset.disabled=true
    const valid=['image/png','image/jpeg','image/webp'].includes(file.type)&&file.size<12000000
    const image=valid?await library.thumbnail({blob:file}):''
    if(!form.isConnected)return
    submit.disabled=reset.disabled=false
    msg.hidden=!!image
    if(image){
      form.coverData=image
      $('#cover-preview').innerHTML=art({cover:image})
      reset.hidden=false
    }else msg.textContent='Elegí una imagen JPG, PNG o WebP de menos de 12 MB.'
    e.target.value=''
  }
  if(e.target.id==='sort'){prefs.sort=e.target.value;save();render()}
})
document.addEventListener('submit',async e=>{
  e.preventDefault()
  if(e.target===query.form)return submitSearch()
  if(e.target.id==='request-search')return board.act('find',e.target.elements.q.value)
  if(e.target.id==='feed-search')return loadFeed({term:e.target.elements.q.value.trim()})
  if(e.target.id==='yt-bookmark')return bookmarkYouTube(e.target)
  const f=e.target,form=new FormData(f),{song,list}=f.dataset
  const name=form.get('name')?.trim()
  if(f.id==='yt-form')return submitYouTube(f,form,e.submitter?.id==='yt-local')
  if(f.id==='playlist-form'){
    if(!name)return
    if(list)findList(list).name=name
    else{
      const id='p'+Date.now()
      prefs.lists.unshift({id,publish:!guest,syncSamples:!guest,name,ids:song?[song]:[]})
      if(!song)go('playlist',id)
    }
    toast(song?'Canción agregada a la nueva playlist.':list?'Playlist actualizada.':'Playlist creada.')
  }else if(f.id==='picker-form'){
    const l=findList(list)
    l.ids=[...new Set([...l.ids,...form.getAll('ids')])]
    toast('Playlist actualizada.')
  }else if(f.id==='settings-form'){
    prefs.profile=name||prefs.profile
    prefs.dogs=form.get('dogs')||'off'
    prefs.dogStyle=danceStyle(form.get('dogStyle'))
    prefs.explicitDemo=true
    setDemos(form.has('demo'))
  }else if(f.id==='edit-form'){
    const t=get(song),edited={...t,cover:f.coverData??t.cover}
    for(const k of ['title','artist','album','genre'])edited[k]=form.get(k).trim()
    try{
      if(t.cloud)edited.revision=(await cloud.edit(edited,f.coverData)).revision
      if(t.local){
        const source=localTracks.find(x=>x.id===song)
        const info={...source,title:edited.title,artist:edited.artist,album:edited.album,genre:edited.genre,cover:f.coverData??source.cover}
        if(t.cloud&&f.coverData!==undefined)info.revision=edited.revision
        await library.updateTrack(info)
        Object.assign(source,info)
      }
      refreshTracks()
      if(player.id===t.id)player.changed()
    }catch(e){dialog.close();toast(e.message||'No se pudieron guardar los cambios.');return}
  }else return
  dialog.close()
  save();render(true)
})
document.addEventListener('change',e=>{
  if(e.target.id==='allow-stats'){
    setEnabled(e.target.checked);e.target.checked=enabled()
    if(!enabled())toast('Estadísticas desactivadas en este navegador.')
  }
})
function act(b){
  const {action:a,id,scope,song}=b.dataset
  if(a?.startsWith('easy-'))return easy.action(a,id,b)
  if(a?.startsWith('ac-'))return motor.actions(a,id)
  if(a?.startsWith('request-'))return board.act(a.slice(8),id,b)
  switch(a){
    case 'motor':if(dialog.open)dialog.close();go('motor',id||'');break
    case 'taste':if(dialog.open)dialog.close();go('taste');break
    case 'taste-reset':case 'taste-genre':case 'taste-learning':case 'taste-reload':
    case 'public-more':case 'public-refresh':personal.action(a,id);break
    case 'stats':if(dialog.open)dialog.close();go('stats',id||'');break
    case 'refresh-directory':if(!catalogBusy){refreshAccount();loadPublic()}break
    case 'share-directory':copyDirectory();break
    case 'catalog-state':togglePublication(id);break
    case 'directory':case 'home':case 'library':case 'favorites':case 'recent':case 'lists':go(a);break
    case 'more-rows':rowLimit+=120;render(true);break
    case 'tab':go('library','',id);break
    case 'suggestion':go('suggestion',id);break
    case 'save-pick':savePick(id);break
    case 'share-pick':savePick(id,true);break
    case 'playlist':openPlaylist(id);break
    case 'group':go('group',groups[id].ids[0],view.tab);break
    case 'album':case 'artist':go('group',id,a);break
    case 'automaticas':go('automaticas','',id||'estilo');break
    case 'automatic':openPlaylist(id,'automatic');break
    case 'pin-automatic':pinAutomatic(id);break
    case 'copy-automatic':copyMusicLink('automatic',id);break
    case 'simple':go('home','','simple');break
    case 'search-tab':{
      if(view.page!=='search')break
      view={...view,tab:id}
      render()
      const tab=all('[data-action="search-tab"]').find(el=>el.dataset.id===id)
      tab?.focus({preventScroll:true})
      tab?.scrollIntoView({block:'nearest',inline:'nearest'})
      break
    }
    case 'search':searchUI();break
    case 'clear':clearSearch();break
    case 'yt-add':linkDialog();break
    case 'yt-preview':previewLink();break
    case 'yt-open':openYouTube(id);break
    case 'yt-paste':pasteLink();break
    case 'yt-more':youtubeMenu(b,id);break
    case 'yt-rename':linkDialog(id);break
    case 'yt-remove':removeYouTube(id);break
    case 'yt-sync':syncYouTube(id);break
    case 'import':importDialog();break
    case 'catalog':catalogDialog();break
    case 'zip':if(!guest&&!busy)$('#zip').click();break
    case 'pc-help':pcDialog();break
    case 'revoke-pc':revokePC();break
    case 'go-feed':dialog.close();visitCommunity();break
    case 'copy-track':sharing.open(id);break
    case 'manage-links':sharing.manage();break
    case 'copy-playlist':sharing.openPlaylist(id);break
    case 'copy-yt':case 'copy-suggestion':copyMusicLink(a.slice(5),id);break
    case 'requests':board.show();break
    case 'community':visitCommunity();break
    case 'feed-all':loadFeed({mine:false,term:''});break
    case 'feed-mine':loadFeed({mine:true,term:''});break
    case 'feed-more':loadFeed({append:true});break
    case 'feed-refresh':loadFeed();break
    case 'feed-find':loadFeed({term:$('#feed-search').elements.q.value.trim()});break
    case 'feed-clear':loadFeed({term:''});break
    case 'contribute':contributionPicker(id);break
    case 'contribute-all':contributeAllDialog();break
    case 'withdraw':withdraw(id);break
    case 'report':flagContribution(id);break
    case 'flag-rights':case 'flag-content':case 'flag-spam':sendReport(id,a.slice(5));break
    case 'files':case 'folder':uploadChoice=$('#sync-choice')?.checked===true;dialog.close();$('#'+a).click();break
    case 'party':case 'radio':case 'djia':if(dialog.open)dialog.close();go(a,id||'');break
    case 'mixer':mixer(scopes[id]||[]);break
    case 'car-mode':travel('auto');break
    case 'watch-mode':travel('reloj');break
    case 'equipments':accessHub();break
    case 'downloads':downloads(id);break
    case 'devices':devicesDialog(id);break
    case 'settings':settings();break
    case 'close':dialog.close();break
    case 'confirm':{
      const run=pending;dialog.close();run?.();break
    }
    case 'slide':{
      slide=Number(id)
      scopes.hero=heroes[slide].ids
      $('.hero').outerHTML=hero()
      syncControls();break
    }
    case 'open-hero':{
      const h=heroes[id]
      if(h.directory)go('directory')
      else if(h.id)openPlaylist(h.id)
      else go('hero',id)
      break
    }
    case 'rail':{
      const rail=$('.rail'),card=rail.querySelector('.card')
      const width=card.getBoundingClientRect().width+parseFloat(getComputedStyle(rail).columnGap)
      rail.scrollBy({left:Math.max(1,Math.floor(rail.clientWidth/width))*width*Number(id),behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'instant':'smooth'})
      break
    }
    case 'song':
      if(id===player.id&&isContext(scope))player.toggle()
      else {
        if(!player.remote){
          tap={id,at:Date.now()}
          tasteQueue=scope==='taste'?scopes.taste:null
        }
        player.start(scopes[scope],id)
      }
      break
    case 'play-set':case 'shuffle-set':playSelection(id,a==='shuffle-set');break
    case 'toggle':if(b.closest?.('#player'))mainToggle();else player.toggle();break
    case 'prev':player.previous();break
    case 'next':if(!party.skip()&&!dj.skip())player.next();break
    case 'shuffle':player.toggleShuffle();break
    case 'repeat':
      player.repeat=(player.repeat+1)%3
      player.save();syncControls()
      if(!dialog.open&&!player.remote)toast(['Repetición desactivada','Repetir toda la cola','Repetir una canción'][player.repeat])
      break
    case 'mute':player.volumeTo(player.volume||.76,!player.muted);player.save();break
    case 'favorite':favorite(id);break
    case 'dislike':dislike(id);break
    case 'less-list':go('favorites','','less');break
    case 'more':trackMenu(b,id);break
    case 'mini':openMini();break
    case 'expand':expanded();break
    case 'queue':queueDialog();break
    case 'jump':player.jump(Number(id));break
    case 'clear-queue':player.clearQueue();break
    case 'dequeue':player.remove(Number(id));break
    case 'soon':case 'enqueue':player.enqueue(id,a==='soon');toast(a==='soon'?'Va a sonar a continuación.':'Agregada a la cola.');break
    case 'add-to':addDialog(id);break
    case 'create':playlistDialog();break
    case 'create-add':playlistDialog('',id);break
    case 'list-add':
      if(!findList(id).ids.includes(song))findList(id).ids.push(song)
      save();dialog.close();render(true);toast('Canción agregada a la playlist.');break
    case 'manage':managePlaylist(b,id);break
    case 'rename':playlistDialog(id);break
    case 'pick':picker(id||view.key);break
    case 'unlist':{
      const l=findList(view.key)
      l.ids=l.ids.filter(x=>x!==id)
      save();render(true);toast('Canción quitada de la playlist.');break
    }
    case 'remove-list':
      ask('Eliminar playlist',`Se eliminará «${findList(id).name}».${findList(id).hasLink?' El enlace se desactivará al sincronizar.':''} Las canciones seguirán en tu biblioteca.`,'Eliminar',()=>{
        prefs.lists=prefs.lists.filter(x=>x.id!==id);save();go('lists', '', '', true)
      });break
    case 'clear-history':
      ask('Borrar historial','Se vaciará la lista de canciones recientes de este navegador.','Borrar',()=>{prefs.recents=[];save();render()});break
    case 'reset-cover':{
      const form=$('#edit-form')
      form.coverData=''
      $('#cover-preview').innerHTML=art({...get(form.dataset.song),cover:''})
      $('#cover-message').hidden=true
      b.hidden=true
      break
    }
    case 'edit':
      if(get(id)?.hasLink||get(id)?.shareId)ask('Editar canción',[get(id)?.hasLink?'Se desactivará el enlace para compartir.':'',get(id)?.shareId?'Se retirará el aporte de Comunidad.':'','Podés volver a compartirla después.'].filter(Boolean).join(' '),'Continuar',()=>editDialog(id))
      else editDialog(id)
      break
    case 'delete':{
      const t=get(id)
      if(t.cloud)ask('Eliminar de mi cuenta',`Se eliminará «${t.title}» de tu cuenta, tus playlists y este navegador. Las copias locales de otros dispositivos y el archivo original se conservan.`,'Eliminar',()=>removeSong(id))
      else ask('Quitar canción',`Se quitará «${t.title}» de este navegador y de tus playlists. El archivo original se conserva.`,'Quitar',()=>removeSong(id))
      break
    }
    case 'cloud':syncDialog();break
    case 'sync-refresh':dialog.close();refreshAccount(true);break
    case 'sync-all':dialog.close();sendLocal(localTracks.filter(t=>!cloud.tracks.has(t.id)));break
    case 'sync-one':sendLocal(localTracks.filter(t=>t.id===id));break
    case 'cache':cacheSong(id);break
    case 'free-local':ask('Quitar copia local',`«${get(id).title}» seguirá disponible en tu cuenta. Para escucharla en este dispositivo vas a necesitar conexión.`,'Quitar copia',()=>freeLocal(id));break
    case 'hide':setDemos(false);toast('Podés volver a mostrar las pistas desde Ajustes.');break
  }
}
document.addEventListener('click',e=>{
  if(e.target.closest('a')?.getAttribute('href')===document.body.dataset.logout){try{localStorage.removeItem('musica-offline-ready')}catch{}}
  const anchor=e.target.closest('a[data-public-list]')
  if(anchor&&dataReady&&!e.defaultPrevented&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!e.shiftKey&&e.button===0){
    e.preventDefault()
    openPlaylist(anchor.dataset.publicList,'public-list')
    return
  }
  const b=e.target.closest('button[data-action]')
  const wasOpen=!menu.hidden
  menu.hidden=true
  if(!b||b.disabled||!dataReady)return
  if(wasOpen&&b===menuAnchor){menuAnchor=null;return}
  if(['more','manage','yt-more'].includes(b.dataset.action))menuAnchor=b
  act(b)
})
let menuAnchor=null
window.addEventListener('scroll',()=>menu.hidden=true,{passive:true})
content.addEventListener('contextmenu',e=>{
  const track=e.target.closest('[data-track]')
  if(!track)return
  e.preventDefault()
  trackMenu({getBoundingClientRect:()=>({right:e.clientX+220,top:e.clientY,bottom:e.clientY})},track.dataset.track)
})
document.addEventListener('keydown',e=>{
  if(e.altKey&&e.key.toLowerCase()==='m'&&!e.repeat&&!e.ctrlKey&&!e.metaKey&&dataReady&&!e.target.matches('input,textarea,select')&&(!dialog.open||modal==='full')){
    e.preventDefault();openMini();return
  }
  if(e.key==='Escape'){
    if(!dialog.open&&e.target.id==='eh-search'&&e.target.value){e.preventDefault();easy.action('easy-clear');return}
    if(dialog.open&&dialog.classList.contains('is-connect-float')){dialog.close();return}
    if(!menu.hidden){menu.hidden=true;menuAnchor?.focus();return}
    if(!dialog.open)clearSearch()
    return
  }
  if((e.key==='k'&&(e.metaKey||e.ctrlKey)||e.key==='/'&&!e.target.matches('input'))&&!dialog.open){
    e.preventDefault();searchUI();return
  }
  if(e.target.closest('.mini24')||e.target.matches('input,select,textarea,a')||e.metaKey||e.ctrlKey||e.altKey||(dialog.open&&!['full','queue'].includes(modal)))return
  if(e.key===' '&&!e.repeat){
    if(e.target.matches('button:focus-visible'))return
    e.preventDefault()
    const central=!dialog.open&&document.querySelector('#eh-dock:not([hidden]) #eh-toggle')
    if(central)central.click()
    else if(dialog.open)player.toggle()
    else mainToggle()
  }else if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
    e.preventDefault()
    if(e.shiftKey)e.key==='ArrowLeft'?player.previous():(!party.skip()&&!dj.skip()&&player.next())
    else player.seek(player.elapsed+(e.key==='ArrowLeft'?-10:10))
  }else if(e.key.toLowerCase()==='m'){player.volumeTo(player.volume||.76,!player.muted);player.save()}
})
all('[data-icon]').forEach(el=>el.innerHTML=icon(el.dataset.icon,el.dataset.icon==='settings'?21:20))
$('#transport').innerHTML=transport()
history.replaceState({onda:view},'')
function refreshDirectoryIfStale(){
  if(dataReady&&!busy&&Date.now()-catalogReadAt>=45000)loadPublic()
}
function receivedPublicTracks(){
  catalogError=false
  if(directory.length&&!prefs.seenDirectory){
    prefs.seenDirectory=true
    if(!prefs.seenAccount&&!prefs.explicitDemo)prefs.demo=false
  }
}
function receiveHome(rows,more){
  if(!Array.isArray(rows)){loadPublic();return}
  const keep=new Set(localPlayer.queue)
  const previous=directory.filter(t=>more||keep.has(t.id)).map(t=>[t.id,t])
  directory=[...readPublicTracks(rows,new Map(previous),!guest).values()]
  catalogReadAt=Date.now()
  receivedPublicTracks()
  if(dataReady){
    refreshTracks()
    localPlayer.reconcile(playable())
  }
}
async function loadPublic(){
  if(catalogBusy)return
  compactDirectory=false
  catalogBusy=true
  catalogReadAt=Date.now()
  try{
    const all=await loadDirectory(request,publisher)
    directory=cloud.version?all:[...all,...directory.filter(t=>t.cloud)]
    receivedPublicTracks()
  }catch{
    catalogError=true
    toast('No se pudo cargar el catálogo público.')
  }finally{
    catalogBusy=false
    if(dataReady)updateLibrary()
  }
}
async function copyDirectory(){
  const url=location.origin+'/?catalogo=1'
  try{await navigator.clipboard.writeText(url);toast('Enlace al catálogo público copiado.')}
  catch{openModal('directory-link',top('Catálogo público')+'<input class="field" aria-label="Enlace" readonly value="'+esc(url)+'">');dialog.querySelector('input').select()}
}
async function togglePublication(id){
  const t=cloud.tracks.get(id)
  if(!publisher||!t)return
  const on=!t.catalogCode
  const detail=on?'Este MP3 se incluirá en el catálogo público.':'La canción y su enlace del catálogo dejarán de estar disponibles. También se ocultará de las playlists públicas. Los enlaces independientes se conservan.'
  ask(on?'Publicar canción':'Retirar del catálogo',detail,on?'Publicar':'Retirar',async()=>{
    try{
      await request('/api/tracks/'+id+'/catalog',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({on,revision:t.revision,code:t.catalogCode})})
      await refreshAccount(true)
      toast(on?'Canción publicada.':'Canción retirada del catálogo.')
    }catch(e){toast(e.message)}
  })
}
async function init(){
  const quick=compactDirectory,shelves=personal.browse()
  const publicLoad=quick?shelves:loadPublic()
  if(!compactDirectory)personal.refresh()
  // Let the home request finish before starting the heavier account sync.
  // Public queues keep working while personal metadata arrives.
  const loading=guest?Promise.resolve():(quick?shelves:Promise.resolve()).then(()=>cloud.pull()).then(()=>{
    accountArrived()
  }).catch(e=>cloud.setStatus(false,e.message))
  reading=loading
  loading.finally(()=>{
    if(reading===loading)reading=null
    libraryLoaded=true
    if(dataReady)updateLibrary()
  })
  const connected=await library.openLibrary()
  try{localTracks=await library.getTracks()}catch{toast('No se pudo cargar la biblioteca local.')}
  const ready=quick?publicLoad.then(()=>{
    let prior
    try{prior=JSON.parse(localStorage.getItem(localPlayer.storageKey))}catch{}
    if(needsCatalog(prior,directory))return Promise.all([loadPublic(),loading])
    // A resumed private queue may contain titles not present on the home page.
    if(!guest&&(prior?.elapsed>0||prior?.pos>0)&&Array.isArray(prior.queue)){
      const known=new Set(directory.map(t=>t.id))
      if(prior.queue.some(id=>typeof id==='string'&&id.startsWith('m')&&!known.has(id)))return loading
    }
  }):Promise.all([loading,publicLoad])
  await Promise.race([ready,new Promise(resolve=>setTimeout(resolve,1600))])
  refreshTracks()
  localPlayer.restore(avail)
  dataReady=true
  render()
  if(!guest)remotes.restore()
  if(cloud.version||directory.length)save()
  if(!connected)toast('Almacenamiento local desactivado. Las copias locales durarán esta sesión.')
  if(!guest&&localTracks.some(t=>!t.temporary))prepareOffline()
  if(guest)try{localStorage.removeItem('musica-offline-ready')}catch{}
  const launch=new URL(location.href)
  if(quick&&!isSimple(view))personal.refresh()
  if(launch.searchParams.get('mini')==='1'){mini.preview();return}
  if(launch.searchParams.get('motor')==='1'){go('motor','','',true);return}
  if(launch.searchParams.get('gustos')==='1'){go('taste','','',true);return}
  if(launch.searchParams.get('estadisticas')==='1'){
    const key=launch.searchParams.get('tema')
    go('stats',/^[a-f0-9-]{36}$/.test(key)?key:'','',true);return
  }
  if(launch.searchParams.get('auto')==='1'){travel('auto');return}
  if(launch.searchParams.get('reloj')==='1'){travel('reloj');return}
  if(launch.searchParams.get('equipos')==='1'){accessHub();return}
  if(launch.searchParams.get('descargas')==='1'){if(!guest&&!libraryLoaded)await loading;downloads();return}
  const route=readRoute(launch)
  if(route){
    if(route.page==='invalid'){toast('Enlace de Música inválido.');return}
    if(route.page==='shared'){await openShared(route.key,true);return}
    if(route.page==='yt'){openYouTube(route.key,{name:linkName(route.key)});return}
    if(!guest&&!libraryLoaded)await loading
    if((route.page==='track'&&/^o[0-8]$/.test(route.key))||(route.page==='playlist'&&demoLists.some(l=>l.id===route.key)))revealSamples()
    go(route.page,route.key,'',true);return
  }
  for(const [param,page] of [['jam','party'],['fiesta','party'],['radio','radio'],['djia','djia']]){
    if(!launch.searchParams.has(param))continue
    if(!guest&&!libraryLoaded)await loading
    const val=launch.searchParams.get(param)
    if(param==='radio'&&val==='regueton-2000')await publicLoad
    const key=param==='jam'?val||'invalid':param==='radio'&&val!=='1'?val:''
    go(page,key,'',true);return
  }
  if(launch.searchParams.get('dj')==='1'){if(!guest&&!libraryLoaded)await loading;mixer();return}
  if(launch.searchParams.get('catalogo')==='1'){go('directory','','',true);return}
  if(launch.searchParams.get('generos')==='1'){go('library','','category',true);return}
  if(launch.searchParams.get('automaticas')==='1'){go('automaticas','','estilo',true);return}
  if(launch.searchParams.get('listas')==='1'){go('lists','','',true);return}
  if(launch.searchParams.get('pedidos')==='1'){board.show(true);return}
  if(launch.searchParams.get('dispositivos')==='1'){devicesDialog();return}
  const contributions=launch.searchParams.getAll('aportar')
  if(contributions.length===1&&contributions[0]==='todo'){
    launch.searchParams.delete('aportar')
    history.replaceState({onda:view},'',launch)
    refreshLogin()
    contributeAllDialog()
    return
  }
  const corrections=launch.searchParams.getAll('corregir')
  if(corrections.length===1&&['1','14'].includes(corrections[0])){correctionDialog(corrections[0]==='14');return}
  if(launch.searchParams.get('importar')==='zip'){catalogDialog();return}
  if(launch.searchParams.get('importar')==='pc'){pairDialog();return}
  if(launch.searchParams.get('importar')==='lote'){importDialog();return}
  if(launch.searchParams.get('comunidad')==='1'){go('community','','',true);loadFeed();return}
  if(launch.searchParams.get('buscar')==='1'&&!launch.searchParams.has('playlist')){
    go('home','','full',true)
    searchUI()
  }
  if(launch.searchParams.get('playlist')==='youtube'){
    launch.searchParams.delete('playlist')
    history.replaceState({onda:view},'',launch)
    let draft
    try{
      const d=JSON.parse(sessionStorage.getItem('onda-yt-draft'))
      sessionStorage.removeItem('onda-yt-draft')
      if(d&&Date.now()-d.time<15*60*1000)draft={link:urlsFor(d.id,location.origin).canonical,name:d.name}
    }catch{}
    linkDialog('',draft?.link,draft?.name)
  }
}
document.addEventListener('visibilitychange',()=>{
  if(!document.hidden&&!dialog.open){
    refreshAccount()
    if(['directory','automaticas','automatic'].includes(view.page))refreshDirectoryIfStale()
    if(view.page==='taste'||view.page==='home'&&!compactDirectory)personal.refresh()
    if(view.page==='lists'||isSimple(view)){
      personal.browse()
      if(isSimple(view)&&!compactDirectory)refreshDirectoryIfStale()
    }
  }
})
addEventListener('offline',()=>{if(view.page==='search')render(true)})
addEventListener('online',()=>{
  if(view.page==='search')render(true)
  refreshAccount(true)
  if(['directory','automaticas','automatic'].includes(view.page)||isSimple(view)&&!compactDirectory)loadPublic()
  if(isSimple(view))personal.browse(false,true)
})
setInterval(()=>{if(!document.hidden&&!dialog.open)refreshAccount()},45000)

// Community audio never becomes a private track, an IndexedDB copy, or a
// public R2 URL. Every play goes through the server's current sharing policy.
const board=requestBoard({guest,signInLink,btn,ib,esc,toast,go,top,dialog,openModal,submitBar,render,
  viewing:()=>view.page==='requests',visit:t=>openShared(t.available,false,true),
  contribute:title=>{contributionPicker();const f=$('#share-filter');if(f){f.value=title;f.dispatchEvent(new Event('input'))}}
})
let communityData={ids:[],query:'',mine:false,next:null,loading:false,error:''}
let feedRequest=0
function feedPage(){
  const {ids,query:term,mine,next,loading,error}=communityData
  const intro=`<div class="community-banner">
    <div><div class="eyebrow">Música compartida</div><h1>Comunidad</h1>
    <p>Cada MP3 que subís aparece en el catálogo público. Elegí cuáles destacar también en Comunidad.</p>
    <div class="actions">${published().length?btn('directory','Catálogo público','globe','','primary'):''}${guest?signInLink(false,'community'):btn('contribute','Aportar música','plus','','primary')+btn('contribute-all','Aportar todo','community')+btn('import','Subir MP3','upload')}${btn('requests','Pedidos','list')}</div></div>
    <div class="community-art" aria-hidden="true"><i></i><i></i><i></i></div>
  </div>`
  if(guest)return intro+(published().length?'<p class="feed-notice">El catálogo público ofrece 24 horas como invitado. Iniciá sesión para ver los aportes de miembros.</p>'+rows(published()):'<p class="feed-notice">Iniciá sesión para ver los aportes de miembros.</p>')
  return intro+`<div class="feed-tools">
    <div class="tabs">${btn('feed-all','Descubrir','','',mine?'':'active')}${btn('feed-mine','Mis aportes','','',mine?'active':'')}</div>
    <form id="feed-search"><input type="search" maxlength="120" class="field" name="q" aria-label="Buscar en Comunidad" placeholder="Buscar en Comunidad" value="${esc(term)}">
      ${ib('feed-find','Buscar en Comunidad','search')}${term?ib('feed-clear','Limpiar búsqueda','close'):''}</form>
    ${ib('feed-refresh','Actualizar aportes','refresh','', 'circle')}
  </div>`+
  (ids.length?`<div class="actions feed-deck">${btn('play-set','Reproducir','play','table','primary play-set')}${ib('shuffle-set','Aleatorio','shuffle','table','circle')}</div>`+rows(ids,ids.length):'')+
  (!ids.length&&term&&!loading?btn('request-new','Pedir en Comunidad','plus',term,'ask-missing'):'')+
  (error?`<p class="feed-notice" role="alert">${esc(error)}</p>${btn('feed-refresh','Reintentar','refresh')}`:
   loading?'<p class="feed-notice" role="status">Buscando aportes…</p>':
   next?btn('feed-more','Mostrar más','down','','show-more'):
   ids.length?'':term?empty('Sin coincidencias','Probá con otro artista, álbum o canción.','search','feed-clear','Ver todas'):
   empty(mine?'Todavía no compartiste canciones':'Todavía no hay aportes','Los nuevos MP3 ya aparecen en el catálogo público. Elegí cuáles destacar también en Comunidad.','community','contribute','Elegir canciones'))
}
async function loadFeed({mine=communityData.mine,term=communityData.query,append=false}={}){
  if(guest)return
  const serial=++feedRequest
  const params=new URLSearchParams({mine:mine?'1':'0',q:term})
  if(append&&communityData.next)params.set('cursor',communityData.next)
  communityData={mine,query:term,ids:append?communityData.ids:[],loading:true}
  if(view.page==='community')render(true)
  try{
    const result=await request('/api/community?'+params)
    if(serial!==feedRequest)return
    for(const t of result.tracks){
      const id=rememberShared(t)
      if(!communityData.ids.includes(id))communityData.ids.push(id)
    }
    communityData.next=result.next
  }catch(e){if(serial===feedRequest)communityData.error=e.message}
  finally{
    if(serial===feedRequest){
      communityData.loading=false
      if(view.page==='community')render(true)
    }
  }
}
function visitCommunity(){
  go('community')
  loadFeed({term:'',mine:false})
}
function postJSON(path,data){return request(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})}
function contributeAllDialog(){
  const intro=guest?`<p>Iniciá sesión para revisar tu biblioteca y la importación actual. No se aporta nada a Comunidad sin tu confirmación.</p>${signInLink(false,'/?aportar=todo')}`:'<div id="contribute-all"></div>'
  openModal('contribute-all',top('Aportar todo a Comunidad')+intro,'correction-panel')
  if(!guest)reviewContribution($('#contribute-all'),{esc,publisher,refresh:async()=>{
    if(reading)await reading
    await cloud.pull(true)
    accountArrived()
    updateLibrary()
    if(view.page==='community')await loadFeed()
  }})
}
function contributionPicker(id=''){
  if(guest){openModal('join',top('Aportar música')+signInLink(false,'community'));return}
  const candidates=[...cloud.tracks.values()].filter(t=>!t.shareId&&(!id||id===t.id))
  if(!candidates.length){
    openModal('contribute',top('Aportar música')+
      '<p>Al subir un MP3 se publica en el catálogo. Desde su menú también podés destacarlo en Comunidad.</p>'+
      btn('import','Subir MP3','upload','','primary choose-folder'))
    return
  }
  const selected=new Map()
  if(id)selected.set(id,candidates[0])
  openModal('contribute',top('Aportar música')+`<form id="share-form">
    <p>Los miembros podrán escuchar el archivo original, ver su portada y leer sus etiquetas. Tus favoritos y tus playlists personales siguen privados.</p>
    ${id?'':'<input id="share-filter" type="search" class="field" placeholder="Buscar en mis MP3" aria-label="Buscar en mis MP3">'}
    <div id="share-options" class="stack"></div>
    <div class="minor" id="share-count"></div>
    <label class="rights"><input type="checkbox" required id="share-rights"> Soy autor de estas canciones o tengo permiso para compartirlas con la comunidad.</label>
    <p role="alert" class="network-error" id="share-error"></p>${submitBar('Compartir')}</form>`)
  const form=$('#share-form'),send=form.querySelector('[type=submit]'),options=$('#share-options')
  function summary(){
    send.disabled=!selected.size||!$('#share-rights').checked
    $('#share-count').textContent=selected.size+' de 30 seleccionadas'
    for(const el of options.querySelectorAll('input'))el.disabled=!el.checked&&selected.size>=30
  }
  function draw(){
    const term=clean($('#share-filter')?.value||'')
    const filtered=candidates.filter(t=>clean(t.title+' '+t.artist+' '+t.album).includes(term)).slice(0,100)
    options.innerHTML=filtered.map(t=>`<label class="share-line">${art(get(t.id)||t)}${meta(t)}<input type="checkbox" value="${esc(t.id)}" ${selected.has(t.id)?'checked':''}></label>`).join('')||'<p>Sin coincidencias.</p>'
    summary()
  }
  $('#share-filter')?.addEventListener('input',draw)
  const choices=new Map(candidates.map(t=>[t.id,t]))
  options.onchange=e=>{
    const input=e.target
    if(input.checked)selected.set(input.value,choices.get(input.value))
    else selected.delete(input.value)
    summary()
  }
  $('#share-rights').onchange=summary
  draw()
  form.onsubmit=async e=>{
    e.preventDefault();e.stopPropagation()
    if(send.disabled||!$('#share-rights').checked)return
    send.disabled=true
    const tracks=[...selected.values()].map(({id,revision})=>({id,revision}))
    try{
      const result=await postJSON('/api/community',{rights:'own-or-authorized-v1',tracks})
      if(form.isConnected)dialog.close()
      await refreshAccount(true)
      if(view.page!=='community')go('community')
      await loadFeed({mine:true,term:''})
      toast(result.skipped?result.added+' compartidas · '+result.skipped+' sin actualizar':result.added===1?'Canción compartida.':count(result.added)+' compartidas.')
    }catch(err){if(form.isConnected){$('#share-error').textContent=err.message;summary()}}
  }
}
function withdraw(shareId){
  ask('Retirar de Comunidad','Se quita el aporte de Comunidad. Si creaste un enlace para compartir, sigue activo hasta que lo desactives.','Retirar',async()=>{
    try{
      await request('/api/community/'+shareId,{method:'DELETE'})
      sharedCache.delete('c-'+shareId)
      communityData.ids=communityData.ids.filter(id=>id!=='c-'+shareId)
      localPlayer.reconcile(playable())
      await refreshAccount(true)
      if(view.page==='community')await loadFeed()
      toast('Aporte retirado.')
    }catch(e){toast(e.message)}
  })
}
function flagContribution(id){
  const t=sharedCache.get(id)
  if(!t||t.mine)return
  openModal('report',top('Reportar y ocultar')+`<p>Elegí el motivo para reportar «${esc(t.title)}». Se ocultará para tu cuenta.</p>
    <div class="stack">${[['rights','Derechos de autor'],['content','Contenido inapropiado'],['spam','Archivo incorrecto o spam']].map(([k,n])=>option('flag-'+k,n,'flag',id)).join('')}</div>`)
}
async function sendReport(id,reason){
  dialog.close()
  try{
    await postJSON('/api/community/'+get(id).shareId+'/report',{reason})
    sharedCache.delete(id)
    communityData.ids=communityData.ids.filter(i=>i!==id)
    localPlayer.reconcile(playable())
    await loadFeed()
    toast('Reporte registrado. Se ocultó el aporte.')
  }catch(e){toast(e.message)}
}

async function bulkUpload(files){
  if(busy||guest)return
  busy=true
  let stop=false
  const status=$('#status')
  status.innerHTML='<span></span><button class="text-btn" type="button">Detener</button>'
  status.hidden=false
  const button=status.querySelector('button')
  button.onclick=()=>{stop=true;button.disabled=true;button.textContent='Deteniendo…'}
  const message=status.querySelector('span')
  message.textContent='Verificando tu cuenta…'
  const warn=e=>{e.preventDefault();e.returnValue=''}
  addEventListener('beforeunload',warn)
  try{
    if(reading)await reading
    await cloud.pull()
    const result=await importFolder(files,cloud.tracks.keys(),s=>{
      message.textContent=s.message+' · '+s.inserted+' guardadas'
    },()=>stop)
    let verified=true
    try{await cloud.pull(true);accountArrived();updateLibrary()}catch{verified=false}
    if(view.page!=='community')go('library')
    const errorNote=result.errors.slice(0,40).map(x=>'<li>'+esc(x)+'</li>').join('')
    const report=`<p>${result.inserted} subidas a tu cuenta · ${size(result.bytes)}</p>
      <p>${result.duplicates} duplicadas · ${result.invalid} con error · ${result.unprocessed} pendientes</p>
      ${verified?'':'<p>Falta actualizar la biblioteca para verificar la transferencia.</p>'}
      ${result.message?'<p>'+esc(result.message)+'</p>':''}
      ${result.unprocessed?'<p>Volvé a elegir la carpeta para continuar. Se omitirán las canciones ya guardadas.</p>':''}
      ${errorNote?'<details><summary>Ver errores</summary><ul>'+errorNote+'</ul></details>':''}
      <p>Tus MP3 nuevos aparecen en el catálogo público.</p>`
    if(!dialog.open)openModal('summary',top(result.unprocessed?'Carga interrumpida':'Importación terminada')+report+
      '<div class="dialog-bottom">'+btn('close','Cerrar')+btn('go-feed','Comunidad','community','','primary')+'</div>')
    else toast(result.inserted+' subidas · '+result.unprocessed+' pendientes')
  }catch(error){toast(error.message)}
  finally{
    busy=false;status.hidden=true;status.innerHTML=''
    removeEventListener('beforeunload',warn)
  }
}
function correctionDialog(aliases){
  const title=aliases?'14 títulos creativos':'Corregir nombres'
  const intro=guest?`<p>Iniciá sesión con la cuenta donde subiste tus MP3. Vas a poder revisar los nombres antes de autorizar cualquier cambio.</p>${signInLink(false,aliases?'alias':'correction')}`:'<div id="corrections"></div>'
  openModal('correction',top(title)+intro,'correction-panel')
  if(!guest)reviewCorrections($('#corrections'),{esc,aliases,refresh:async()=>{
    if(reading)await reading
    await cloud.pull(true)
    accountArrived()
    updateLibrary()
  }})
}
function pcDialog(){
  openModal('pc',top('Importar desde la PC')+
    `<p>Importá carpetas por lotes sin dejar el reproductor abierto. Los MP3 nuevos y sus portadas se publicarán en el catálogo.</p>
    <a href="/importar-musica.py" class="btn primary choose-folder" download>${icon('download',18)}Descargar importador</a>
    <p class="minor">Requiere Python 3.9 o superior y mutagen. En la carpeta de la descarga, ejecutá estos comandos con la ruta de tu música.</p>
    <pre class="import-code">python -m pip install mutagen
python importar-musica.py --simular "D:\\Mi música"
python importar-musica.py --origen "${esc(location.origin)}" "D:\\Mi música"</pre>
    <p>Autorizá solo el código que aparezca en tu PC. El permiso dura hasta 4 horas y se cierra al terminar.</p>
    ${guest?'':btn('revoke-pc','Revocar permiso de la PC','close','','choose-folder')}`)
}
function pairDialog(){
  const current=location.hash.slice(1)
  let digest=/^[a-f0-9]{64}$/.test(current)?current:''
  try{
    if(digest)sessionStorage.setItem('music-pair',JSON.stringify({digest,time:Date.now()}))
    else{
      const stored=JSON.parse(sessionStorage.getItem('music-pair'))
      if(stored&&Date.now()-stored.time<600000&&/^[a-f0-9]{64}$/.test(stored.digest))digest=stored.digest
    }
  }catch{}
  if(!digest)return pcDialog()
  const login=guest?signInLink(false,'pc'):''
  openModal('pair',top('Autorizar importación')+`<p>Verificá que el importador de tu PC muestre este código.</p>
    <strong class="pair-code">${esc(digest.slice(0,8).toUpperCase())}</strong>
    <p>Esta PC podrá comprobar duplicados y subir MP3 durante un máximo de 4 horas. Cada MP3 nuevo se publicará en el catálogo. Cualquiera podrá escucharlo y guardar el archivo. El permiso de importación no permite leer ni borrar MP3.</p>
    <p>Si no iniciaste la carga, cancelá.</p>${login}
    <div class="dialog-bottom">${btn('close','Cancelar')}${guest?'':'<button type="button" class="btn primary" id="pair-confirm">Coincide, autorizar</button>'}</div><p role="alert" id="pair-error"></p>`)
  if(!guest)$('#pair-confirm').onclick=async e=>{
    const el=e.currentTarget
    el.disabled=true
    try{
      await postJSON('/api/import/authorize',{digest,allowPublicUpload:true})
      try{sessionStorage.removeItem('music-pair')}catch{}
      history.replaceState({onda:view},'','/')
      if(el.isConnected)openModal('paired',top('PC autorizada')+'<p>La importación sigue en tu PC. Podés cerrar esta ventana y consultar el progreso en la terminal.</p>'+btn('revoke-pc','Revocar permiso','close','','choose-folder'))
    }catch(error){if(el.isConnected){$('#pair-error').textContent=error.message;el.disabled=false}}
  }
}
async function revokePC(){
  try{
    await request('/api/import/authorize',{method:'DELETE'})
    dialog.close();toast('Se revocó el permiso. No se aceptarán más lotes de la PC.')
  }catch(e){toast(e.message)}
}
const sharing=shareLinks({get,art,meta,esc,icon,guest,signInLink,dialog,openModal,top,cloud,toast,
  findList,publisher,lists:()=>prefs.lists,
  copyPrivate:(id,list)=>copyMusicLink(list?'playlist':'track',id),
  setListLinked(id,on){
    const list=findList(id)
    if(!list||!!list.hasLink===on)return
    if(on)list.hasLink=true
    else {delete list.hasLink;delete list.published}
    cloud.change++
    save()
    render(true)
  },
  async syncList(expected,notice,connected){
    if(guest||busy)throw Error('Esperá a que termine la transferencia actual.')
    busy=true
    try{
      if(reading)await reading.catch(()=>{})
      if(!cloud.version)await cloud.pull()
      const check=()=>{
        const l=findList(expected.id)
        if(!l||l.name!==expected.name||l.ids.length!==expected.ids.length||l.ids.some((id,i)=>id!==expected.ids[i])){
          throw Error('Cambió la playlist. Volvé a abrirla para revisar las canciones.')
        }
        return l
      }
      const list=check()
      const pending=list.ids.filter(id=>!/^o[0-8]$/.test(id)&&!get(id)?.publicCopy&&!cloud.tracks.has(id))
      for(const [i,id] of pending.entries()){
        if(!connected())return
        const local=localTracks.find(t=>t.id===id)
        if(!local)throw Error('Falta un archivo en este dispositivo. Revisá la playlist.')
        notice('Subiendo MP3 '+(i+1)+' de '+pending.length+'…')
        await uploadLocal(local,await library.getAudio(id))
      }
      if(!connected())return
      check().syncSamples=true
      notice('Sincronizando la playlist…')
      save()
      await cloud.flush()
      check()
    }finally{
      busy=false
      updateLibrary()
    }
  },
  async upload(id){
    if(guest||busy)throw Error('Esperá a que termine la transferencia actual.')
    const local=localTracks.find(t=>t.id===id)
    if(!local)throw Error('No se encontró la copia de este dispositivo.')
    busy=true
    try{
      if(reading)await reading.catch(()=>{})
      if(!cloud.version)await cloud.pull()
      if(!cloud.tracks.has(id))await uploadLocal(local,await library.getAudio(id))
      updateLibrary()
    }finally{busy=false}
  },
  setLinked(id,on){
    const item=cloud.tracks.get(id)
    if(!item||!!item.hasLink===on)return
    item.hasLink=on
    cloud.change++
    refreshTracks()
    render(true)
  }
})
const studioTools={
  get,esc,clock,icon,art,meta,toast,guest,signInLink,prefs,go,lists,ask,devicesDialog,canSend,
  library:()=>avail.map(get),output:()=>player,
  saveList(name,ids){
    ids=visible([...new Set(ids)])
    if(!ids.length)return toast('Estas canciones no están disponibles en este equipo.')
    const id='p'+Date.now()
    prefs.lists.unshift({id,publish:!guest,syncSamples:!guest,name:name.slice(0,60),ids})
    save();go('playlist',id);toast('Playlist guardada.')
  }
}
const motor=acousticPanel({guest,library:()=>byId,local:()=>localTracks,cloud,refresh:refreshTracks,loaded:()=>libraryLoaded,
  redraw:()=>{if(dataReady&&view.page==='motor')render(true)},toast,ask,esc,signInLink,cmd,btn,art,meta,rows,icon,current:()=>prefs,size})
let tap=null,tasteQueue=null
const personal=personalMusic({request,guest,prefs,enabled,tracks:()=>byId,esc,art,cmd,btn,ib,icon,heart,lessButton,
  compact:()=>compactDirectory,receiveHome,
  signInLink,toast,ask,snapshot:()=>counter.snapshot(),flushed:()=>cloud.flush(),
  redraw:page=>{
    if(!dataReady)return
    if(isSimple(view)){if(page==='lists')render(true);return}
    if(view.page==='search'&&page==='lists'){searchMoreLists();render(true);return}
    if(view.page===page||view.page==='home'||view.page==='taste'||view.page==='public-list'&&page==='lists')render(true)
  }
})
const easy=simpleStart({esc,cmd,art,guest,login:document.body.dataset.login,version:document.body.dataset.release,
  storage:deviceStore,output:()=>player,context:isContext,open:go,rerender:()=>render(true),reveal:revealSamples,
  refresh:()=>{personal.browse(false,true);if(!compactDirectory)loadPublic();refreshAccount(true)},
  progress:syncProgress,allowed:id=>!prefs.dislikes.includes(id),
  play:(scope,id)=>{
    if(!id)return playSelection(scope,false)
    if(id===player.id&&isContext(scope))return player.toggle()
    if(!player.remote){tap={id,at:Date.now()};tasteQueue=null}
    return player.start(scopes[scope],id,false)
  }
})
addEventListener('musica-privacy',()=>personal.refresh(true))
const dj=musicStudio({...studioTools,affinity:personal.affinity,less:dislike,beforeStart:()=>party.disarm()})
const party=partyStudio({...studioTools,library:()=>avail.map(get).filter(t=>!t.publicCopy),beforeStart:()=>dj.stop(),fillSongs:tracks=>dj.fill(tracks)})
const counter=meter(localPlayer.audio,()=>{
  const track=localPlayer.track
  if(!track||track.demo||(!track.cloud&&!track.publicCopy&&!track.community))return
  if(track.cloud&&!track.catalogCode)return
  const chosen=tap?.id===track.id&&Date.now()-tap.at<15000
  tap=null
  const recommended=tasteQueue&&tasteQueue.length===localPlayer.base.length&&tasteQueue.every((id,i)=>localPlayer.base[i]===id)
  const origin=party.active?'jam':dj.active==='djia'?'dj':dj.active||(recommended?'taste':'')||({
    home:'home',library:'library',favorites:'favorites',playlist:'playlist',group:'library',
    directory:'catalog',community:'community',shared:'community',search:'search',automatic:'playlist','public-list':'playlist'
  }[view.page]||'other')
  return {path:track.url||'/api/tracks/'+track.id+'/audio',context:origin,chosen,device:deviceMode(),via:track.url?'stream':'local'}
})
const analytics=createStats({esc,request,guest,signInLink,icon,go,counter,
  owner:['ready','setup'].includes(document.body.dataset.radioAi),
  title:code=>[...byId.values()].find(t=>t.catalogCode===code)?.title})
localPlayer.dislikes=()=>party.active?[]:prefs.dislikes
localPlayer.nextOverride=()=>party.skip()||dj.skip()||(player.remote&&player.next())
init()
