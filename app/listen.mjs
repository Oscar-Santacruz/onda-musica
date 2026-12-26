import {release} from './release.mjs'
import {listenInfo} from '../worker/music.mjs'
import {playlistInfo} from '../worker/playlist-links.mjs'
import {samples} from '../public/samples.js'
import {demoLists} from '../public/demo-lists.js'
import {icon} from '../public/icons.js'

const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const clock=s=>Math.floor(s/60)+':'+String(Math.floor(s)%60).padStart(2,'0')
const logo='<a class="brand" href="/"><img src="/icon.svg" alt="">Música <small class="release">v'+release+'</small></a>'
const demoTrack=id=>{
  const t=samples.find(x=>x.id===id)
  return t&&{title:t.title,artist:t.artist,duration:t.duration,source:'/'+t.url,cover:'/'+t.cover}
}
async function readLink(url,db){
  const single=url.searchParams.getAll('escuchar'),lists=url.searchParams.getAll('lista')
  if(single.length+lists.length!==1)return null
  if(lists.length){
    const code=lists[0],demo=demoLists.find(l=>l.id===code)
    if(demo)return {name:demo.name,demo:true,tracks:demo.ids.map(demoTrack)}
    const list=await playlistInfo(db,code)
    if(!list)return null
    return {name:list.name,tracks:list.tracks.map(t=>t.sample?demoTrack(t.sample):t).filter(Boolean)}
  }
  const code=single[0],demo=demoTrack(code)
  if(demo)return {demo:true,tracks:[demo]}
  const t=await listenInfo(db,code)
  if(!t)return null
  const prefix='/api/listen/'+code
  return {tracks:[{...t,cover:t.art?prefix+'/cover':'',source:prefix+'/audio'}]}
}

const actions=playlist=>`<div class="actions">
  <button id="share" hidden>${icon('share')}Compartir</button>
  <button id="copy" aria-label="Copiar enlace${playlist?' de la playlist':''}">${icon('link')}<span>Copiar enlace</span></button></div>`
const hints=playlist=>`<input id="fallback" type="text" aria-label="Enlace de la ${playlist?'playlist':'canción'}" hidden readonly>
  <p role="status"></p>`
