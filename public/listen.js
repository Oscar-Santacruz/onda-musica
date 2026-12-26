import {playlistFilter} from './list-search.js?v=33'
import {streamWatch} from './stream-watch.js?v=31'
import {meter,deviceMode,enabled,setEnabled} from './meter.js?v=19'
import {requestPlayback,bindTimeline,listenKeys} from './audio-system.js?v=18'
import {danceClip} from './puppies.js?v=14'
import {playbackFocus,followAudio} from './playback-focus.js?v=14'
import {nearbyCovers} from './nearby-covers.js?v=30'
const $=s=>document.querySelector(s)
const audio=$('audio'),play=$('#play'),seek=$('[type=range]'),elapsed=$('#elapsed'),total=$('#total')
const hint=$('[role=status]'),share=$('#share'),copy=$('#copy'),fallback=$('#fallback')
const focus=playbackFocus(()=>{
  reset();audio.pause()
  hint.textContent='Pausado. La música sigue en otra pestaña.'
})
followAudio(audio,focus)
bindTimeline(audio)
const moveTo=time=>{if(Number.isFinite(time)&&Number.isFinite(audio.duration))audio.currentTime=Math.min(audio.duration,Math.max(0,time))}
listenKeys({play:start,pause:()=>audio.pause(),stop:()=>{audio.pause();moveTo(0)},
  seekto:d=>moveTo(d.seekTime),seekbackward:d=>moveTo(audio.currentTime-(d.seekOffset||10)),seekforward:d=>moveTo(audio.currentTime+(d.seekOffset||10))})