const control=(id,label,glyph,toggle=false)=>`<button id="${id}" aria-label="${label}"${toggle?' aria-pressed="false"':''}>${icon(glyph,22)}</button>`
function player(t,playlist,demo){
  const play=`<button id="play" aria-label="Reproducir"><svg viewBox="0 0 24 24" width="26" height="26" fill="currentColor" aria-hidden="true"><path class="start" d="M5 3.7a1.3 1.3 0 0 1 2-1L21 11q1.3 1 0 2L7 21.3a1.3 1.3 0 0 1-2-1Z"/><path class="pause" d="M5 5h5v14H5zM14 5h5v14h-5z"/></svg></button>`
  const controls=playlist?`<div class="deck">${control('shuffle','Orden aleatorio','shuffle',true)}${control('prev','Canción anterior','prev')}${play}${control('next','Canción siguiente','next')}${control('repeat','Repetir playlist','repeat',true)}</div>`:play
  return `<div class="sleeve">
    <span class="disc"><i></i></span><img class="cover" ${t.cover?'src="'+esc(t.cover)+'"':'hidden'} alt="">
    <button id="puppy" aria-label="Ocultar perrito bailando" hidden><img alt="" width="100" height="100"></button>
  </div>
  <div class="info">
    ${playlist?'':`<div class="eyebrow">${demo?'Música de muestra':'Compartida con vos'}</div>`}
    ${playlist?`<h2 id="title" aria-live="polite">${esc(t.title)}</h2>`:`<h1 id="title">${esc(t.title)}</h1>`}
    <p id="artist">${esc(t.artist)}</p>${playlist?'</div>':''}
    <audio controls preload="none" playsinline x-webkit-airplay="allow" src="${esc(t.source)}"></audio>
    <div class="transport" hidden>${controls}
      <div class="progress"><input type="range" aria-label="Posición" min="0" max="${Number(t.duration)}" step=".1" value="0" disabled>
        <div><time id="elapsed">0:00</time><time id="total">${clock(t.duration)}</time></div></div>
    </div>
    ${playlist?hints(true):actions(false)+hints(false)+'</div>'}`
}
function playlistBody({name,tracks,demo}){
  const min=Math.round(tracks.reduce((sum,t)=>sum+t.duration,0)/60)
  const length=min<1?'Menos de 1 min':min<60?min+' min':Math.floor(min/60)+' h '+min%60+' min'
  const rows=tracks.map((t,i)=>`<li><button class="song" data-source="${esc(t.source)}"${t.genre?` data-genre="${esc(t.genre)}"`:''} data-duration="${Number(t.duration)}"${i===0?' aria-current="true"':''}>
    <span class="number" aria-hidden="true"><span>${i+1}</span>${icon('wave',20)}</span>
    ${t.cover?`<img alt="" loading="lazy" decoding="async" fetchpriority="low" width="46" height="46" ${i<4?'src':'data-cover'}="${esc(t.cover)}">`:`<span class="note">${icon('note',20)}</span>`}
    <span class="labels"><b>${esc(t.title)}</b><span>${esc(t.artist)}</span></span><time>${clock(t.duration)}</time>
  </button></li>`).join('')
  return `<main class="set">
    <section class="headline"><div class="eyebrow">${demo?'Playlist de muestra':'Playlist compartida'}</div>
      <h1>${esc(name)}</h1><p>${tracks.length} ${tracks.length===1?'canción':'canciones'} <span>·</span> ${length}</p>
    </section>
    <section class="console" aria-label="Reproductor">${player(tracks[0],true,demo)}</section>
    <section class="queue"><div id="listen-find"></div><ol aria-label="Canciones de la playlist">${rows}</ol></section>
  </main>`
}
export async function listeningPage(req,env){
  const url=new URL(req.url),playlist=url.searchParams.has('lista')
  let data=null,error=false
  try{data=await readLink(url,env.DB)}catch{error=true}
  const first=data?.tracks[0]
  const title=data?(playlist?esc(data.name):esc(first.title)+' · '+esc(first.artist)):'Enlace no disponible'
  const description=playlist?'Escuchá la playlist con 24 horas de acceso como invitado.':'Escuchá la canción con 24 horas de acceso como invitado.'
  const header=`<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${title} — Música</title><meta name="robots" content="noindex,nofollow,noarchive">
<meta name="referrer" content="no-referrer"><meta name="theme-color" content="#121113">
<link rel="icon" href="/icon.svg"><link rel="stylesheet" href="/listen.css?v=${release}">
${playlist&&first?`<link rel="stylesheet" href="/list-search.css?v=${release}"><link rel="stylesheet" href="/automatic.css?v=${release}">`:''}
${first?`<meta property="og:title" content="${title}"><meta property="og:site_name" content="Música">
<meta property="og:description" content="${description}">
<meta property="og:image" content="${esc(new URL(first.cover||'/img/onda-192.png',url.origin).href)}">
<script type="module" src="/${import.meta.env?.PROD?'music-listen':'listen'}.js?v=${release}"></script>`:''}
</head><body data-audience="${req.headers.has('oai-authenticated-user-id')?'member':'guest'}"${playlist&&first?' class="collection"':''}><header>${logo}${playlist&&first?actions(true):''}</header>`
  let body
  if(first)body=playlist?playlistBody(data):'<main>'+player(first,false,data.demo)+'</main>'
  else{
    const heading=error?'No se pudo abrir el enlace':data?'Playlist vacía':'Enlace no disponible'
    const message=error?'Volvé a intentar en unos minutos.':data?'Todavía no hay canciones para reproducir.':'El enlace es incorrecto, se desactivó o se eliminó la '+(playlist?'playlist.':'canción.')
    body=`<main class="notice"><div><div class="eyebrow">Enlace de ${playlist?'playlist':'canción'}</div>
      <h1>${heading}</h1><p>${message}</p><a href="/">Ir a Música</a></div></main>`
  }
  return new Response(req.method==='HEAD'?null:header+body+(first?'<footer class="count-choice"><label><input type="checkbox" id="share-counts"> Incluir mis escuchas en estadísticas agrupadas</label></footer>':'')+'</body></html>',{
    status:data?200:error?503:404,headers:{
      'Content-Type':'text/html; charset=utf-8','Cache-Control':'private, no-store','Referrer-Policy':'no-referrer',
      'X-Robots-Tag':'noindex, nofollow, noarchive','X-Content-Type-Options':'nosniff',
      'Content-Security-Policy':"default-src 'self'; base-uri 'none'; object-src 'none'; form-action 'none'"
    }
  })
}