const clock=n=>Math.floor(n/60)+':'+String(Math.floor(n)%60).padStart(2,'0')
const url=new URL('/',location.origin)
const rows=[...document.querySelectorAll('.song')],playlist=rows.length>0
const key=playlist?'lista':'escuchar'
url.searchParams.set(key,new URL(location.href).searchParams.get(key))
const cover=$('.cover'),title=$('#title'),artist=$('#artist')
if(playlist)nearbyCovers(document)
const initial=rows.map((_,i)=>i)
let selection=initial,queue=initial,order=initial.slice(),index=0,repeat=false,shuffle=false
function setOrder(current,ids=selection){
  queue=ids
  order=queue.slice()
  if(!shuffle)return
  const pos=order.indexOf(current)
  if(pos>=0)order.splice(pos,1)
  for(let i=order.length-1;i>0;i--){
    const j=Math.floor(Math.random()*(i+1))
    const tmp=order[i];order[i]=order[j];order[j]=tmp
  }
  if(pos>=0)order.unshift(current)
}
function choose(i){
  if(selection!==queue)setOrder(i)
  if(i===index&&!audio.ended)toggle()
  else select(i)
}
const shareCounts=$('#share-counts')
if(shareCounts){
  shareCounts.checked=enabled()
  shareCounts.onchange=()=>{setEnabled(shareCounts.checked);shareCounts.checked=enabled()}
}
meter(audio,()=>({path:audio.getAttribute('src'),context:playlist?'shared':'direct',device:deviceMode(),via:'stream'}))
const link=url.href
const pup=$('#puppy'),motion=matchMedia('(prefers-reduced-motion: reduce)')
let showPup=true
pup.onclick=()=>{showPup=false;pup.hidden=true}
function puppy(){
  pup.hidden=!showPup||motion.matches||audio.paused||audio.ended||audio.readyState<2
  if(!pup.hidden){
    const src=danceClip(index)
    if(pup.firstElementChild.getAttribute('src')!==src)pup.firstElementChild.src=src
  }
}
motion.addEventListener?.('change',puppy)
function state(){
  puppy()
  const on=!audio.paused&&!audio.ended
  play.classList.toggle('playing',on)
  play.disabled=playlist&&!on&&!selection.length
  play.setAttribute('aria-label',on?'Pausar':'Reproducir')
  if(playlist)rows[index].classList.toggle('playing',on)
  if('mediaSession' in navigator)try{navigator.mediaSession.playbackState=on?'playing':'paused'}catch{}
}
function timeline(){
  const n=audio.duration
  if(!Number.isFinite(n)||!n)return
  seek.disabled=false
  seek.max=n
  if(!seek.matches(':active'))seek.value=audio.currentTime
  seek.setAttribute('aria-valuetext',clock(+seek.value)+' de '+clock(n))
  elapsed.textContent=clock(+seek.value)
  total.textContent=clock(n)
  seek.style.setProperty('--pos',100*(+seek.value)/n+'%')
}
let ticket=0,intended=false,resume=0,lastPosition=0,reload=false
function reset(){
  ticket++
  intended=false
  watch.stop()
  focus.release('audio')
  play.setAttribute('aria-busy','false')
}
function failed(){
  reload=true
  reset()
  audio.pause()
  state()
  hint.textContent=playlist?'No se pudo cargar. Tocá Reproducir o elegí otra canción.':'No se pudo cargar. Tocá Reproducir o revisá el enlace.'
}
const watch=streamWatch(audio,{
  canRetry:()=>intended&&!focus.superseded,
  retry:()=>{
    resume=audio.currentTime||lastPosition
    start(true)
  },
  failed,
  state:value=>{
    hint.textContent=value==='retrying'?'Reconectando…':value?'Cargando audio…':''
    play.setAttribute('aria-busy',String(!!value))
  }
})
for(const event of ['playing','pause','ended','play'])audio.addEventListener(event,state)
for(const event of ['durationchange','loadedmetadata','timeupdate','seeked','ended'])audio.addEventListener(event,timeline)
audio.addEventListener('timeupdate',()=>{if(audio.readyState&&audio.currentTime>0)lastPosition=audio.currentTime})
audio.addEventListener('loadedmetadata',()=>{
  if(resume>0&&Number.isFinite(audio.duration)&&resume<audio.duration-.2)moveTo(resume)
  resume=0
})
audio.addEventListener('pause',()=>{
  if(audio.paused&&!audio.error&&!audio.ended&&intended){
    reset()
    if(hint.textContent==='Cargando audio…'||hint.textContent==='Reconectando…')hint.textContent=''
  }
})
audio.addEventListener('error',()=>{
  if(!audio.error||!intended)return
  if(audio.error.code===2)watch.fail()
  else failed()
})
async function start(retrying=false){
  const token=++ticket
  if(retrying===true||audio.error||reload){
    reload=false
    if(!resume)resume=lastPosition
    audio.load()
  }
  requestPlayback()
  focus.arm('audio')
  intended=true
  watch.begin(retrying===true)
  try{await audio.play()}catch(e){
    if(token!==ticket)return
    if(e.name==='NetworkError'||audio.error?.code===2)watch.fail()
    else if(e.name==='NotAllowedError'){
      reset();state();hint.textContent='Tocá Reproducir para iniciar el audio.'
    }else if(e.name==='AbortError'){reset();state();hint.textContent=''}
    else failed()
  }
}
function toggle(){
  if(!audio.paused&&!audio.ended){reset();audio.pause();hint.textContent='';return}
  if(playlist&&selection!==queue){
    if(!selection.length)return
    setOrder(index)
    if(!order.includes(index)){select(order[0]);return}
  }
  if(playlist&&audio.ended&&index===order.at(-1)){select(order[0]);return}
  start()
}
play.onclick=toggle
seek.oninput=()=>{elapsed.textContent=clock(+seek.value);seek.style.setProperty('--pos',100*seek.value/seek.max+'%')}
seek.onchange=()=>{if(audio.readyState)audio.currentTime=+seek.value}
document.addEventListener('keydown',e=>{
  if(e.code==='Space'&&e.target===document.body&&!e.repeat){e.preventDefault();toggle()}
})
async function copyLink(){
  try{await navigator.clipboard.writeText(link);hint.textContent='Enlace copiado.'}
  catch{fallback.value=link;fallback.hidden=false;fallback.focus();fallback.select();hint.textContent='Copiá el enlace seleccionado.'}
}
copy.onclick=copyLink
if(navigator.share){
  share.hidden=false
  share.onclick=async()=>{
    try{await navigator.share({title:document.title,url:link})}
    catch(e){if(e.name!=='AbortError')copyLink()}
  }
}
function mediaInfo(){
  if('mediaSession' in navigator)try{
    navigator.mediaSession.metadata=new MediaMetadata({title:title.textContent,artist:artist.textContent,
      album:playlist?$('h1').textContent:'Música',artwork:!cover.hidden?[{src:cover.src}]:[]})
  }catch{}
}
function select(i){
  const row=rows[i]
  if(!row)return
  reset();resume=0;lastPosition=0;reload=false
  audio.dispatchEvent(new Event('musica-change'))
  const last=rows[index]
  last.removeAttribute('aria-current')
  last.classList.remove('playing')
  index=i
  row.setAttribute('aria-current','true')
  title.textContent=row.querySelector('b').textContent
  artist.textContent=row.querySelector('.labels span').textContent
  const img=row.querySelector('img')
  if(img){cover.src=img.dataset.cover||img.src;cover.hidden=false}
  else{cover.removeAttribute('src');cover.hidden=true}
  mediaInfo()
  seek.disabled=true
  seek.max=row.dataset.duration
  seek.value=0
  seek.removeAttribute('aria-valuetext')
  seek.style.setProperty('--pos','0%')
  elapsed.textContent='0:00'
  total.textContent=clock(+row.dataset.duration)
  if(audio.getAttribute('src')!==row.dataset.source)audio.src=row.dataset.source
  else if(audio.readyState){audio.currentTime=0;timeline()}
  start()
}
function step(delta,automatic=false){
  const pos=order.indexOf(index)+delta
  if(automatic&&!repeat&&pos===order.length)return
  select(order[(pos+order.length)%order.length])
}
if(playlist){
  const find=$('#listen-find')
  if(find){
    const filter=playlistFilter()
    const songs=rows.map((row,id)=>({id,genre:row.dataset.genre,duration:+row.dataset.duration,title:row.querySelector('b').textContent,artist:row.querySelector('.labels span').textContent}))
    filter.open('shared',songs,{automatic:true})
    find.innerHTML=filter.markup()
    filter.bind(find,(shown,launch)=>{
      selection=filter.active?shown.map(t=>t.id):initial
      const ids=new Set(selection)
      rows.forEach((row,i)=>{row.parentElement.hidden=!ids.has(i)})
      play.disabled=!selection.length&&audio.paused
      if(launch&&selection.length){
        setOrder(selection[0])
        select(order[0])
      }
    })
  }
  rows.forEach((row,i)=>row.onclick=()=>choose(i))
  $('#prev').onclick=()=>step(-1)
  $('#next').onclick=()=>step(1)
  audio.addEventListener('ended',()=>{
    if(!focus.owns('audio'))return
    focus.release('audio')
    step(1,true)
  })
  $('#repeat').onclick=e=>{
    repeat=!repeat
    e.currentTarget.setAttribute('aria-pressed',String(repeat))
  }
  $('#shuffle').onclick=e=>{
    shuffle=!shuffle
    e.currentTarget.setAttribute('aria-pressed',String(shuffle))
    setOrder(index,selection.includes(index)?selection:queue)
  }
  if(rows.length===1)for(const id of ['#prev','#next','#shuffle'])$(id).disabled=true
  listenKeys({nexttrack:()=>step(1),previoustrack:()=>step(-1)})
}
cover.onerror=()=>{cover.hidden=true}
mediaInfo()
audio.controls=false
$('.transport').hidden=false
